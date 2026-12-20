import { BUILDING_COLUMNS, m2, OFF_IMAGE_LABEL, pct } from '../format';
import type { AnalysisView } from '../types';

const OFF_IMAGE_NOTE = '영상 일부 밖: 윤곽 일부가 분석 영상 밖에 있어 그 부분은 판정하지 않았습니다. 비율이 실제보다 낮게 나왔을 수 있습니다.';

interface Props {
  view: AnalysisView;
  excludedIds: string[];
  offImageIds: string[];
  sensitivity: number;
  recalculating: boolean;
  error: string | null;
  onSensitivity: (n: number) => void;
  onToggle: (id: string) => void;
  truth: { enabled: boolean; areaM2: number; count: number } | null;
}

function RatioBar({ ratio }: { ratio: number | null }) {
  if (ratio === null) return <span className="badge badge--na">계산 불가</span>;
  const w = Math.max(0, Math.min(ratio, 1)) * 100;
  return (
    <div className="ratio-cell">
      <div className="ratio-bar"><div className="ratio-bar__fill" style={{ width: `${w}%` }} /></div>
      <span>{pct(ratio)}</span>
    </div>
  );
}

export default function ResultsPanel({ view, excludedIds, offImageIds, sensitivity, recalculating, error, onSensitivity, onToggle, truth }: Props) {
  const t = view.totals;
  const hasOffImage = view.results.some((r) => offImageIds.includes(r.id));
  return (
    <div className="results-panel">
      <section className="totals">
        <div className="totals__main">
          <span className="totals__label">어레이 외곽 기준</span>
          <span className="totals__value">{pct(t.ratioArray)}</span>
        </div>
        <div className="totals__sub">
          <span className="totals__label">모듈 픽셀 기준(하한)</span>
          <span>{pct(t.ratioModule)}</span>
        </div>
        <p className="muted">
          분모 합 {m2(t.denominatorM2)} · 어레이 외곽 면적 {m2(t.arrayAreaM2)} · 모듈 픽셀 면적 {m2(t.moduleAreaM2)}
        </p>
        {recalculating && <p className="progress">다시 계산 중</p>}
        {error && <p className="error">{error}</p>}
        <p className="small-notice">{view.disclaimer}</p>
      </section>

      <section className="sensitivity">
        <label htmlFor="sensitivity">판정 민감도 ({sensitivity > 0 ? `+${sensitivity}` : sensitivity})</label>
        <div className="sensitivity__row">
          <span>엄격</span>
          <input
            id="sensitivity"
            type="range"
            min={-5}
            max={5}
            step={1}
            value={sensitivity}
            onChange={(e) => onSensitivity(Number(e.target.value))}
          />
          <span>느슨</span>
        </div>
      </section>

      {truth?.enabled && (
        <section className="truth-box">
          <div>참값 면적 합(㎡): {truth.areaM2.toLocaleString('en-US', { maximumFractionDigits: 1 })} <span className="muted">({truth.count}개)</span></div>
          <div>참값 면적 ÷ 분모 합: {t.denominatorM2 > 0 ? pct(truth.areaM2 / t.denominatorM2) : '계산 불가'}</div>
        </section>
      )}

      <div className="table-wrap">
        <table className="results-table">
          <thead>
            <tr>{BUILDING_COLUMNS.map((c) => <th key={c}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {view.results.map((r) => {
              const excluded = excludedIds.includes(r.id);
              const off = offImageIds.includes(r.id);
              return (
                <tr key={r.id} className={excluded ? 'row--excluded' : undefined}>
                  <td>
                    {r.name}
                    {off && <span className="badge badge--warn">{OFF_IMAGE_LABEL}</span>}
                  </td>
                  <td><input type="checkbox" aria-label={`${r.name} 포함`} checked={!excluded} onChange={() => onToggle(r.id)} /></td>
                  <td>{m2(r.denominatorM2)}</td>
                  <td>{r.denominatorSource === 'official' ? '건축물대장' : '윤곽 도형'}</td>
                  <td>{m2(r.roofAreaM2)}</td>
                  <td>{m2(r.moduleAreaM2)}</td>
                  <td>{pct(r.ratioModule)}</td>
                  <td>{m2(r.arrayAreaM2)}</td>
                  <td><RatioBar ratio={r.ratioArray} /></td>
                  <td>{r.shadowShare === null ? '—' : pct(r.shadowShare)}</td>
                  <td>{r.lowConfidence ? <span className="badge badge--low">신뢰 낮음</span> : '보통'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {hasOffImage && <p className="small-notice">{OFF_IMAGE_NOTE}</p>}
    </div>
  );
}
