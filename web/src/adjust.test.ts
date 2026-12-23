import { describe, it, expect } from 'vitest';
import { addManualArray, dragAll, dragBuilding, initialState, offsetsEqual, partlyOffImageIds, removeManualArray, resetOffsets, setSensitivity, toggleExcluded } from './adjust';
import type { LonLat, Pt } from './types';

describe('adjust', () => {
  it('상태를 바꾸되 원본은 그대로 둔다', () => {
    const s0 = initialState();
    expect(s0).toEqual({ sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] });
    expect(setSensitivity(s0, 7).sensitivity).toBe(5);
    expect(setSensitivity(s0, -2.4).sensitivity).toBe(-2);
    expect(setSensitivity(s0, -9).sensitivity).toBe(-5);
    const s1 = dragBuilding(dragBuilding(s0, 'a', 3, -2), 'a', 1, 1);
    expect(s1.offsets).toEqual({ a: [4, -1] });
    expect(dragAll(s1, 10, 0).globalOffset).toEqual([10, 0]);
    expect(dragAll(s1, 10, 0).offsets).toEqual({ a: [4, -1] });
    expect(toggleExcluded(s0, 'a').excludedIds).toEqual(['a']);
    expect(toggleExcluded(toggleExcluded(s0, 'a'), 'a').excludedIds).toEqual([]);
    expect(s0).toEqual(initialState());
  });

  it('이동 결과가 원본 offsets 객체를 공유하지 않는다', () => {
    const s1 = dragBuilding(initialState(), 'a', 1, 1);
    const s2 = dragBuilding(s1, 'a', 1, 1);
    expect(s1.offsets).toEqual({ a: [1, 1] });
    expect(s2.offsets).toEqual({ a: [2, 2] });
  });
});

describe('partlyOffImageIds', () => {
  const inside: Pt[] = [[1, 1], [9, 1], [9, 9]];
  const outside: Pt[] = [[-2, 1], [9, 1], [9, 9]];
  const geo = { width: 10, height: 10 };
  it('포함된 동 중 윤곽 일부가 영상 밖이고 비율이 있는 동만 고른다', () => {
    const buildings = [
      { id: 'a', ringPx: inside },
      { id: 'b', ringPx: outside },
      { id: 'c', ringPx: outside },
      { id: 'd', ringPx: outside },
      { id: 'e', ringPx: [[0, 0], [10, 0], [10, 10]] as Pt[] },
    ];
    const results = [
      { id: 'a', included: true, ratioArray: 0.1 },
      { id: 'b', included: true, ratioArray: 0.2 },
      { id: 'c', included: true, ratioArray: null },
      { id: 'd', included: false, ratioArray: 0.2 },
      { id: 'e', included: true, ratioArray: 0.2 },
    ];
    expect(partlyOffImageIds(geo, buildings, results)).toEqual(['b']);
  });
});

describe('resetOffsets', () => {
  it('이동만 되돌리고 민감도와 제외 목록은 둔다', () => {
    const s = toggleExcluded(dragBuilding(dragAll(setSensitivity(initialState(), 2), 5, -3), 'a', 1, 1), 'b');
    const r = resetOffsets(s);
    expect(r).toEqual({ sensitivity: 2, globalOffset: [0, 0], offsets: {}, excludedIds: ['b'] });
    expect(s.offsets).toEqual({ a: [1, 1] });
    expect(s.globalOffset).toEqual([5, -3]);
    expect(r.excludedIds).not.toBe(s.excludedIds);
  });

  it('base를 주면 그 이동(자동 맞춤)으로 돌아가고 base는 바꾸지 않는다', () => {
    const base = { a: [3, 4] as [number, number] };
    const s = dragAll(dragBuilding(initialState(), 'b', 9, 9), 1, 1);
    const r = resetOffsets(s, base);
    expect(r.offsets).toEqual({ a: [3, 4] });
    expect(r.globalOffset).toEqual([0, 0]);
    r.offsets.a[0] = 99;
    expect(base.a).toEqual([3, 4]);
  });
});

describe('offsetsEqual', () => {
  it('전체 이동이 없고 동별 이동이 base와 같으면 true ([0,0]은 없는 것과 같다)', () => {
    const base = { a: [3, 4] as [number, number] };
    expect(offsetsEqual(resetOffsets(initialState(), base), base)).toBe(true);
    expect(offsetsEqual(dragBuilding(initialState(), 'z', 0, 0))).toBe(true);
    expect(offsetsEqual(initialState(), base)).toBe(false);
    expect(offsetsEqual(dragAll(resetOffsets(initialState(), base), 1, 0), base)).toBe(false);
  });
});

describe('직접 그린 어레이', () => {
  const tri: LonLat[] = [[127, 37], [127.001, 37], [127, 37.001]];
  it('더하고 지우며, 다른 조정에도 유지된다', () => {
    const a = addManualArray(initialState(), tri);
    expect(a.manualArrays).toEqual([{ ring: tri }]);
    const b = addManualArray(setSensitivity(a, 2), tri);
    expect(b.manualArrays).toHaveLength(2);
    expect(toggleExcluded(b, 'x').manualArrays).toHaveLength(2);
    const c = removeManualArray(removeManualArray(b, 0), 0);
    expect(c.manualArrays).toBeUndefined();
  });
  it('지우기 영역은 kind를 남긴다', () => {
    const a = addManualArray(addManualArray(initialState(), tri, 'erase'), tri);
    expect(a.manualArrays).toEqual([{ ring: tri, kind: 'erase' }, { ring: tri }]);
    expect(setSensitivity(a, 1).manualArrays?.[0]?.kind).toBe('erase');
  });
  it('꼭짓점이 3개 미만이면 더하지 않는다', () => {
    expect(addManualArray(initialState(), tri.slice(0, 2)).manualArrays).toBeUndefined();
  });
});

describe('setKakaoOffset', () => {
  const base = { sensitivity: 0, globalOffset: [0, 0] as [number, number], offsets: {}, excludedIds: [] };
  it('동별 이동을 넣고, 0이나 null이면 빼고, id 없이 null이면 모두 뺀다', async () => {
    const { setKakaoOffset } = await import('./adjust');
    const a = setKakaoOffset(base, 'b1', [0.00001, 0.00002]);
    expect(a.kakaoOffsets).toEqual({ b1: [0.00001, 0.00002] });
    const b = setKakaoOffset(a, 'b2', [0.00003, 0]);
    expect(Object.keys(b.kakaoOffsets ?? {})).toEqual(['b1', 'b2']);
    expect(setKakaoOffset(b, 'b1', null).kakaoOffsets).toEqual({ b2: [0.00003, 0] });
    expect(setKakaoOffset(b, null, null).kakaoOffsets).toBeUndefined();
    expect(a.kakaoOffsets).toEqual({ b1: [0.00001, 0.00002] }); // 원본은 그대로
  });
});
