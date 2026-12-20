import type { Building, LonLat } from './types';

/** 선택 목록에 id가 있으면 빼고, 없으면 끝에 넣는다. */
export function toggle(selected: string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
}

/** 지도에서 직접 그린 다각형을 'manual-N' 건물로 목록 끝에 넣는다. N은 기존 직접 그린 건물 번호 중 최댓값 + 1. */
export function addManual(buildings: Building[], ring: LonLat[]): Building[] {
  let max = 0;
  for (const b of buildings) {
    const m = /^manual-(\d+)$/.exec(b.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  const n = max + 1;
  const building: Building = {
    id: `manual-${n}`,
    name: `직접 그린 건물 ${n}`,
    pnu: null,
    ring: ring.map(([lon, lat]) => [lon, lat] as LonLat),
    officialAreaM2: null,
    source: 'manual',
    approvalDate: null,
  };
  return [...buildings, building];
}
