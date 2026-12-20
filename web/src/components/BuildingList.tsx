import type { Building } from '../types';

export const NO_BUILDINGS_MESSAGE = '이 위치의 건물 윤곽 데이터가 없습니다. 지도에서 직접 그려 주세요.';

interface Props {
  buildings: Building[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  /** 주소 검색으로 건물 목록을 한 번이라도 받았는지. 받기 전에는 빈 목록 안내를 띄우지 않는다. */
  searched: boolean;
}

export default function BuildingList({ buildings, selectedIds, onToggle, searched }: Props) {
  if (buildings.length === 0) {
    return searched ? <p className="notice-box">{NO_BUILDINGS_MESSAGE}</p> : <p className="muted">주소를 검색하면 건물 목록이 나옵니다.</p>;
  }
  return (
    <ul className="building-list">
      {buildings.map((b) => (
        <li key={b.id}>
          <label>
            <input type="checkbox" checked={selectedIds.includes(b.id)} onChange={() => onToggle(b.id)} />
            <span className="building-list__name">{b.name}</span>
            <span className="building-list__meta">
              {b.source === 'manual'
                ? '직접 그림'
                : b.officialAreaM2 !== null
                  ? `건축면적 ${b.officialAreaM2.toLocaleString('ko-KR')} ㎡`
                  : '건축면적 정보 없음'}
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}
