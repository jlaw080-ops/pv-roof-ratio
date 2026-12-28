import { useEffect, useRef, useState } from 'react';
import { ApiError, batchXlsxUrl, getBatchAnalysis, getRegistry, type AnalysisRow, type BasisSummary, type BatchAnalysis } from '../api';
import { floorOf, mergePermitCsv, type BatchItem } from '../batch';
import { m2, pct, pct2 } from '../format';
import { analysisHash } from '../route';

const UNKNOWN_ERROR = '알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : UNKNOWN_ERROR);

type Basis = 'change' | 'first';
type Sort = 'index' | 'share' | 'date' | 'roof';
const BASIS_LABEL: Record<Basis, string> = { change: '착공 전 변경인가', first: '최초 인가' };

interface Props {
  id: string;
  items: BatchItem[];
  /** 일괄 분석이 도는 동안에는 목록을 고치지 않는다. */
  busy: boolean;
  save: (index: number, item: BatchItem) => Promise<void>;
}

const day = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** 가로축 인가일, 세로축 비율. 점은 태양광 비율, 짧은 가로선은 그 단지의 당시 의무비율. */
function Chart({ rows, basis }: { rows: AnalysisRow[]; basis: Basis }) {
  const [tip, setTip] = useState<number | null>(null);
  const pts = rows.filter((r) => r[basis].date !== null && r[basis].pvRatio !== null).map((r) => ({ r, v: r[basis], t: day(r[basis].date!) }));
  if (pts.length === 0) return <p className="small-notice">그릴 단지가 없습니다. 인가일과 연면적이 있고 분석이 끝난 단지만 그립니다.</p>;
  const W = 760, H = 340, L = 44, R = 14, T = 12, B = 30;
  const y0 = new Date(Math.min(...pts.map((p) => p.t))).getUTCFullYear();
  const y1 = new Date(Math.max(...pts.map((p) => p.t))).getUTCFullYear() + 1;
  const t0 = Date.UTC(y0, 0, 1), t1 = Date.UTC(y1, 0, 1);
  const top = Math.max(0.02, ...pts.map((p) => Math.max(p.v.pvRatio!, p.v.requiredRate ?? 0))) * 1.1;
  const step = top > 0.08 ? 0.02 : 0.01;
  const x = (t: number) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const y = (v: number) => H - B - (v / top) * (H - T - B);
  const years = Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i);
  const everyYear = Math.ceil(years.length / 10);
  const cls = (p: (typeof pts)[number]) => (p.v.requiredRate === null ? 'na' : p.v.pvRatio! >= p.v.requiredRate ? 'ok' : 'under');
  const shown = tip === null ? null : pts.find((p) => p.r.index === tip) ?? null;
  return (
    <div className="ba-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${BASIS_LABEL[basis]} 시점별 의무비율과 태양광 비율`}>
        {Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="ba-chart__grid" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" className="ba-chart__tick">{Math.round(v * 100)}%</text>
          </g>
        ))}
        {years.filter((_, i) => i % everyYear === 0).map((yr) => (
          <text key={yr} x={x(Date.UTC(yr, 0, 1))} y={H - 10} textAnchor="middle" className="ba-chart__tick">{yr}</text>
        ))}
        {pts.filter((p) => p.v.requiredRate !== null).map((p) => (
          <g key={`q${p.r.index}`}>
            <line x1={x(p.t)} x2={x(p.t)} y1={y(p.v.pvRatio!)} y2={y(p.v.requiredRate!)} className="ba-chart__gap" />
            <line x1={x(p.t) - 6} x2={x(p.t) + 6} y1={y(p.v.requiredRate!)} y2={y(p.v.requiredRate!)} className="ba-chart__req" />
          </g>
        ))}
        {pts.map((p) => (
          <circle
            key={p.r.index} cx={x(p.t)} cy={y(p.v.pvRatio!)} r={5}
            className={`ba-dot ba-dot--${cls(p)}${p.v.assumed ? ' ba-dot--hollow' : ''}`}
            onPointerEnter={() => setTip(p.r.index)} onPointerLeave={() => setTip(null)} onClick={() => setTip(p.r.index)}
          />
        ))}
      </svg>
      {shown && (
        <div className="ba-tip" style={{ left: `${(x(shown.t) / W) * 100}%`, top: `${(y(shown.v.pvRatio!) / H) * 100}%` }}>
          <strong>{shown.r.index + 1}. {shown.r.name}</strong>
          <div>{BASIS_LABEL[basis]} {shown.v.date}</div>
          <div>당시 의무비율 {shown.v.requiredLabel}</div>
          <div>태양광 비율 {pct2(shown.v.pvRatio)}</div>
          {shown.v.share !== null && <div>채운 몫 {Math.round(shown.v.share * 100)}%</div>}
        </div>
      )}
      <ul className="ba-legend">
        <li><span className="ba-sw ba-sw--req" />당시 의무비율</li>
        <li><span className="ba-sw ba-sw--under" />태양광 비율(의무비율보다 낮음)</li>
        <li><span className="ba-sw ba-sw--ok" />태양광 비율(의무비율 이상)</li>
        <li><span className="ba-sw ba-sw--na" />의무비율 미확인·서울 밖</li>
        <li><span className="ba-sw ba-sw--hollow" />속이 빈 점: 2017.9.28. 전 기준(분모가 가정값)</li>
      </ul>
    </div>
  );
}

function Cards({ s }: { s: BasisSummary }) {
  return (
    <div className="ba-cards">
      <div className="ba-card"><div className="ba-card__label">비교 가능한 단지</div><div className="ba-card__value">{s.compared}곳</div></div>
      <div className="ba-card"><div className="ba-card__label">태양광만으로 의무비율 이상</div><div className="ba-card__value">{s.over}곳</div></div>
      <div className="ba-card"><div className="ba-card__label">당시 의무비율 가운데값</div><div className="ba-card__value">{s.medianRequiredRate === null ? '—' : pct(s.medianRequiredRate)}</div></div>
      <div className="ba-card"><div className="ba-card__label">태양광 비율 가운데값</div><div className="ba-card__value">{s.medianPvRatio === null ? '—' : pct2(s.medianPvRatio)}</div></div>
      <div className="ba-card"><div className="ba-card__label">태양광이 채운 몫 가운데값</div><div className="ba-card__value">{s.medianShare === null ? '—' : `${Math.round(s.medianShare * 100)}%`}</div></div>
    </div>
  );
}

export default function BatchAnalysisView({ id, items, busy, save }: Props) {
  const [data, setData] = useState<BatchAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [basis, setBasis] = useState<Basis>('change');
  const [sort, setSort] = useState<Sort>('index');
  const [version, setVersion] = useState(0);
  const [work, setWork] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    getBatchAnalysis(id).then(
      (a) => { if (alive.current) { setData(a); setError(null); } },
      (e: unknown) => { if (alive.current) setError(messageOf(e)); },
    );
    return () => { alive.current = false; };
  }, [id, version]);

  async function onCsv(file: File | undefined) {
    if (!file || busy || work) return;
    setWork('CSV를 반영하는 중입니다');
    setMessage(null);
    try {
      const r = mergePermitCsv(items, await file.text());
      for (const i of r.changed) await save(i, r.items[i]);
      if (alive.current) {
        setMessage(`${r.changed.length}곳에 반영했습니다.${r.unmatched.length > 0 ? ` 목록에서 찾지 못한 단지 ${r.unmatched.length}곳: ${r.unmatched.slice(0, 8).join(', ')}${r.unmatched.length > 8 ? ' 등' : ''}` : ''}`);
      }
    } finally {
      if (alive.current) { setWork(null); setVersion((v) => v + 1); }
    }
  }

  /** 연면적이 빈 단지를 건축물대장에서 채운다. 한 곳씩 차례로 조회한다. */
  async function fillFloors() {
    if (busy || work) return;
    setMessage(null);
    const targets = items.map((x, i) => ({ x, i })).filter(({ x }) => !x.floorAreaM2);
    let filled = 0;
    try {
      for (const [n, { x, i }] of targets.entries()) {
        if (!alive.current) return;
        setWork(`건축물대장에서 연면적을 받는 중입니다 (${n + 1}/${targets.length})`);
        try {
          const floor = floorOf((await getRegistry(x.address, x.lon, x.lat)).floor);
          if (floor !== null) { await save(i, { ...x, floorAreaM2: floor, floorSource: 'registry' }); filled++; }
        } catch {
          // 조회되지 않는 단지는 빈칸으로 둔다
        }
      }
      if (alive.current) setMessage(`${targets.length}곳 가운데 ${filled}곳의 연면적을 채웠습니다. 나머지는 대장에서 찾지 못해 CSV로 넣어야 합니다.`);
    } finally {
      if (alive.current) { setWork(null); setVersion((v) => v + 1); }
    }
  }

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p>결과 분석을 불러오는 중입니다</p>;

  const s = data.summary[basis];
  const noDates = items.filter((x) => !x.firstPermitDate && !x.changePermitDate).length;
  const noFloor = items.filter((x) => !x.floorAreaM2).length;
  const rows = data.rows.slice().sort((a, b) => {
    if (sort === 'share') return (b[basis].share ?? -1) - (a[basis].share ?? -1);
    if (sort === 'roof') return (b.roofRatio ?? -1) - (a.roofRatio ?? -1);
    if (sort === 'date') return (a[basis].date ?? '9999').localeCompare(b[basis].date ?? '9999');
    return a.index - b.index;
  });

  return (
    <div className="ba">
      <p className="ba-lead">
        {s.compared === 0
          ? '아직 비교할 수 있는 단지가 없습니다. 분석이 끝난 단지에 인가일과 연면적이 있어야 합니다.'
          : <>{BASIS_LABEL[basis]} 시점의 의무비율과 비교할 수 있는 <strong>{s.compared}곳</strong> 가운데, 옥상 태양광만으로 그 비율 이상인 단지는 <strong>{s.over}곳</strong>입니다.</>}
      </p>
      <p className="small-notice warn-notice">{data.notes[0]}</p>

      <div className="toolbar">
        {(['change', 'first'] as const).map((b) => (
          <button key={b} type="button" className={basis === b ? 'secondary active' : 'secondary'} aria-pressed={basis === b} onClick={() => setBasis(b)}>{BASIS_LABEL[b]} 기준</button>
        ))}
        <span className="toolbar__spacer" />
        <label className={`button-link${busy || work ? ' is-disabled' : ''}`}>
          인가일·연면적 CSV 반영
          <input type="file" accept=".csv,text/csv" hidden disabled={busy || work !== null} onChange={(e) => { void onCsv(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {noFloor > 0 && <button type="button" className="secondary" disabled={busy || work !== null} onClick={() => void fillFloors()}>빈 연면적을 건축물대장에서 채우기 ({noFloor}곳)</button>}
        <a className="button-link" href={batchXlsxUrl(id)} download>엑셀</a>
      </div>
      {work && <p className="progress">{work}</p>}
      {message && <p className="small-notice">{message}</p>}
      {(noDates > 0 || noFloor > 0) && (
        <p className="small-notice">
          인가일이 없는 단지 {noDates}곳, 연면적이 없는 단지 {noFloor}곳은 비교에서 빠집니다.
          CSV에는 ‘단지명’ 또는 ‘주소’ 열과 함께 ‘최초 사업시행인가일’, ‘착공 전 마지막 변경인가 신청일’(변경이 없으면 ‘변경 없음’), ‘연면적(㎡)’ 열을 넣으면 됩니다.
        </p>
      )}

      <Cards s={s} />
      <h3>인가일별 의무비율과 태양광 비율</h3>
      <p className="small-notice">점은 태양광에 의한 비율, 짧은 가로선은 그 단지의 당시 의무비율입니다. 둘을 잇는 세로선이 차이입니다.</p>
      <Chart rows={data.rows} basis={basis} />

      <h3>단지별 표</h3>
      <div className="toolbar">
        {([['index', '번호순'], ['share', '채운 몫 큰 순'], ['date', '인가일순'], ['roof', '건축면적 대비 큰 순']] as const).map(([k, label]) => (
          <button key={k} type="button" className={sort === k ? 'secondary active' : 'secondary'} aria-pressed={sort === k} onClick={() => setSort(k)}>{label}</button>
        ))}
      </div>
      <div className="table-wrap">
        <table className="results-table">
          <thead>
            <tr><th>#</th><th>단지</th><th>건축면적</th><th>태양광 면적</th><th>건축면적 대비</th><th>{BASIS_LABEL[basis]}일</th><th>당시 의무비율</th><th>태양광 비율</th><th>채운 몫</th><th>추정 용량</th><th>연면적(주차장 제외)</th><th>확인할 점</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const v = r[basis];
              return (
                <tr key={r.index}>
                  <td>{r.index + 1}</td>
                  <td>{r.analysisId ? <a href={analysisHash(r.analysisId)} target="_blank" rel="noreferrer">{r.name}</a> : r.name}</td>
                  <td>{r.buildingAreaM2 === null ? '—' : <>{m2(r.buildingAreaM2)}<span className="small"> {r.buildingAreaSource === 'list' ? '목록' : r.buildingAreaSource === 'registry' ? '대장' : r.buildingAreaSource === 'outline' ? '윤곽' : ''}</span></>}</td>
                  <td>{r.arrayAreaM2 === null ? '—' : m2(r.arrayAreaM2)}</td>
                  <td>{r.roofRatio === null ? '—' : pct(r.roofRatio)}</td>
                  <td>{v.date ?? '—'}</td>
                  <td>{v.requiredLabel}</td>
                  <td>{v.pvRatio === null ? '—' : pct2(v.pvRatio)}{v.assumed && v.pvRatio !== null && <span className="badge badge--low">가정</span>}</td>
                  <td>{v.share === null ? '—' : `${Math.round(v.share * 100)}%`}</td>
                  <td>{r.capacityKw === null ? '—' : `${Math.round(r.capacityKw).toLocaleString('en-US')} kW`}</td>
                  <td>{r.floorAreaM2 === null ? '—' : <>{m2(r.floorAreaM2)}<span className="small"> {r.floorSource === 'list' ? '목록' : r.floorSource === 'registry' ? '대장' : ''}</span></>}</td>
                  <td className="ba-notes">{r.notes.join(' · ')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <details className="ba-details">
        <summary>계산 방법과 한계</summary>
        <ul>{data.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      </details>
    </div>
  );
}
