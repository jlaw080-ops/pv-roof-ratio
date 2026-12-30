import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, getShading, saveShadingHeights, type ShadingBuilding, type ShadingView } from '../api';
import { m2, pct } from '../format';
import { LEGEND_STEPS, SHADOW_COLOR, SOURCE_LABEL, SUNLIT_COLOR, isRoughSource, lossColor, shadedAt, viewBoxOf, withHeight } from '../shading';

const LOAD_ERROR = '음영을 계산하지 못했습니다. 잠시 후 다시 시도해 주세요.';
const PLAN_MARGIN_M = 60;

type Mode = 'annual' | 0 | 1 | 2;

/**
 * 옥상 음영 분석. 단지 안 동과 주변 건물의 그림자가 옥상에 드리우는 정도를 서버가 계산한다.
 * 브이월드와 건축물대장을 다시 조회하므로, 단추를 눌렀을 때만 계산한다.
 */
export default function ShadingSection({ analysisId, stale }: { analysisId: string; stale: string }) {
  const [view, setView] = useState<ShadingView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('annual');
  const [hourIndex, setHourIndex] = useState(5);
  const [computedFor, setComputedFor] = useState<string | null>(null);
  const alive = useRef(true);
  const seq = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  function load(job: () => Promise<ShadingView>) {
    const n = ++seq.current;
    setLoading(true);
    job().then(
      (v) => { if (alive.current && n === seq.current) { setView(v); setError(null); setComputedFor(stale); setLoading(false); } },
      (e: unknown) => { if (alive.current && n === seq.current) { setError(e instanceof ApiError ? e.message : LOAD_ERROR); setLoading(false); } },
    );
  }

  function onHeight(b: ShadingBuilding, value: number | null) {
    if (!view) return;
    if (value === null ? b.heightSource !== 'manual' : value === b.heightM && b.heightSource === 'manual') return;
    load(() => saveShadingHeights(analysisId, withHeight(view.buildings, b.id, value)));
  }

  return (
    <section className="shading">
      <div className="shading__head">
        <h3>옥상 음영 분석</h3>
        <button type="button" className="secondary" disabled={loading} onClick={() => load(() => getShading(analysisId))}>
          {loading ? '계산 중' : view ? '다시 계산' : '음영 계산하기'}
        </button>
      </div>
      {!view && !loading && !error && (
        <p className="small-notice">
          단지 안 동과 주변 건물의 그림자가 옥상에 드리우는 정도를 태양 위치로 계산합니다. 건물 높이는 건축물대장과 브이월드에서 가져옵니다.
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {view && computedFor !== stale && <p className="small-notice warn-notice">동 선택이나 어레이가 바뀌었습니다. [다시 계산]을 눌러야 결과에 반영됩니다.</p>}
      {view && <ShadingResultView view={view} mode={mode} setMode={setMode} hourIndex={hourIndex} setHourIndex={setHourIndex} onHeight={onHeight} busy={loading} />}
    </section>
  );
}

interface ResultProps {
  view: ShadingView; mode: Mode; setMode: (m: Mode) => void; hourIndex: number; setHourIndex: (i: number) => void;
  onHeight: (b: ShadingBuilding, v: number | null) => void; busy: boolean;
}

function ShadingResultView({ view, mode, setMode, hourIndex, setHourIndex, onHeight, busy }: ResultProps) {
  const t = view.totals;
  const a = view.assumptions;
  const byId = useMemo(() => new Map(view.buildings.map((b) => [b.id, b])), [view.buildings]);
  const others = view.buildings.filter((b) => b.role !== 'neighbor' && !view.results.some((r) => r.id === b.id));
  const share = (v: number) => (t.roofAreaM2 > 0 ? v / t.roofAreaM2 : null);

  return (
    <>
      {view.results.length === 0 ? (
        <p className="small-notice warn-notice">높이를 아는 동이 없어 계산하지 못했습니다. 아래 표에 동 높이를 넣어 주세요.</p>
      ) : (
        <>
          <div className="shading__tiles">
            <Tile label={`음영 적은 옥상(연 ${Math.round(a.goodLoss * 100)}% 이하)`} value={m2(t.goodAreaM2)} sub={`옥상의 ${pct(share(t.goodAreaM2))}`} strong />
            <Tile label="옥상 평균 연간 음영률" value={pct(t.roofLoss)} sub={`발전 손실로는 약 ${pct(t.roofLoss === null ? null : t.roofLoss * a.beamShare)}`} />
            <Tile label="지금 패널 자리의 음영률" value={t.panelLoss === null ? '패널 없음' : pct(t.panelLoss)} sub={t.panelLoss === null ? '' : `패널 ${m2(t.panelAreaM2)} · 손실 약 ${pct(t.panelLoss * a.beamShare)}`} />
          </div>
          <p className="small-notice">
            음영률은 맑은 날 한 해 동안 받는 직달 일사 가운데 그림자에 가려지는 몫입니다. 옥상 {m2(t.roofAreaM2)} 가운데 주의({Math.round(a.goodLoss * 100)}~{Math.round(a.fairLoss * 100)}%) {m2(t.fairAreaM2)}, 불리({Math.round(a.fairLoss * 100)}% 초과) {m2(t.poorAreaM2)}.
          </p>

          <div className="toolbar">
            <span className="segmented">
              <button type="button" className={mode === 'annual' ? 'secondary active' : 'secondary'} onClick={() => setMode('annual')}>연간 음영률</button>
              {view.days.map((d, i) => (
                <button key={d.key} type="button" className={mode === i ? 'secondary active' : 'secondary'} onClick={() => setMode(i as Mode)}>{d.label.replace(/\(.*\)/, '')}</button>
              ))}
            </span>
            {mode !== 'annual' && (
              <label className="shading__hour">
                <span>{view.hours[hourIndex]}시</span>
                <input type="range" min={0} max={view.hours.length - 1} step={1} value={hourIndex} onChange={(e) => setHourIndex(Number(e.target.value))} aria-label="시각" />
                <span className="muted">{view.days[mode]!.label}{view.days[mode]!.sunUp[hourIndex] ? '' : ' · 해가 낮아 계산하지 않는 시각'}</span>
              </label>
            )}
          </div>
          <Plan view={view} mode={mode} hourIndex={hourIndex} />
          <Legend mode={mode} />
        </>
      )}

      <div className="table-wrap">
        <table className="results-table">
          <thead>
            <tr>
              <th>동</th><th>높이(m)</th><th>높이 출처</th><th>옥상 면적</th><th>연간 음영률</th><th>동지 낮 그늘 면적</th>
              <th>음영 적은 면적</th><th>패널 면적</th><th>패널 자리 음영률</th>
            </tr>
          </thead>
          <tbody>
            {view.results.map((r) => {
              const b = byId.get(r.id)!;
              return (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td><HeightInput key={`${b.heightM}:${b.heightSource}`} b={b} disabled={busy} onCommit={(v) => onHeight(b, v)} /></td>
                  <td><SourceBadge b={b} /></td>
                  <td>{m2(r.roofAreaM2)}</td>
                  <td>{pct(r.roofLoss)}</td>
                  <td>{pct(r.winterShare)}</td>
                  <td>{m2(r.goodAreaM2)}</td>
                  <td>{r.panelAreaM2 > 0 ? m2(r.panelAreaM2) : '—'}</td>
                  <td>{r.panelLoss === null ? '—' : pct(r.panelLoss)}</td>
                </tr>
              );
            })}
            {others.map((b) => (
              <tr key={b.id} className="row--excluded">
                <td>{b.name}</td>
                <td><HeightInput key={`${b.heightM}:${b.heightSource}`} b={b} disabled={busy} onCommit={(v) => onHeight(b, v)} /></td>
                <td><SourceBadge b={b} /></td>
                <td colSpan={6} style={{ textAlign: 'left' }}>{b.role === 'excluded' ? '제외한 동(그림자만 만듦)' : '높이를 몰라 계산하지 못함'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small-notice">
        높이 칸을 고치면 그 값으로 다시 계산해 저장합니다(칸을 비우면 자료 값으로 돌아갑니다). 동지 낮 그늘 면적은 동지 9~15시에 그림자가 진 옥상 면적의 평균 비율입니다.
      </p>

      <details>
        <summary>가정과 한계</summary>
        <ul className="shading__notes">
          {view.notes.map((n) => <li key={n}>{n}</li>)}
          <li>주변 건물은 단지 둘레 {a.reachM} m까지 {view.counts.neighbors}곳을 넣었습니다. 높이는 건축물대장 높이, 대장 층수 × {a.floorM} m, 브이월드 높이, 브이월드 층수 × {a.floorM} m 순으로 씁니다.</li>
          <li>달마다 21일의 태양 위치를 30분 간격으로 계산하고, 고도 {a.minAltDeg}° 미만은 뺐습니다. 가중치는 맑은 날 직달 일사({view.tiltDeg > 0 ? `정남향 경사 ${view.tiltDeg}° 면` : '수평면'})입니다.</li>
          <li>발전 손실 어림값은 음영률에 직달 일사 비중 {Math.round(a.beamShare * 100)}%(가정)를 곱한 값입니다. 모듈 일부만 가려져도 직렬 회로 전체 출력이 떨어지는 효과는 넣지 않았습니다.</li>
          <li>패널 자리는 이 분석 기록의 어레이(자동 판정과 직접 그린 도형)입니다.</li>
        </ul>
      </details>
    </>
  );
}

function Tile({ label, value, sub, strong }: { label: string; value: string; sub: string; strong?: boolean }) {
  return (
    <div className={strong ? 'shading__tile shading__tile--strong' : 'shading__tile'}>
      <span className="shading__tile-label">{label}</span>
      <span className="shading__tile-value">{value}</span>
      <span className="muted">{sub}</span>
    </div>
  );
}

function SourceBadge({ b }: { b: ShadingBuilding }) {
  return (
    <span className={isRoughSource(b.heightSource) ? 'badge badge--warn' : 'badge badge--ok'}>
      {SOURCE_LABEL[b.heightSource]}{b.floors ? ` · ${b.floors}층` : ''}
    </span>
  );
}

function HeightInput({ b, disabled, onCommit }: { b: ShadingBuilding; disabled: boolean; onCommit: (v: number | null) => void }) {
  const [text, setText] = useState(b.heightM === null ? '' : String(b.heightM));
  function commit() {
    const t = text.trim();
    if (t === '') { onCommit(null); return; }
    const v = Number(t);
    if (!Number.isFinite(v) || v < 1 || v > 700) { setText(b.heightM === null ? '' : String(b.heightM)); return; }
    onCommit(Math.round(v * 10) / 10);
  }
  return (
    <input
      className="shading__height" type="number" min={1} max={700} step={0.1} inputMode="decimal" value={text} disabled={disabled}
      aria-label={`${b.name} 높이(m)`}
      onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
    />
  );
}

/** 북쪽이 위인 평면도. 옥상 격자를 음영률(또는 고른 시각의 그림자)로 칠한다. */
function Plan({ view, mode, hourIndex }: { view: ShadingView; mode: Mode; hourIndex: number }) {
  const box = viewBoxOf(view.buildings, PLAN_MARGIN_M);
  if (!box) return null;
  // SVG는 y가 아래로 커지므로 북쪽이 위로 가게 y를 뒤집는다.
  const path = (ring: Array<[number, number]>) => `${ring.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${-y}`).join(' ')} Z`;
  const center = (ring: Array<[number, number]>): [number, number] => [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  const inBox = (ring: Array<[number, number]>) => ring.some(([x, y]) => x >= box.minX && x <= box.minX + box.w && y >= box.minY && y <= box.minY + box.h);
  const neighbors = view.buildings.filter((b) => b.role === 'neighbor' && inBox(b.ring));
  const own = view.buildings.filter((b) => b.role !== 'neighbor');
  const font = Math.max(3.5, box.w / 90);
  const noSun = mode !== 'annual' && !view.days[mode]!.sunUp[hourIndex];
  return (
    <svg className="shading__plan" viewBox={`${box.minX} ${-(box.minY + box.h)} ${box.w} ${box.h}`} role="img" aria-label="옥상 음영 평면도(북쪽이 위)">
      <rect x={box.minX} y={-(box.minY + box.h)} width={box.w} height={box.h} fill="#eef0f3" />
      {neighbors.map((b) => (
        <path key={b.id} d={path(b.ring)} fill={b.heightM === null ? '#f7f7f8' : '#cfd4db'} stroke="#9aa0a8" strokeWidth={0.4} strokeDasharray={b.heightM === null ? '1.5 1.5' : undefined} />
      ))}
      {view.results.map((r) => (
        <g key={r.id}>
          {r.cells.map((c, i) => (
            <rect
              key={i} x={c[0]! - r.cellM / 2} y={-c[1]! - r.cellM / 2} width={r.cellM} height={r.cellM}
              fill={mode === 'annual' ? lossColor(c[2]! / 1000) : noSun ? '#b9bec7' : shadedAt(c[3 + mode]!, hourIndex) ? SHADOW_COLOR : SUNLIT_COLOR}
            />
          ))}
        </g>
      ))}
      {own.map((b) => (
        <path key={b.id} d={path(b.ring)} fill={view.results.some((r) => r.id === b.id) ? 'none' : '#dfe3e8'} stroke="#1d2330" strokeWidth={0.7} />
      ))}
      {neighbors.filter((b) => b.heightM !== null && b.heightM >= 30).map((b) => {
        const [x, y] = center(b.ring);
        return <text key={b.id} x={x} y={-y} fontSize={font * 0.85} textAnchor="middle" dominantBaseline="middle" fill="#4b5260">{Math.round(b.heightM!)}m</text>;
      })}
      {own.map((b) => {
        const [x, y] = center(b.ring);
        return (
          <text key={b.id} x={x} y={-y} fontSize={font} textAnchor="middle" dominantBaseline="middle" className="shading__label">
            {b.name.replace(/^.*\s/, '')}{b.heightM !== null ? ` ${Math.round(b.heightM)}m` : ''}
          </text>
        );
      })}
      <g transform={`translate(${box.minX + box.w - font * 3}, ${-(box.minY + box.h) + font * 4})`}>
        <path d={`M0 ${-font * 2.2} L${font * 0.9} ${font * 0.6} L0 0 L${-font * 0.9} ${font * 0.6} Z`} fill="#1d2330" />
        <text x={0} y={font * 2.2} fontSize={font} textAnchor="middle" fill="#1d2330">북</text>
      </g>
      <g transform={`translate(${box.minX + font * 2}, ${-box.minY - font * 2})`}>
        <rect x={0} y={-0.6} width={50} height={1.2} fill="#1d2330" />
        <text x={25} y={-font * 0.7} fontSize={font} textAnchor="middle" fill="#1d2330">50 m</text>
      </g>
    </svg>
  );
}

function Legend({ mode }: { mode: Mode }) {
  if (mode !== 'annual') {
    return (
      <p className="shading__legend">
        <span className="shading__swatch" style={{ background: SUNLIT_COLOR }} /> 햇빛
        <span className="shading__swatch" style={{ background: SHADOW_COLOR }} /> 그림자
        <span className="shading__swatch" style={{ background: '#cfd4db' }} /> 주변 건물(30 m 이상은 높이 표시)
        <span className="shading__swatch shading__swatch--dashed" /> 높이를 모르는 주변 건물
      </p>
    );
  }
  return (
    <p className="shading__legend">
      연간 음영률
      {LEGEND_STEPS.map((v) => (
        <span key={v}><span className="shading__swatch" style={{ background: lossColor(v) }} /> {Math.round(v * 100)}%</span>
      ))}
      <span className="shading__swatch" style={{ background: '#cfd4db' }} /> 주변 건물(30 m 이상은 높이 표시)
      <span className="shading__swatch shading__swatch--dashed" /> 높이를 모르는 주변 건물
    </p>
  );
}
