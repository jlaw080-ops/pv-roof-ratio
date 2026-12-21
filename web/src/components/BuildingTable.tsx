import { BUILDING_COLUMNS, m2, NOT_VISIBLE_LABEL, OFF_IMAGE_LABEL, pct, UNCERTAIN_LABEL } from '../format';
import type { BuildingResult, ImageCheck } from '../types';

const NOT_VISIBLE_NOTE =
  '영상에 건물 안 보임: 윤곽 자리에 건물 테두리가 거의 보이지 않아 처음부터 제외했습니다. 건물 데이터와 항공영상의 촬영 시점이 달라(공사 중·철거 등) 생기는 경우가 많습니다. 영상에서 건물이 보이면 포함으로 바꿔 주세요.';
const UNCERTAIN_NOTE = '건물 확인 필요: 윤곽 자리에 건물 테두리가 일부만 보입니다. 영상에서 윤곽이 옥상에 맞는지 확인해 주세요.';
const OFF_IMAGE_NOTE = '영상 일부 밖: 윤곽 일부가 분석 영상 밖에 있어 그 부분은 판정하지 않았습니다. 비율이 실제보다 낮게 나왔을 수 있습니다.';

interface Props {
  results: BuildingResult[];
  excludedIds: string[];
  offImageIds: string[];
  /** 영상에서 건물 테두리 확인 결과. 예전 기록은 없다. */
  imageCheck?: ImageCheck;
  /** 없으면 읽기 전용: 포함 칸에 체크박스 대신 '예'/'아니오'. */
  onToggle?: (id: string) => void;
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

const MANUAL_TABLE_NOTE = '‘직접 그림’은 카카오 위성지도를 보고 사람이 그려 어레이 외곽 면적에 더한 부분, ‘지움’은 사람이 오인식으로 보고 자동 판정에서 뺀 어레이 면적입니다(영상 판정 아님).';

/** 동별 결과 표(분석 화면과 보고서가 함께 쓴다). */
export default function BuildingTable({ results, excludedIds, offImageIds, imageCheck, onToggle }: Props) {
  const hasOffImage = results.some((r) => offImageIds.includes(r.id));
  const notVisible = imageCheck?.notVisibleIds ?? [];
  const uncertain = imageCheck?.uncertainIds ?? [];
  const hasNotVisible = results.some((r) => notVisible.includes(r.id));
  const hasUncertain = results.some((r) => uncertain.includes(r.id));
  return (
    <>
      <div className="table-wrap">
        <table className="results-table">
          <thead>
            <tr>{BUILDING_COLUMNS.map((c) => <th key={c}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {results.map((r) => {
              const excluded = excludedIds.includes(r.id);
              const off = offImageIds.includes(r.id);
              return (
                <tr key={r.id} className={excluded ? 'row--excluded' : undefined}>
                  <td>
                    {r.name}
                    {off && <span className="badge badge--warn">{OFF_IMAGE_LABEL}</span>}
                    {notVisible.includes(r.id) && <span className="badge badge--warn">{NOT_VISIBLE_LABEL}</span>}
                    {uncertain.includes(r.id) && <span className="badge badge--warn">{UNCERTAIN_LABEL}</span>}
                  </td>
                  <td>
                    {onToggle
                      ? <input type="checkbox" aria-label={`${r.name} 포함`} checked={!excluded} onChange={() => onToggle(r.id)} />
                      : excluded ? '아니오' : '예'}
                  </td>
                  <td>{m2(r.denominatorM2)}</td>
                  <td>{r.denominatorSource === 'official' ? '건축물대장' : '윤곽 도형'}</td>
                  <td>{m2(r.roofAreaM2)}</td>
                  <td>{m2(r.moduleAreaM2)}</td>
                  <td>{pct(r.ratioModule)}</td>
                  <td>
                    {m2(r.arrayAreaM2)}
                    {(r.manualAreaM2 ?? 0) > 0 && <span className="badge badge--manual">직접 그림 +{m2(r.manualAreaM2)}</span>}
                    {(r.erasedAreaM2 ?? 0) > 0 && <span className="badge badge--erase">지움 −{m2(r.erasedAreaM2)}</span>}
                  </td>
                  <td><RatioBar ratio={r.ratioArray} /></td>
                  <td>{r.shadowShare === null ? '—' : pct(r.shadowShare)}</td>
                  <td>{r.lowConfidence ? <span className="badge badge--low">신뢰 낮음</span> : '보통'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {results.some((r) => (r.manualAreaM2 ?? 0) > 0 || (r.erasedAreaM2 ?? 0) > 0) && <p className="small-notice">{MANUAL_TABLE_NOTE}</p>}
      {hasNotVisible && <p className="small-notice">{NOT_VISIBLE_NOTE}</p>}
      {hasUncertain && <p className="small-notice">{UNCERTAIN_NOTE}</p>}
      {hasOffImage && <p className="small-notice">{OFF_IMAGE_NOTE}</p>}
    </>
  );
}
