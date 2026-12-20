import { BUILDING_COLUMNS, m2, OFF_IMAGE_LABEL, pct } from '../format';
import type { BuildingResult } from '../types';

const OFF_IMAGE_NOTE = '영상 일부 밖: 윤곽 일부가 분석 영상 밖에 있어 그 부분은 판정하지 않았습니다. 비율이 실제보다 낮게 나왔을 수 있습니다.';

interface Props {
  results: BuildingResult[];
  excludedIds: string[];
  offImageIds: string[];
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

/** 동별 결과 표(분석 화면과 보고서가 함께 쓴다). */
export default function BuildingTable({ results, excludedIds, offImageIds, onToggle }: Props) {
  const hasOffImage = results.some((r) => offImageIds.includes(r.id));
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
    </>
  );
}
