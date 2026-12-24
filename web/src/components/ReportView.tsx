import { useEffect, useState } from 'react';
import { partlyOffImageIds } from '../adjust';
import { ApiError, apiUrl, getAnalysis, getEnergyBasis, xlsxUrl, type EnergyBasis } from '../api';
import { m2, pct, seoulDate } from '../format';
import { analysisHash } from '../route';
import type { AnalysisView, EnergyView, PvParams } from '../types';
import BuildingTable from './BuildingTable';
import { EnergyTable } from './EnergySection';
import StaticOverlay from './StaticOverlay';
import '../print.css';

const LOADING_MESSAGE = '보고서를 불러오는 중입니다';
const UNKNOWN_ERROR = '알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';

const PARAM_LABELS: Array<[keyof PvParams, string]> = [
  ['blueMinusRed', '청색−적색 최소'],
  ['greenMinusRed', '녹색−적색 최소'],
  ['brightnessMin', '밝기 하한'],
  ['brightnessMax', '밝기 상한'],
  ['minBlobM2', '최소 덩어리 면적(㎡)'],
  ['shadowBrightnessMax', '그림자 밝기 상한'],
];

const METHOD_LINES = [
  '색 조건으로 후보 픽셀을 고릅니다',
  '점 잡음과 작은 덩어리를 지웁니다',
  '옥상 윤곽 안에 있는 픽셀만 셉니다',
];

const LIMITATIONS = [
  '영상 촬영 시점이 현재와 다를 수 있습니다.',
  '면적은 위에서 본 수평 투영면적입니다.',
  '그림자 속 모듈과 검은색 모듈은 검출되지 않을 수 있습니다.',
  '색이 모듈과 비슷해도 모듈 테두리·줄 사이 틈 같은 무늬가 없는 평평한 면(짙은 색 지붕 등)은 태양광에서 뺐습니다.',
  '고층 건물은 영상에서 옥상이 바닥 윤곽과 어긋나 보이므로, 윤곽을 옥상 위치로 자동으로 맞추고(필요하면 직접 조정) 계산했습니다.',
  '윤곽 자리에 건물 테두리가 거의 보이지 않는 동(건물 데이터와 영상의 시점 차이 등)은 처음부터 제외하고 표에 표시했습니다.',
  '모듈 픽셀 기준은 하한, 어레이 외곽 기준은 프레임과 모듈 사이 틈을 포함한 값입니다.',
];

const SOURCE_LINE = '영상·건물 정보: 브이월드(국토교통부)';
const MANUAL_SOURCE = '카카오 위성지도를 보고 사람이 직접 그림(영상 판정 아님, 내부 검토용)';
const ERASE_SOURCE = '카카오 위성지도를 보고 사람이 태양광이 아니라고 판단해 자동 판정에서 뺌(내부 검토용)';

export default function ReportView({ id }: { id: string }) {
  const [view, setView] = useState<AnalysisView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getAnalysis(id).then(
      (v) => { if (alive) setView(v); },
      (e: unknown) => { if (alive) setError(e instanceof ApiError ? e.message : UNKNOWN_ERROR); },
    );
    return () => { alive = false; };
  }, [id]);

  if (error) return <div className="placeholder"><p className="error">{error}</p></div>;
  if (!view) return <div className="placeholder"><p>{LOADING_MESSAGE}</p></div>;
  return <Report view={view} />;
}

function Report({ view }: { view: AnalysisView }) {
  const t = view.totals;
  const excludedIds = view.state.excludedIds;
  const offImageIds = partlyOffImageIds(view.geo, view.buildings, view.results);
  const includedCount = view.results.filter((r) => r.included).length;
  const sensitivity = view.state.sensitivity;
  const rings = view.buildings.map((b) => ({ id: b.id, name: b.name, ringPx: b.ringPx, excluded: excludedIds.includes(b.id) }));

  return (
    <div className="report-scroll">
      <article className="report">
        <div className="report__actions no-print">
          <a className="button-link" href={analysisHash(view.id)}>분석 화면으로</a>
          <span className="toolbar__spacer" />
          <a className="button-link" href={xlsxUrl(view.id)} download>엑셀</a>
          <button type="button" className="report__print" onClick={() => window.print()}>PDF로 저장</button>
        </div>

        <h2 className="report__title">옥상 태양광 설치비율 분석 보고서</h2>

        <section className="report__section">
          <h3>요약</h3>
          <table className="report-kv">
            <tbody>
              <tr><th>주소</th><td>{view.address}</td></tr>
              <tr><th>분석일</th><td>{seoulDate(view.createdAt)}</td></tr>
              <tr><th>어레이 외곽 기준</th><td><strong>{pct(t.ratioArray)}</strong> ({m2(t.arrayAreaM2)})</td></tr>
              {view.state?.autoOff && (
                <tr><th>자동 판정</th><td>모두 지움 — 어레이 면적은 사람이 직접 그린 것만</td></tr>
              )}
              {(t.detectAreaM2 ?? 0) > 0 && (
                <tr><th>그중 찾을 범위에서 찾은 면적</th><td>{m2(t.detectAreaM2 ?? 0)} — 사람이 범위만 지정, 판정은 브이월드 영상(분모 제외)</td></tr>
              )}
              {(t.manualAreaM2 ?? 0) > 0 && (
                <tr><th>그중 직접 그린 면적</th><td>{m2(t.manualAreaM2)} — {MANUAL_SOURCE}</td></tr>
              )}
              {(t.erasedAreaM2 ?? 0) > 0 && (
                <tr><th>오인식으로 지운 면적</th><td>{m2(t.erasedAreaM2)} — {ERASE_SOURCE}</td></tr>
              )}
              <tr><th>모듈 픽셀 기준(하한)</th><td>{pct(t.ratioModule)} ({m2(t.moduleAreaM2)})</td></tr>
              <tr><th>분모 합</th><td>{m2(t.denominatorM2)}</td></tr>
              <tr><th>포함한 동 수</th><td>{includedCount}개 동</td></tr>
            </tbody>
          </table>
        </section>

        {view.energy && <EnergyReport energy={view.energy} />}

        <section className="report__section">
          <h3>분석 영상</h3>
          <figure className="report__figure">
            <StaticOverlay
              imageSrc={apiUrl(view.imageUrl)}
              maskSrc={view.maskPng}
              width={view.geo.width}
              height={view.geo.height}
              rings={rings}
            />
            <figcaption className="small-notice">노란 실선: 포함한 동 · 회색 점선: 제외한 동 · 색칠한 부분: 태양광으로 판정한 픽셀</figcaption>
          </figure>
          <p className="notice-box">{view.notice}</p>
        </section>

        <section className="report__section">
          <h3>판정 방법</h3>
          <table className="report-kv">
            <tbody>
              {PARAM_LABELS.map(([key, label]) => (
                <tr key={key}><th>{label}</th><td>{view.params[key]}</td></tr>
              ))}
              <tr><th>판정 민감도</th><td>{sensitivity > 0 ? `+${sensitivity}` : sensitivity}</td></tr>
            </tbody>
          </table>
          <ol className="report__list">
            {METHOD_LINES.map((l) => <li key={l}>{l}</li>)}
          </ol>
        </section>

        <section className="report__section">
          <h3>동별 결과</h3>
          <BuildingTable results={view.results} excludedIds={excludedIds} offImageIds={offImageIds} imageCheck={view.imageCheck} />
        </section>

        <section className="report__section">
          <h3>한계</h3>
          <ul className="report__list">
            {LIMITATIONS.map((l) => <li key={l}>{l}</li>)}
          </ul>
          <p className="small-notice">{view.disclaimer}</p>
        </section>

        <section className="report__section">
          <h3>출처</h3>
          <p className="report__source">{SOURCE_LINE}</p>
        </section>
      </article>
    </div>
  );
}

/** 보고서의 용량·신재생 설치비율. 어떤 가정으로 나온 값인지 함께 적는다. */
function EnergyReport({ energy }: { energy: EnergyView }) {
  const [basis, setBasis] = useState<EnergyBasis | null>(null);
  useEffect(() => {
    let alive = true;
    getEnergyBasis().then((b) => { if (alive) setBasis(b); }, () => undefined);
    return () => { alive = false; };
  }, []);
  const i = energy.inputs;
  const use = i.useKey === basis?.customUse ? '직접 입력' : basis?.uses.find((u) => u.key === i.useKey)?.label ?? '';
  return (
    <section className="report__section">
      <h3>설치 용량과 신재생에너지 설치비율</h3>
      <EnergyTable energy={energy} />
      <table className="report-kv">
        <tbody>
          <tr><th>모듈 가정</th><td>{i.moduleW}W, {i.moduleLongMm} × {i.moduleShortMm}mm ({energy.wattPerM2.toFixed(1)} W/㎡), 점유율 {i.fillPct}%, 경사각 {i.tiltDeg > 0 ? `${i.tiltDeg}°` : '보정 안 함'}</td></tr>
          <tr><th>연면적(주차장 제외)</th><td>{i.floorAreaM2 === null ? '입력하지 않음' : `${m2(i.floorAreaM2)} (${i.floorSource === 'registry' ? '건축물대장' : '직접 입력'})`}</td></tr>
          <tr><th>계수 기준일</th><td>{i.baseDate ? `${i.baseDate} (사업시행인가 신청일)` : '현행 계수'}</td></tr>
          <tr><th>단위 에너지사용량</th><td>{energy.unitUseKwh === null ? '입력하지 않음' : `${energy.unitUseKwh} kWh/㎡·yr`} {use}{energy.useFactor !== 1 ? ` × 용도별 보정계수 ${energy.useFactor}` : ''}</td></tr>
          <tr><th>지역계수</th><td>{energy.regionFactor === null ? '고르지 않음' : `${energy.regionFactor.toFixed(2)} (${i.regionKey})`}</td></tr>
          {basis && <tr><th>태양광 생산량 기준</th><td>{basis.pvYield.toLocaleString('en-US')} kWh/kW·yr × 보정계수 {energy.pvFactor ?? '자료 없음'} (고정식)</td></tr>}
        </tbody>
      </table>
      <ul className="report__list">{energy.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      {basis && <ul className="report__list small-notice">{basis.sources.map((s) => <li key={s.url}>{s.covers}: {s.label}</li>)}</ul>}
    </section>
  );
}
