import { useEffect, useState } from 'react';
import { districtIdOf, getDistrict, getRegistry, type District, type RegistryView } from '../api';
import DistrictCard from './DistrictCard';
import { m2, pct } from '../format';
import type { AnalysisView, EnergyView } from '../types';
import BuildingTable from './BuildingTable';
import EnergySection from './EnergySection';

interface Props {
  view: AnalysisView;
  excludedIds: string[];
  offImageIds: string[];
  sensitivity: number;
  recalculating: boolean;
  error: string | null;
  onSensitivity: (n: number) => void;
  onToggle: (id: string) => void;
  onEnergy: (e: EnergyView) => void;
  truth: { enabled: boolean; areaM2: number; count: number } | null;
}

export default function ResultsPanel({ view, excludedIds, offImageIds, sensitivity, recalculating, error, onSensitivity, onToggle, onEnergy, truth }: Props) {
  const t = view.totals;
  const reg = useRegistry(view, excludedIds);
  const district = useDistrict(view.address);
  const regM2 = reg.data && reg.data.archAreaM2 > 0 ? reg.data.archAreaM2 : 0;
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
        <table className="ratio-table">
          <thead><tr><th>분모</th><th>면적</th><th>어레이 외곽 기준</th><th>모듈 픽셀 기준(하한)</th></tr></thead>
          <tbody>
            <tr>
              <td>분모 합(선택한 동)</td><td>{m2(t.denominatorM2)}</td>
              <td>{pct(t.ratioArray)}</td><td>{pct(t.ratioModule)}</td>
            </tr>
            <tr>
              <td>실제 건축면적(건축물대장{reg.data?.source === 'recap' ? ' 총괄표제부' : reg.data?.source === 'titles' ? ' 동별 합계' : ''})</td>
              <td>{reg.loading ? '조회 중' : regM2 > 0 ? m2(regM2) : reg.error ? '조회 실패' : '대장 없음'}</td>
              <td>{regM2 > 0 ? pct(t.arrayAreaM2 / regM2) : '—'}</td>
              <td>{regM2 > 0 ? pct(t.moduleAreaM2 / regM2) : '—'}</td>
            </tr>
          </tbody>
        </table>
        {reg.data && regM2 > 0 && (
          <p className="small">대장 지번 {reg.data.jibun} · 주건축물 {reg.data.mainCount}동{reg.data.titlesSumM2 > 0 && reg.data.source === 'recap' ? ` · 동별 표제부 합계 ${m2(reg.data.titlesSumM2)}` : ''}</p>
        )}
        {reg.error && <p className="small">{reg.error}</p>}
        {district && regM2 > 0 && <p className="small">정비구역 분석은 건축물대장을 선택한 동 가운데 필지 하나로 찾습니다. 구역이 여러 필지·단지로 나뉘면 대장 면적이 구역 전체보다 작을 수 있습니다.</p>}
        {district && <DistrictCard d={district} />}
        {recalculating && <p className="progress">다시 계산 중</p>}
        {error && <p className="error">{error}</p>}
        <p className="small-notice">{view.disclaimer}</p>
      </section>

      {view.energy && <EnergySection analysisId={view.id} energy={view.energy} registry={reg} onEnergy={onEnergy} />}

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

/** 단지(주소 필지)의 건축물대장 건축면적. 주소로 못 찾으면 선택한 동 윤곽의 가운데 좌표가 놓인 필지로 찾는다. */
function useRegistry(view: AnalysisView, excludedIds: string[]): { loading: boolean; data: RegistryView | null; error: string | null } {
  const [st, setSt] = useState<{ key: string; data: RegistryView | null; error: string | null } | null>(null);
  const key = view.id;
  useEffect(() => {
    let alive = true;
    const sel = view.buildings.filter((b) => !excludedIds.includes(b.id));
    const pts = (sel.length ? sel : view.buildings).flatMap((b) => b.ring);
    const lon = pts.length ? pts.reduce((s, p) => s + p[0], 0) / pts.length : null;
    const lat = pts.length ? pts.reduce((s, p) => s + p[1], 0) / pts.length : null;
    getRegistry(view.address, lon, lat).then(
      (data) => alive && setSt({ key, data, error: null }),
      (e: unknown) => alive && setSt({ key, data: null, error: e instanceof Error ? e.message : '건축물대장 조회 실패' }),
    );
    return () => { alive = false; };
    // 분석이 바뀔 때만 다시 조회한다(동 선택을 바꿀 때마다 부르지 않게).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!st || st.key !== key) return { loading: true, data: null, error: null };
  return { loading: false, data: st.data, error: st.error };
}

/** 정비구역에서 시작한 분석이면 그 구역 정보를 불러온다. */
function useDistrict(address: string): District | null {
  const id = districtIdOf(address);
  const [d, setD] = useState<District | null>(null);
  useEffect(() => {
    let alive = true;
    if (id) getDistrict(id).then((x) => alive && setD(x), () => alive && setD(null));
    return () => { alive = false; };
  }, [id]);
  return id && d?.id === id ? d : null;
}
