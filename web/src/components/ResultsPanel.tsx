import { m2, pct } from '../format';
import type { AnalysisView } from '../types';
import BuildingTable from './BuildingTable';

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

export default function ResultsPanel({ view, excludedIds, offImageIds, sensitivity, recalculating, error, onSensitivity, onToggle, truth }: Props) {
  const t = view.totals;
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
          분모 합 {m2(t.denominatorM2)} · 어레이 외곽 면적 {m2(t.arrayAreaM2)}
          {(t.manualAreaM2 ?? 0) > 0 && <> (그중 직접 그림 {m2(t.manualAreaM2)})</>}
          {view.state?.autoOff && <> · 자동 판정 끔(직접 그린 것만)</>}
          {(t.detectAreaM2 ?? 0) > 0 && <> (그중 찾을 범위에서 찾음 {m2(t.detectAreaM2 ?? 0)}, 분모 제외)</>}
          {(t.erasedAreaM2 ?? 0) > 0 && <> (오인식 지움 −{m2(t.erasedAreaM2)})</>} · 모듈 픽셀 면적 {m2(t.moduleAreaM2)}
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

      <BuildingTable results={view.results} excludedIds={excludedIds} offImageIds={offImageIds} imageCheck={view.imageCheck} onToggle={onToggle} />
    </div>
  );
}
