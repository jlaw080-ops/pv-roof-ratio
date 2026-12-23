import type { AdjustState, GeoImage, LonLat, ManualArray, Pt } from './types';

// 모든 함수는 새 객체를 돌려주고 인자는 바꾸지 않는다.

export function initialState(): AdjustState {
  return { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] };
}

function copy(s: AdjustState): AdjustState {
  const offsets: Record<string, Pt> = {};
  for (const [k, v] of Object.entries(s.offsets)) offsets[k] = [v[0], v[1]];
  const c: AdjustState = { sensitivity: s.sensitivity, globalOffset: [s.globalOffset[0], s.globalOffset[1]], offsets, excludedIds: [...s.excludedIds] };
  if (s.manualArrays?.length) c.manualArrays = s.manualArrays.map(copyManual);
  if (s.autoOff) c.autoOff = true;
  if (s.kakaoOffsets && Object.keys(s.kakaoOffsets).length > 0) {
    c.kakaoOffsets = Object.fromEntries(Object.entries(s.kakaoOffsets).map(([k, v]) => [k, [v[0], v[1]] as LonLat]));
  }
  return c;
}

function copyManual(m: ManualArray): ManualArray {
  const ring = m.ring.map(([x, y]) => [x, y] as LonLat);
  const c: ManualArray = m.kind === 'erase' || m.kind === 'detect' ? { ring, kind: m.kind } : { ring };
  if (m.owner && m.kind !== 'detect') c.owner = m.owner;
  return c;
}

/** 직접 그린 도형(어레이 더하기 또는 지우기 영역)을 하나 더한다(꼭짓점 3개 미만은 무시). */
export function addManualArray(s: AdjustState, ring: LonLat[], kind: 'add' | 'erase' | 'detect' = 'add', owner?: string): AdjustState {
  const c = copy(s);
  if (ring.length < 3) return c;
  c.manualArrays = [...(c.manualArrays ?? []), copyManual(owner ? { ring, kind, owner } : { ring, kind })];
  return c;
}

/** index번째 직접 그린 어레이를 지운다. 비면 항목 자체를 뺀다. */
export function removeManualArray(s: AdjustState, index: number): AdjustState {
  const c = copy(s);
  const list = (c.manualArrays ?? []).filter((_, i) => i !== index);
  if (list.length) c.manualArrays = list;
  else delete c.manualArrays;
  return c;
}

/** 반올림 후 −5~5로 자른다. */
export function setSensitivity(s: AdjustState, n: number): AdjustState {
  const c = copy(s);
  const r = Math.round(Number.isFinite(n) ? n : 0);
  c.sensitivity = Math.max(-5, Math.min(5, r)) + 0; // -0 방지
  return c;
}

/** 한 동의 윤곽을 영상 픽셀 단위로 옮긴다(누적). */
export function dragBuilding(s: AdjustState, id: string, dx: number, dy: number): AdjustState {
  const c = copy(s);
  const prev = c.offsets[id] ?? [0, 0];
  c.offsets[id] = [prev[0] + dx, prev[1] + dy];
  return c;
}

/** 모든 윤곽을 함께 옮긴다(누적). */
export function dragAll(s: AdjustState, dx: number, dy: number): AdjustState {
  const c = copy(s);
  c.globalOffset = [c.globalOffset[0] + dx, c.globalOffset[1] + dy];
  return c;
}

/**
 * 윤곽 이동(전체·동별)만 base(기본: 이동 없음)로 되돌린다. 민감도와 제외 목록은 그대로.
 * base에 자동 맞춤 값을 주면 자동 맞춤 위치로 돌아간다.
 */
export function resetOffsets(s: AdjustState, base: Record<string, Pt> = {}): AdjustState {
  const c = copy(s);
  c.globalOffset = [0, 0];
  c.offsets = {};
  for (const [k, v] of Object.entries(base)) c.offsets[k] = [v[0], v[1]];
  return c;
}

/** 윤곽 이동이 base와 같은가. */
export function offsetsEqual(s: AdjustState, base: Record<string, Pt> = {}): boolean {
  if (s.globalOffset[0] !== 0 || s.globalOffset[1] !== 0) return false;
  const norm = (o: Record<string, Pt>) =>
    Object.entries(o).filter(([, [x, y]]) => x !== 0 || y !== 0).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify(norm(s.offsets)) === JSON.stringify(norm(base));
}

export function toggleExcluded(s: AdjustState, id: string): AdjustState {
  const c = copy(s);
  c.excludedIds = c.excludedIds.includes(id) ? c.excludedIds.filter((x) => x !== id) : [...c.excludedIds, id];
  return c;
}

/**
 * 포함된 동 중 윤곽 꼭짓점 일부가 영상 [0,width]×[0,height] 밖에 있는데도 비율이 계산된 동.
 * 영상 밖 부분은 판정되지 않으므로 비율이 실제보다 작게 나올 수 있다.
 */
export function partlyOffImageIds(
  geo: Pick<GeoImage, 'width' | 'height'>,
  buildings: Array<{ id: string; ringPx: Pt[] }>,
  results: Array<{ id: string; included: boolean; ratioArray: number | null }>,
): string[] {
  const ringOf = new Map(buildings.map((b) => [b.id, b.ringPx]));
  const out: string[] = [];
  for (const r of results) {
    if (!r.included || r.ratioArray === null) continue;
    const ring = ringOf.get(r.id);
    if (!ring) continue;
    if (ring.some(([x, y]) => x < 0 || y < 0 || x > geo.width || y > geo.height)) out.push(r.id);
  }
  return out;
}

/** 자동 판정 전체 끄기/켜기. */
export function setAutoOff(s: AdjustState, off: boolean): AdjustState {
  const c = copy(s);
  if (off) c.autoOff = true;
  else delete c.autoOff;
  return c;
}

/** 카카오 지도에서 한 동의 표시 이동을 정한다. null이면 원위치. id 없이 null이면 모두 원위치. */
export function setKakaoOffset(s: AdjustState, id: string | null, off: LonLat | null): AdjustState {
  const c = copy(s);
  const next = { ...(c.kakaoOffsets ?? {}) };
  if (id === null) for (const k of Object.keys(next)) delete next[k];
  else if (off === null || (off[0] === 0 && off[1] === 0)) delete next[id];
  else next[id] = [off[0], off[1]];
  if (Object.keys(next).length > 0) c.kakaoOffsets = next;
  else delete c.kakaoOffsets;
  return c;
}
