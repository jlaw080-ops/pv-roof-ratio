import { useEffect, useMemo, useRef, useState } from 'react';
import { addManualArray, dragAll, dragBuilding, offsetsEqual, partlyOffImageIds, removeManualArray, resetOffsets, setSensitivity, toggleExcluded, setAutoOff, setKakaoOffset } from '../adjust';
import { ApiError, apiUrl, getAnalysis, runAnalysis, xlsxUrl } from '../api';
import { NOT_VISIBLE_LABEL } from '../format';
import { analysisHash } from '../route';
import { isTruthMode, polygonAreaM2 } from '../truth';
import type { AdjustState, AnalysisView, EnergyView, LonLat, Pt } from '../types';
import ImageryCanvas, { type CanvasRing } from './ImageryCanvas';
import KakaoReference from './KakaoReference';
import ResultsPanel from './ResultsPanel';
import ShadingSection from './ShadingSection';

const LOADING_MESSAGE = '분석 결과를 불러오는 중입니다';
const UNKNOWN_ERROR = '알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';
const DEBOUNCE_MS = 400;

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : UNKNOWN_ERROR);

/** 한 동의 전체 이동량(전체 이동 + 그 동의 이동). */
function totalOffset(s: AdjustState, id: string): Pt {
  const o = s.offsets[id] ?? [0, 0];
  return [s.globalOffset[0] + o[0], s.globalOffset[1] + o[1]];
}

export default function AnalysisPage({ id }: { id: string }) {
  const [view, setView] = useState<AnalysisView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getAnalysis(id).then(
      (v) => { if (alive) setView(v); },
      (e: unknown) => { if (alive) setLoadError(messageOf(e)); },
    );
    return () => { alive = false; };
  }, [id]);

  if (loadError) return <div className="placeholder"><p className="error">{loadError}</p></div>;
  if (!view) return <div className="placeholder"><p>{LOADING_MESSAGE}</p></div>;
  return <AnalysisWorkspace initial={view} />;
}

function AnalysisWorkspace({ initial }: { initial: AnalysisView }) {
  const id = initial.id;
  const [view, setView] = useState(initial);
  // 화면에서 바로 반영하는 조정 상태. 서버 응답이 오면 응답의 state로 바꾼다.
  const [state, setState] = useState<AdjustState>(initial.state);
  const [inFlight, setInFlight] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [showMask, setShowMask] = useState(true);
  const [adjustMode, setAdjustMode] = useState(false);
  const [truthDrawing, setTruthDrawing] = useState(false);
  const [truthPolygons, setTruthPolygons] = useState<Pt[][]>([]);
  const truthEnabled = useMemo(() => isTruthMode(window.location.search, window.location.hash), []);

  const viewRef = useRef(view);
  const stateRef = useRef(state);
  const sentSeq = useRef(0);
  const appliedSeq = useRef(0);
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function updateState(next: AdjustState) {
    stateRef.current = next;
    setState(next);
  }

  async function submit(next: AdjustState) {
    const seq = ++sentSeq.current;
    setInFlight((n) => n + 1);
    try {
      const v = await runAnalysis(id, next);
      if (!alive.current || seq <= appliedSeq.current) return;
      appliedSeq.current = seq;
      viewRef.current = v;
      setView(v);
      setError(null);
      // 이 응답 뒤에 보낸 요청이 아직 없을 때만 조정 상태를 응답으로 맞춘다(사용자가 이미 더 바꿨으면 그대로 둔다).
      if (seq === sentSeq.current && !timer.current) updateState(v.state);
    } catch (e) {
      if (!alive.current || seq <= appliedSeq.current) return;
      // 더 늦게 보낸 요청이 남아 있으면 그 결과를 기다린다.
      if (seq !== sentSeq.current) return;
      appliedSeq.current = seq;
      setError(messageOf(e));
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      updateState(viewRef.current.state);
    } finally {
      if (alive.current) setInFlight((n) => n - 1);
    }
  }

  function onSensitivity(n: number) {
    const next = setSensitivity(stateRef.current, n);
    if (next.sensitivity === stateRef.current.sensitivity) return;
    updateState(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void submit(stateRef.current);
    }, DEBOUNCE_MS);
  }

  function onToggle(bid: string) {
    const next = toggleExcluded(stateRef.current, bid);
    updateState(next);
    void submit(next);
  }

  function onEnergy(energy: EnergyView) {
    viewRef.current = { ...viewRef.current, energy };
    setView(viewRef.current);
  }

  function onDragEnd(bid: string | null, dx: number, dy: number) {
    if (dx === 0 && dy === 0) return;
    const next = bid === null ? dragAll(stateRef.current, dx, dy) : dragBuilding(stateRef.current, bid, dx, dy);
    updateState(next);
    void submit(next);
  }

  function onAddManual(ring: LonLat[], kind: 'add' | 'erase' | 'detect', owner?: string) {
    const next = addManualArray(stateRef.current, ring, kind, owner);
    updateState(next);
    void submit(next);
  }

  /** 카카오 표시 이동. 계산에는 안 쓰지만 저장해야 하므로 잠시 모았다가 보낸다. */
  function onKakaoOffset(bid: string | null, off: LonLat | null) {
    updateState(setKakaoOffset(stateRef.current, bid, off));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void submit(stateRef.current);
    }, DEBOUNCE_MS);
  }

  function onAutoOff(off: boolean) {
    const next = setAutoOff(stateRef.current, off);
    updateState(next);
    void submit(next);
  }

  function onRemoveManual(index: number) {
    const next = removeManualArray(stateRef.current, index);
    updateState(next);
    void submit(next);
  }

  /** base: 되돌아갈 윤곽 이동. 자동 맞춤 위치 또는 {}(원래 윤곽). */
  function onResetOffsets(base: Record<string, Pt>) {
    const cur = stateRef.current;
    if (offsetsEqual(cur, base)) return;
    const next = resetOffsets(cur, base);
    updateState(next);
    void submit(next);
  }

  // 응답을 기다리는 동안에도 윤곽이 놓은 자리에 머물도록, 아직 반영 안 된 이동량만큼 더해 그린다.
  const rings: CanvasRing[] = view.buildings.map((b) => {
    const [ax, ay] = totalOffset(state, b.id);
    const [vx, vy] = totalOffset(view.state, b.id);
    const dx = ax - vx;
    const dy = ay - vy;
    return {
      id: b.id,
      name: b.name,
      ringPx: dx === 0 && dy === 0 ? b.ringPx : b.ringPx.map(([x, y]) => [x + dx, y + dy] as Pt),
      excluded: state.excludedIds.includes(b.id),
    };
  });

  const autoOffsets = view.autoOffsets ?? {};
  const autoCount = Object.keys(autoOffsets).length;
  const notVisibleCount = view.imageCheck?.notVisibleIds.length ?? 0;
  const offImageIds = partlyOffImageIds(view.geo, view.buildings, view.results);
  const truthAreaM2 = truthPolygons.reduce((s, p) => s + polygonAreaM2(p, view.geo.mPerPx), 0);

  return (
    <div className="workspace analysis">
      <div className="analysis__canvas">
        <div className="toolbar">
          <button type="button" className={showMask ? 'secondary active' : 'secondary'} aria-pressed={showMask} onClick={() => setShowMask((v) => !v)}>
            판정 결과 보기
          </button>
          <button
            type="button"
            className={adjustMode ? 'secondary active' : 'secondary'}
            aria-pressed={adjustMode}
            onClick={() => { setAdjustMode((v) => !v); setTruthDrawing(false); }}
          >
            윤곽 위치 맞추기
          </button>
          {adjustMode && (
            <button type="button" className="secondary" onClick={() => onResetOffsets(autoOffsets)}>
              {autoCount > 0 ? '자동 맞춤 위치로' : '위치 초기화'}
            </button>
          )}
          {adjustMode && autoCount > 0 && (
            <button type="button" className="secondary" onClick={() => onResetOffsets({})}>
              원래 윤곽 위치로
            </button>
          )}
          {truthEnabled && (
            <>
              <button
                type="button"
                className={truthDrawing ? 'secondary active' : 'secondary'}
                aria-pressed={truthDrawing}
                onClick={() => { setTruthDrawing((v) => !v); setAdjustMode(false); }}
              >
                참값 그리기
              </button>
              {truthPolygons.length > 0 && (
                <button type="button" className="secondary" onClick={() => setTruthPolygons([])}>참값 지우기</button>
              )}
            </>
          )}
          <span className="toolbar__spacer" />
          <button type="button" className="secondary" onClick={() => { window.location.hash = `${analysisHash(id)}/report`; }}>
            PDF 보고서
          </button>
          <a className="button-link" href={xlsxUrl(id)} download>엑셀</a>
        </div>
        {autoCount > 0 && (
          <p className="small-notice">
            항공영상에서 고층 건물은 옥상이 비스듬히 밀려 보이므로, 처음 분석할 때 {autoCount}개 동의 윤곽을 옥상 위치로 자동으로 옮겼습니다. 태양광은 노란 윤곽 안에서만 찾으므로, 윤곽이 옥상과 어긋난 동은 [윤곽 위치 맞추기]로 옮겨야 비율이 맞습니다.
          </p>
        )}
        {notVisibleCount > 0 && (
          <p className="small-notice warn-notice">
            {notVisibleCount}개 동은 영상의 윤곽 자리에 건물이 보이지 않아 처음부터 제외했습니다(오른쪽 표의 ‘{NOT_VISIBLE_LABEL}’). 영상에서 건물이 보이면 표에서 다시 포함하세요.
          </p>
        )}
        {adjustMode && <p className="small-notice">윤곽을 끌면 그 동만, Shift를 누르고 끌면 전체 윤곽이 움직입니다.</p>}
        {truthDrawing && <p className="small-notice">영상을 클릭해 꼭짓점을 찍고, 더블클릭으로 닫습니다. 그린 참값은 저장하지 않습니다.</p>}
        <ImageryCanvas
          imageSrc={apiUrl(view.imageUrl)}
          maskSrc={view.maskPng}
          width={view.geo.width}
          height={view.geo.height}
          rings={rings}
          showMask={showMask}
          adjustMode={adjustMode}
          truthDrawing={truthDrawing}
          truthPolygons={truthPolygons}
          onDragEnd={onDragEnd}
          onTruthPolygon={(p) => setTruthPolygons((list) => [...list, p])}
        />
        <p className="notice-box">{view.notice}</p>
        <KakaoReference
          view={view}
          manual={{ arrays: state.manualArrays ?? [], onAdd: onAddManual, onRemove: onRemoveManual, recalculating: inFlight > 0, autoOff: state.autoOff === true, onAutoOff, kakaoOffsets: state.kakaoOffsets ?? {}, onKakaoOffset }}
        />
        <ShadingSection analysisId={id} title={view.address.replace(/\s*\(.*/, '')} stale={`${view.state.excludedIds.join(',')}|${view.totals.arrayAreaM2}|${view.energy?.inputs.tiltDeg ?? 0}`} />
      </div>
      <aside className="analysis__side">
        <p className="muted">{view.address}</p>
        <ResultsPanel
          view={view}
          excludedIds={state.excludedIds}
          offImageIds={offImageIds}
          sensitivity={state.sensitivity}
          recalculating={inFlight > 0}
          error={error}
          onSensitivity={onSensitivity}
          onToggle={onToggle}
          onEnergy={onEnergy}
          truth={truthEnabled ? { enabled: true, areaM2: truthAreaM2, count: truthPolygons.length } : null}
        />
      </aside>
    </div>
  );
}
