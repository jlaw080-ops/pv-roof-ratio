import { useEffect, useRef, useState } from 'react';
import { m2 } from '../format';
import { flattenOutlines, growRing, imageCenterLonLat, metersToLonLat, pointInRing, ringBounds, ringMean, shiftRing } from '../geoRef';
import { loadKakao } from '../kakao';
import type { AnalysisView, LonLat, ManualArray } from '../types';

const TITLE = '카카오 위성지도 (참고용)';
const NOTE = '참고용 화면입니다. 분석에는 브이월드 영상만 사용하며, 촬영 시점과 보정 방식이 달라 위치가 조금 다를 수 있습니다.';
const PV_NOTE = '빨간 테두리는 브이월드 영상에서 판정한 태양광 어레이를 바닥 윤곽 자리로 옮겨 그린 것입니다. 카카오 사진과 비교해 빠지거나 잘못 잡힌 곳을 눈으로 확인하는 데만 쓰세요.';
const PV_OLD = '이 기록에는 태양광 테두리가 저장되어 있지 않습니다. 민감도나 윤곽을 한 번 조정하면 다시 계산되어 표시됩니다.';
const LOAD_FAIL = '카카오 지도를 불러오지 못했습니다.';
const DRAW_HELP = '어레이 모서리를 차례로 클릭해 점을 찍은 뒤 [도형 완성](또는 오른쪽 클릭)을 누르세요. 완성해도 그리기는 계속되므로 다음 어레이를 이어서 그릴 수 있습니다. 다 그렸으면 [그리기 끝]을 누르세요. 확대해서 그리면 더 정확합니다.';
const ERASE_HELP = '태양광이 아닌데 빨간 테두리로 잡힌 곳을 둘러싸도록 점을 찍고 [도형 완성](또는 오른쪽 클릭)을 누르세요. 그 안의 자동 판정(모듈·어레이)이 빠집니다. 여러 곳을 이어서 지울 수 있고, 다 했으면 [그리기 끝]을 누르세요.';
const ERASE_NOTE = '검은 점선 영역은 직접 그린 지우기 영역입니다. 그 안의 자동 판정이 모듈·어레이 기준 모두에서 빠집니다(파란 더하기 도형과 겹치면 더하기가 우선). 잘못 그렸으면 [그린 도형 삭제]를 누른 뒤 그 영역을 클릭하세요.';
const MANUAL_NOTE = '파란 도형은 카카오 위성지도를 보고 직접 그린 어레이입니다. 그 동의 어레이 외곽 면적에 더해지고(자동 판정과 겹친 곳은 한 번만, 옥상 윤곽 밖은 빼고), 모듈 픽셀 기준에는 더하지 않습니다. 잘못 그렸으면 [그린 도형 삭제]를 누른 뒤 그 도형을 클릭하세요.';
const DELETE_HELP = '없앨 파란 도형이나 검은 지우기 영역을 클릭하세요. 지우기 영역을 없애면 그 자리의 자동 판정이 다시 살아납니다. 다 했으면 [삭제 끝]을 누르세요. 이 모드가 아닐 때는 도형을 클릭해도 아무 일도 일어나지 않습니다.';

// 카카오 영상은 화면에 보여 주기만 한다. 캔버스로 옮기거나 읽거나 분석하지 않는다.
// 그 위에는 우리 데이터(건물 윤곽, 브이월드 영상으로 판정한 태양광 테두리, 직접 그린 도형)만 얹는다.
const RING_STYLE: kakao.maps.PolygonOptions = {
  strokeWeight: 1.5, strokeColor: '#ffd400', strokeOpacity: 1, fillOpacity: 0,
};
const PV_STYLE: kakao.maps.PolygonOptions = {
  strokeWeight: 2, strokeColor: '#ff2d2d', strokeOpacity: 1, fillColor: '#ff2d2d', fillOpacity: 0.15,
};
const MANUAL_STYLE: kakao.maps.PolygonOptions = {
  strokeWeight: 2, strokeColor: '#1e7bff', strokeOpacity: 1, fillColor: '#1e7bff', fillOpacity: 0.3, zIndex: 3,
};
const MANUAL_OUTSIDE_STYLE: kakao.maps.PolygonOptions = {
  ...MANUAL_STYLE, strokeStyle: 'dash', strokeColor: '#7a8aa0', fillColor: '#7a8aa0',
};
const ERASE_STYLE: kakao.maps.PolygonOptions = {
  strokeWeight: 2, strokeStyle: 'dash', strokeColor: '#111111', strokeOpacity: 1, fillColor: '#000000', fillOpacity: 0.35, zIndex: 3,
};
const ERASE_OUTSIDE_STYLE: kakao.maps.PolygonOptions = { ...ERASE_STYLE, strokeColor: '#7a8aa0', fillColor: '#7a8aa0' };
const DETECT_STYLE: kakao.maps.PolygonOptions = {
  strokeWeight: 2.5, strokeStyle: 'shortdash', strokeColor: '#2ee66b', strokeOpacity: 1, fillColor: '#2ee66b', fillOpacity: 0.08, zIndex: 2,
};
const DETECT_HELP =
  '태양광이 있을 만한 범위(동 하나나 단지 일부)를 대략 클릭해 둘러싸세요. 건물 윤곽이 어긋나도 이 범위 안에서는 브이월드 영상으로 태양광을 찾아 어레이 면적에 더합니다(분모에는 넣지 않음). 브이월드 영상이 준공 전이면 찾을 수 없습니다.';
const DRAFT_LINE: kakao.maps.PolylineOptions = { strokeWeight: 2, strokeColor: '#00e5ff', strokeOpacity: 1, zIndex: 5 };
const DRAFT_FILL: kakao.maps.PolygonOptions = {
  strokeWeight: 0, strokeOpacity: 0, fillColor: '#00e5ff', fillOpacity: 0.25, zIndex: 4,
};

type RefView = Pick<AnalysisView, 'geo' | 'buildings' | 'pvOutlines' | 'totals' | 'results' | 'manualAssignedIds'>;

/** 직접 그리기를 쓰지 않는 화면에서는 manual을 넘기지 않는다. */
interface ManualProps {
  arrays: ManualArray[];
  onAdd: (ring: LonLat[], kind: 'add' | 'erase' | 'detect', owner?: string) => void;
  onRemove: (index: number) => void;
  recalculating: boolean;
  autoOff?: boolean;
  onAutoOff?: (off: boolean) => void;
  /** 동별 카카오 표시 이동. 없으면 맞추기 기능을 숨긴다. */
  kakaoOffsets?: Record<string, LonLat>;
  onKakaoOffset?: (id: string | null, off: LonLat | null) => void;
}

const ALIGN_HELP =
  '카카오 사진의 옥상과 노란 윤곽이 어긋난 동을 클릭해 고른 뒤, 화살표 버튼(또는 키보드 화살표)으로 옮겨 맞추세요. 그 동의 노란 윤곽·빨간 태양광 테두리·직접 그린 도형이 함께 움직입니다. 카카오 화면 표시만 옮기는 것이라 비율 계산은 바뀌지 않으며, 맞춘 뒤 그린 도형은 저장할 때 그만큼 되돌려 계산합니다.';
const ALIGNED_STYLE: kakao.maps.PolygonOptions = { strokeWeight: 2.5, strokeColor: '#00e5ff', strokeOpacity: 1, fillColor: '#00e5ff', fillOpacity: 0.08 };

export default function KakaoReference({ view, manual }: { view: RefView; manual?: ManualProps }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="kakao-ref no-print">
      <div className="kakao-ref__head">
        <h3 className="kakao-ref__title">{TITLE}</h3>
        <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? '카카오 위성지도 닫기' : '카카오 위성지도 보기'}
        </button>
      </div>
      {open && <KakaoReferenceMap view={view} manual={manual} />}
    </section>
  );
}

const toLonLat = (p: kakao.maps.LatLng): LonLat => [p.getLng(), p.getLat()];

/** 패널을 열 때만 만들어지고, 닫거나 페이지를 떠나면 지도와 도형을 정리한다. */
function KakaoReferenceMap({ view, manual }: { view: RefView; manual?: ManualProps }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<kakao.maps.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [showPv, setShowPv] = useState(true);
  // 그리는 중이면 무엇을 그리는지(더하기 / 지우기), 아니면 null.
  const [drawing, setDrawing] = useState<'add' | 'erase' | 'detect' | null>(null);
  // 그린 도형을 클릭해서 없애는 모드. 이 모드에서만 도형 클릭으로 지운다(실수로 지우지 않게).
  const [deleting, setDeleting] = useState(false);
  const [draft, setDraft] = useState<LonLat[]>([]);
  // 카카오 위치 맞추기 모드와 고른 동.
  const [aligning, setAligning] = useState(false);
  // 빨간 테두리를 클릭해 지우는 모드.
  const [picking, setPicking] = useState(false);
  const [alignId, setAlignId] = useState<string | null>(null);
  const [stepM, setStepM] = useState(1);

  // 지도 이벤트 처리기 안에서도 최신 값을 쓰도록 ref에 둔다.
  const drawingRef = useRef(drawing);
  const deletingRef = useRef(deleting);
  const aligningRef = useRef(aligning);
  const pickingRef = useRef(picking);
  const draftRef = useRef(draft);
  const manualRef = useRef(manual);
  const viewRef = useRef(view);
  useEffect(() => {
    drawingRef.current = drawing;
    deletingRef.current = deleting;
    aligningRef.current = aligning;
    pickingRef.current = picking;
    draftRef.current = draft;
    manualRef.current = manual;
    viewRef.current = view;
  });

  // 재계산 응답마다 view 객체가 바뀌므로, 위치와 윤곽이 실제로 달라질 때만 지도를 다시 만든다.
  const key = JSON.stringify([view.geo, view.buildings.map((b) => b.ring)]);
  const pvRings = flattenOutlines(view.pvOutlines);
  const offsets = manual?.kakaoOffsets ?? {};
  const offsetsKey = JSON.stringify(offsets);
  // 태양광 테두리는 민감도·윤곽 조정마다 바뀐다. 지도는 그대로 두고 테두리만 다시 그린다.
  const pvKey = showPv ? JSON.stringify([view.pvOutlines ?? {}, offsets]) : '';
  const manualArrays = manual?.arrays ?? [];
  const assigned = view.manualAssignedIds ?? [];
  const manualKey = JSON.stringify([manualArrays, assigned, offsets]);
  const outsideCount = manualArrays.filter((_, i) => assigned[i] === null).length;

  /** 그리는 중이면 클릭한 자리를 꼭짓점으로 더한다. 처리했으면 true. */
  function addPoint(p: kakao.maps.LatLng): boolean {
    if (!drawingRef.current) return false;
    const pt = toLonLat(p);
    // 도형과 지도가 같은 클릭을 둘 다 받는 경우를 대비해, 바로 앞 점과 같은 자리는 다시 넣지 않는다.
    setDraft((d) => {
      const last = d[d.length - 1];
      return last && last[0] === pt[0] && last[1] === pt[1] ? d : [...d, pt];
    });
    return true;
  }
  function finishDraft() {
    const d = draftRef.current;
    if (d.length < 3) return;
    const kind = drawingRef.current;
    if (!kind) return;
    // 맞춰 옮긴 동 위에 그렸으면 그 이동만큼 되돌려 바닥 윤곽 자리로 저장한다(찾을 범위는 그대로).
    let ring = d;
    const offs = manualRef.current?.kakaoOffsets ?? {};
    if (kind !== 'detect') {
      const c = ringMean(d);
      const hit = viewRef.current.buildings.find((b) => offs[b.id] && pointInRing(c, shiftRing(b.ring, offs[b.id])));
      if (hit) {
        const o = offs[hit.id];
        ring = shiftRing(d, [-o[0], -o[1]]);
      }
    }
    manualRef.current?.onAdd(ring, kind);
    setDraft([]);
  }
  // 지도 이벤트에 한 번 등록하므로 최신 함수를 ref로 부른다.
  const handlersRef = useRef({ addPoint, finishDraft });
  useEffect(() => {
    handlersRef.current = { addPoint, finishDraft };
  });

  useEffect(() => {
    const { geo, buildings } = viewRef.current;
    let cancelled = false;
    const overlays: kakao.maps.Polygon[] = [];
    loadKakao()
      .then((k) => {
        if (cancelled || !containerRef.current) return;
        const [lon, lat] = imageCenterLonLat(geo);
        const map = new k.maps.Map(containerRef.current, {
          center: new k.maps.LatLng(lat, lon),
          level: 3,
          mapTypeId: k.maps.MapTypeId.SKYVIEW,
        });
        const b = ringBounds(buildings.map((x) => x.ring));
        if (b) {
          const bounds = new k.maps.LatLngBounds();
          bounds.extend(new k.maps.LatLng(b.minLat, b.minLon));
          bounds.extend(new k.maps.LatLng(b.maxLat, b.maxLon));
          map.setBounds(bounds);
        }
        k.maps.event.addListener(map, 'click', (e) => { handlersRef.current.addPoint((e as kakao.maps.MouseEvent).latLng); });
        k.maps.event.addListener(map, 'rightclick', () => { if (drawingRef.current) handlersRef.current.finishDraft(); });
        mapRef.current = map;
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      for (const p of overlays) p.setMap(null);
      overlays.length = 0;
      mapRef.current = null;
      setReady(false);
      setDrawing(null);
      setDeleting(false);
      setDraft([]);
      setAligning(false);
      setAlignId(null);
      setPicking(false);
    };
  }, [key]);

  // 건물 윤곽(노랑). 영상 좌표 이동(ringPx)은 카카오 지도와 무관하므로 원래 경위도 윤곽에 카카오 표시 이동만 더한다.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const offs = JSON.parse(offsetsKey) as Record<string, LonLat>;
    let cancelled = false;
    const overlays: kakao.maps.Polygon[] = [];
    loadKakao().then((k) => {
      if (cancelled) return;
      for (const bld of viewRef.current.buildings) {
        const style = bld.id === alignId ? ALIGNED_STYLE : RING_STYLE;
        const poly = new k.maps.Polygon({
          map,
          path: shiftRing(bld.ring, offs[bld.id]).map(([x, y]) => new k.maps.LatLng(y, x)),
          ...style,
        });
        k.maps.event.addListener(poly, 'click', (e) => {
          if (aligningRef.current) { setAlignId(bld.id); return; }
          handlersRef.current.addPoint((e as kakao.maps.MouseEvent).latLng);
        });
        overlays.push(poly);
      }
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      for (const p of overlays) p.setMap(null);
      overlays.length = 0;
    };
  }, [ready, key, offsetsKey, alignId]);

  // 판정한 태양광 테두리(빨강).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !pvKey) return;
    const [outlines, offs] = JSON.parse(pvKey) as [Record<string, LonLat[][]>, Record<string, LonLat>];
    let cancelled = false;
    const overlays: kakao.maps.Polygon[] = [];
    loadKakao().then((k) => {
      if (cancelled) return;
      for (const [owner, rings] of Object.entries(outlines)) {
        for (const ring of rings) {
          if (ring.length < 3) continue;
          const poly = new k.maps.Polygon({ map, path: shiftRing(ring, offs[owner]).map(([x, y]) => new k.maps.LatLng(y, x)), ...PV_STYLE });
          k.maps.event.addListener(poly, 'click', (e) => {
            if (aligningRef.current && offs !== undefined && !owner.startsWith('detect:')) { setAlignId(owner); return; }
            if (pickingRef.current) {
              // 테두리보다 조금 넓게 지우기 영역을 만든다(테두리를 단순화해 가장자리 픽셀이 남지 않게).
              manualRef.current?.onAdd(growRing(ring, 0.6), 'erase', owner.startsWith('detect:') ? undefined : owner);
              return;
            }
            handlersRef.current.addPoint((e as kakao.maps.MouseEvent).latLng);
          });
          overlays.push(poly);
        }
      }
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      for (const p of overlays) p.setMap(null);
      overlays.length = 0;
    };
  }, [ready, pvKey]);

  // 직접 그린 어레이(파랑, 어느 동에도 안 들면 회색 점선).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const [arrays, ids, offs] = JSON.parse(manualKey) as [ManualArray[], Array<string | null>, Record<string, LonLat>];
    let cancelled = false;
    const overlays: kakao.maps.Polygon[] = [];
    loadKakao().then((k) => {
      if (cancelled) return;
      arrays.forEach((m, i) => {
        const erase = m.kind === 'erase';
        const style = m.kind === 'detect' ? DETECT_STYLE : erase
          ? (ids[i] === null ? ERASE_OUTSIDE_STYLE : ERASE_STYLE)
          : (ids[i] === null ? MANUAL_OUTSIDE_STYLE : MANUAL_STYLE);
        const off = m.kind !== 'detect' && ids[i] ? offs[ids[i] as string] : undefined;
        const poly = new k.maps.Polygon({ map, path: shiftRing(m.ring, off).map(([x, y]) => new k.maps.LatLng(y, x)), ...style });
        k.maps.event.addListener(poly, 'click', (e) => {
          // 그리는 중에는 꼭짓점을 찍고, 아닐 때만 없애기를 묻는다.
          if (handlersRef.current.addPoint((e as kakao.maps.MouseEvent).latLng)) return;
          if (deletingRef.current) manualRef.current?.onRemove(i);
        });
        overlays.push(poly);
      });
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      for (const p of overlays) p.setMap(null);
      overlays.length = 0;
    };
  }, [ready, manualKey]);

  // 그리는 중인 도형(하늘색).
  const draftKey = JSON.stringify(draft);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const pts = JSON.parse(draftKey) as LonLat[];
    if (pts.length === 0) return;
    let cancelled = false;
    const overlays: Array<kakao.maps.Polygon | kakao.maps.Polyline> = [];
    loadKakao().then((k) => {
      if (cancelled) return;
      const path = pts.map(([x, y]) => new k.maps.LatLng(y, x));
      const color = drawingRef.current === 'erase' ? '#ff9f1a' : drawingRef.current === 'detect' ? '#2ee66b' : '#00e5ff';
      if (pts.length >= 3) overlays.push(new k.maps.Polygon({ map, path, ...DRAFT_FILL, fillColor: color }));
      overlays.push(new k.maps.Polyline({ map, path: pts.length >= 3 ? [...path, path[0]] : path, ...DRAFT_LINE, strokeColor: color }));
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      for (const o of overlays) o.setMap(null);
      overlays.length = 0;
    };
  }, [ready, draftKey]);

  useEffect(() => {
    mapRef.current?.setCursor(drawing ? 'crosshair' : deleting || aligning || picking ? 'pointer' : '');
  }, [drawing, deleting, aligning, picking, ready]);

  /** 고른 동을 동·북쪽으로 미터만큼 옮긴다. */
  function nudge(eastM: number, northM: number) {
    if (!alignId || !manual?.onKakaoOffset) return;
    const b = view.buildings.find((x) => x.id === alignId);
    if (!b) return;
    const d = metersToLonLat(eastM, northM, ringMean(b.ring)[1]);
    const cur = offsets[alignId] ?? [0, 0];
    manual.onKakaoOffset(alignId, [cur[0] + d[0], cur[1] + d[1]]);
  }
  const nudgeRef = useRef(nudge);
  useEffect(() => { nudgeRef.current = nudge; });
  useEffect(() => {
    if (!aligning) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      const m = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (!m) return;
      e.preventDefault();
      nudgeRef.current(m[0] * stepM, m[1] * stepM);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aligning, stepM]);

  function startDrawing(kind: 'add' | 'erase' | 'detect') {
    setDraft([]);
    setDrawing(kind);
  }
  function stopDrawing() {
    // 완성하지 않은 점이 3개 이상 남아 있으면 완성해서 넣는다.
    if (draftRef.current.length >= 3) finishDraft();
    setDraft([]);
    setDrawing(null);
  }

  if (failed) return <p className="error">{LOAD_FAIL}</p>;
  const missingPv = pvRings.length === 0 && view.totals.arrayAreaM2 > 0;
  const addCount = manualArrays.filter((m) => (m.kind ?? 'add') === 'add').length;
  const eraseCount = manualArrays.filter((m) => m.kind === 'erase').length;
  const detectCount = manualArrays.filter((m) => m.kind === 'detect').length;
  const addedBy = view.results.filter((r) => (r.manualAreaM2 ?? 0) > 0);
  const erasedBy = view.results.filter((r) => (r.erasedAreaM2 ?? 0) > 0);
  return (
    <>
      <div className="kakao-ref__tools">
        <label className="kakao-ref__toggle">
          <input type="checkbox" checked={showPv} onChange={(e) => setShowPv(e.target.checked)} />
          판정한 태양광 어레이 겹쳐 보기 <span className="kakao-ref__swatch" aria-hidden="true" />
        </label>
        {manual && picking && (
          <>
            <span className="kakao-ref__mode">지울 빨간 테두리 클릭</span>
            {manual.recalculating && <span className="progress">다시 계산 중</span>}
            <button type="button" className="secondary" disabled={manualArrays.length === 0} onClick={() => manual.onRemove(manualArrays.length - 1)}>마지막 지우기 되돌리기</button>
            <button type="button" className="secondary active" onClick={() => setPicking(false)}>클릭 지우기 끝</button>
          </>
        )}
        {manual && !drawing && !deleting && !aligning && !picking && (
          <>
            {manual.onKakaoOffset && (
              <button type="button" className="secondary" disabled={!ready} onClick={() => { setAligning(true); setAlignId(null); }}>카카오 위치 맞추기</button>
            )}
            <button type="button" className="secondary" disabled={!ready} onClick={() => startDrawing('detect')}>태양광 찾을 범위 지정</button>
            <button type="button" className="secondary" disabled={!ready} onClick={() => startDrawing('add')}>어레이 직접 그리기</button>
            <button type="button" className="secondary" disabled={!ready || !showPv} onClick={() => setPicking(true)}>오인식 클릭 지우기</button>
            <button type="button" className="secondary" disabled={!ready} onClick={() => startDrawing('erase')}>오인식 영역 지우기</button>
            {manual.onAutoOff && (
              <button type="button" className={manual.autoOff ? 'secondary active' : 'secondary'}
                onClick={() => {
                  if (manual.autoOff) manual.onAutoOff?.(false);
                  else if (window.confirm('자동으로 찾은 태양광(모듈·어레이)을 모두 빼고, 직접 그린 어레이만 셀까요? 언제든 다시 켤 수 있습니다.')) manual.onAutoOff?.(true);
                }}>
                {manual.autoOff ? '자동 판정 되살리기' : '자동 판정 모두 지우기'}
              </button>
            )}
            {manualArrays.length > 0 && (
              <>
                <button type="button" className="secondary" onClick={() => manual.onRemove(manualArrays.length - 1)}>마지막 도형 되돌리기</button>
                <button type="button" className="secondary" onClick={() => setDeleting(true)}>그린 도형 삭제</button>
              </>
            )}
          </>
        )}
        {manual && aligning && (
          <>
            <span className="kakao-ref__mode">
              {alignId ? `맞추는 중: ${view.buildings.find((b) => b.id === alignId)?.name ?? ''}` : '맞출 동을 클릭하세요'}
            </span>
            <select value={stepM} onChange={(e) => setStepM(Number(e.target.value))} aria-label="한 번에 옮길 거리">
              <option value={0.5}>0.5m씩</option>
              <option value={1}>1m씩</option>
              <option value={3}>3m씩</option>
            </select>
            <button type="button" className="secondary" disabled={!alignId} onClick={() => nudge(-stepM, 0)} aria-label="서쪽으로">←</button>
            <button type="button" className="secondary" disabled={!alignId} onClick={() => nudge(0, stepM)} aria-label="북쪽으로">↑</button>
            <button type="button" className="secondary" disabled={!alignId} onClick={() => nudge(0, -stepM)} aria-label="남쪽으로">↓</button>
            <button type="button" className="secondary" disabled={!alignId} onClick={() => nudge(stepM, 0)} aria-label="동쪽으로">→</button>
            <button type="button" className="secondary" disabled={!alignId || !offsets[alignId]} onClick={() => alignId && manual.onKakaoOffset?.(alignId, null)}>이 동 원위치</button>
            <button type="button" className="secondary" disabled={Object.keys(offsets).length === 0}
              onClick={() => { if (window.confirm('카카오 지도에서 맞춘 위치를 모두 원래대로 되돌릴까요?')) manual.onKakaoOffset?.(null, null); }}>모두 원위치</button>
            <button type="button" className="secondary active" onClick={() => { setAligning(false); setAlignId(null); }}>맞추기 끝</button>
          </>
        )}
        {manual && deleting && (
          <>
            <span className="kakao-ref__mode">삭제할 도형 클릭</span>
            <button type="button" className="secondary active" onClick={() => setDeleting(false)}>삭제 끝</button>
          </>
        )}
        {manual && drawing && (
          <>
            <span className="kakao-ref__mode">{drawing === 'erase' ? '지우기 영역 그리는 중' : drawing === 'detect' ? '찾을 범위 그리는 중' : '어레이 그리는 중'}</span>
            <button type="button" disabled={draft.length < 3} onClick={finishDraft}>도형 완성 ({draft.length}점)</button>
            <button type="button" className="secondary" disabled={draft.length === 0} onClick={() => setDraft((d) => d.slice(0, -1))}>마지막 점 취소</button>
            <button type="button" className="secondary active" onClick={stopDrawing}>그리기 끝</button>
          </>
        )}
      </div>
      {drawing && <p className="small-notice">{drawing === 'erase' ? ERASE_HELP : drawing === 'detect' ? DETECT_HELP : DRAW_HELP}</p>}
      {deleting && <p className="small-notice">{DELETE_HELP}</p>}
      {aligning && <p className="small-notice">{ALIGN_HELP}</p>}
      {picking && <p className="small-notice">태양광이 아닌데 잡힌 빨간 테두리를 클릭하면 바로 지워집니다(그 자리에 검은 점선 지우기 영역이 생기고 다시 계산). 여러 개를 이어서 클릭할 수 있고, 잘못 지웠으면 [마지막 지우기 되돌리기]를 누르세요.</p>}
      {!aligning && Object.keys(offsets).length > 0 && (
        <p className="small-notice">카카오 지도에서 {Object.keys(offsets).length}개 동의 표시 위치를 맞춰 두었습니다(표시만 옮김, 비율 계산은 그대로).</p>
      )}
      {manual?.autoOff && (
        <p className="small-notice"><strong>자동 판정을 모두 지운 상태입니다.</strong> 어레이 면적에는 직접 그린 어레이만 들어갑니다.</p>
      )}
      {manual && manualArrays.length > 0 && (
        <div className="kakao-ref__summary">
          {addCount > 0 && (
            <span>
              <span className="kakao-ref__swatch kakao-ref__swatch--manual" aria-hidden="true" />{' '}
              <strong>직접 그린 어레이 {addCount}개 · 더해진 면적 {m2(view.totals.manualAreaM2 ?? 0)}</strong>
              {addedBy.length > 0 && <span className="muted"> ({addedBy.map((r) => `${r.name} +${m2(r.manualAreaM2)}`).join(', ')})</span>}
            </span>
          )}
          {detectCount > 0 && (
            <span>
              <span className="kakao-ref__swatch kakao-ref__swatch--detect" aria-hidden="true" />{' '}
              <strong>찾을 범위 {detectCount}개 · 범위에서 찾은 어레이 {m2(view.totals.detectAreaM2 ?? 0)}</strong>
              <span className="muted"> (건물 윤곽 밖에서 찾은 것만, 분모 제외)</span>
            </span>
          )}
          {eraseCount > 0 && (
            <span>
              <span className="kakao-ref__swatch kakao-ref__swatch--erase" aria-hidden="true" />{' '}
              <strong>지우기 영역 {eraseCount}개 · 뺀 면적 {m2(view.totals.erasedAreaM2 ?? 0)}</strong>
              {erasedBy.length > 0 && <span className="muted"> ({erasedBy.map((r) => `${r.name} −${m2(r.erasedAreaM2)}`).join(', ')})</span>}
            </span>
          )}
          {manual.recalculating && <span className="progress">다시 계산 중</span>}
        </div>
      )}
      <div className="kakao-ref__map">
        <div ref={containerRef} className="kakao-map__canvas" />
      </div>
      {showPv && <p className="small-notice">{missingPv ? PV_OLD : PV_NOTE}</p>}
      {addCount > 0 && <p className="small-notice">{MANUAL_NOTE}</p>}
      {eraseCount > 0 && <p className="small-notice">{ERASE_NOTE}</p>}
      {outsideCount > 0 && (
        <p className="small-notice warn-notice">
          직접 그린 도형 중 {outsideCount}개는 가운데가 어느 동 윤곽에도 들지 않아(회색) 계산에 넣지 않았습니다. 해당 동 윤곽 안에 다시 그려 주세요.
        </p>
      )}
      <p className="small-notice">{NOTE}</p>
    </>
  );
}
