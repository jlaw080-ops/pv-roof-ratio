import { describe, expect, it } from 'vitest';
import type { TitleRow } from '../registry/registry.client.js';
import { FLOOR_M, dongKey, fallbackHeight, isAuxiliary, median, resolveHeight, titlesByDong } from './heights.js';

const title = (dongNm: string, heightM: number, floors: number, archAreaM2 = 500): TitleRow => ({
  dongNm, bldNm: '', archAreaM2, floor: { totalM2: 0, parkingM2: 0, farM2: 0 }, purpose: '', useAprDay: '', kind: '주건축물', heightM, floors,
});

describe('dongKey', () => {
  it('동 번호를 여러 표기에서 같게 읽는다', () => {
    expect(dongKey('래미안 101동')).toBe('101');
    expect(dongKey('제101동')).toBe('101');
    expect(dongKey('101')).toBe('101');
    expect(dongKey('A동')).toBe('A');
    expect(dongKey('건물')).toBeNull();
    expect(dongKey('건물 204')).toBeNull(); // 앱이 붙인 순번
  });
});

describe('titlesByDong', () => {
  it('높이나 층수가 있는 행만, 같은 번호는 큰 쪽으로 고른다', () => {
    const m = titlesByDong([title('101동', 0, 0), title('102동', 80, 27, 300), title('제102동', 90, 30, 600), title('관리동', 5, 1)]);
    expect([...m.keys()]).toEqual(['102']);
    expect(m.get('102')!.heightM).toBe(90);
  });
});

describe('resolveHeight', () => {
  it('사람 값, 대장 높이, 대장 층수, 브이월드 순으로 쓴다', () => {
    expect(resolveHeight(77, title('1동', 80, 27), { heightM: 60 })).toMatchObject({ heightM: 77, source: 'manual' });
    expect(resolveHeight(undefined, title('1동', 80, 27), { heightM: 60 })).toMatchObject({ heightM: 80, source: 'registry', floors: 27 });
    expect(resolveHeight(undefined, title('1동', 0, 27), { heightM: 60 })).toMatchObject({ heightM: 27 * FLOOR_M, source: 'registry-floors' });
    expect(resolveHeight(undefined, undefined, { heightM: 60, floors: 20 })).toMatchObject({ heightM: 60, source: 'vworld' });
    expect(resolveHeight(undefined, undefined, { heightM: null, floors: 20 })).toMatchObject({ heightM: 60, source: 'vworld-floors' });
    expect(resolveHeight(undefined, undefined, {})).toMatchObject({ heightM: null, source: 'unknown' });
  });
});

describe('fallbackHeight', () => {
  it('아는 동이 충분할 때만 가운데값을 쓴다', () => {
    expect(fallbackHeight([60, 70, 80], 9, [])).toBe(70);
    expect(fallbackHeight([15, 105], 24, [])).toBeNull();
    expect(fallbackHeight([60, 70, 80], 24, [])).toBeNull();
  });
  it('동 이름이 없으면 대장 동별 높이의 가운데값을 쓴다(부속건물 제외)', () => {
    const t = [title('101동', 72, 25), title('104동', 61, 21), title('105동', 0, 13), title('경비실', 4, 1), title('상가1동', 20, 5)];
    expect(fallbackHeight([], 10, t)).toBe(61);
    expect(isAuxiliary('상가')).toBe(true);
    expect(isAuxiliary('101동')).toBe(false);
  });
});

describe('median', () => {
  it('가운데값', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
