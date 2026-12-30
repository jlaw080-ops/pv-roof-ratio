import { describe, expect, it } from 'vitest';
import type { ShadingBuilding } from './api';
import { isRoughSource, lossColor, shadedAt, viewBoxOf, withHeight, zoneOf } from './shading';

const b = (id: string, over: Partial<ShadingBuilding> = {}): ShadingBuilding => ({
  id, name: id, role: 'receiver', ring: [[0, 0], [10, 0], [10, 20], [0, 20]], heightM: 60, heightSource: 'registry', floors: 20, ...over,
});

describe('shading helpers', () => {
  it('음영률이 클수록 어두운 색', () => {
    const lum = (c: string) => c.match(/\d+/g)!.map(Number).reduce((s, v) => s + v, 0);
    expect(lossColor(0)).toBe('rgb(255, 243, 176)');
    expect(lum(lossColor(0.05))).toBeGreaterThan(lum(lossColor(0.2)));
    expect(lum(lossColor(0.2))).toBeGreaterThan(lum(lossColor(0.8)));
    expect(lossColor(5)).toBe(lossColor(1));
  });
  it('음영 구간은 경계값까지 좋은 쪽에 넣는다', () => {
    expect([0, 0.1, 0.101, 0.3, 0.301].map((v) => zoneOf(v, 0.1, 0.3))).toEqual(['good', 'good', 'fair', 'fair', 'poor']);
  });
  it('시각 비트를 읽는다', () => {
    expect(shadedAt(0b100, 2)).toBe(true);
    expect(shadedAt(0b100, 1)).toBe(false);
  });
  it('환산·추정 높이를 구분한다', () => {
    expect(isRoughSource('registry')).toBe(false);
    expect(isRoughSource('manual')).toBe(false);
    expect(isRoughSource('estimated')).toBe(true);
    expect(isRoughSource('vworld-floors')).toBe(true);
  });
  it('고친 높이를 모으고, 한 건을 더하거나 지운다', () => {
    const list = [b('a', { heightSource: 'manual', heightM: 90 }), b('c'), b('d', { heightSource: 'manual', heightM: 45 })];
    expect(withHeight(list, 'c', 70)).toEqual({ a: 90, d: 45, c: 70 });
    expect(withHeight(list, 'a', null)).toEqual({ d: 45 });
    expect(withHeight(list, 'a', 100)).toEqual({ d: 45, a: 100 });
  });
  it('그림 범위는 단지 동만으로 정한다', () => {
    const box = viewBoxOf([b('a'), b('n', { role: 'neighbor', ring: [[500, 500], [510, 500], [510, 510]] })], 30);
    expect(box).toEqual({ minX: -30, minY: -30, w: 70, h: 80 });
    expect(viewBoxOf([], 30)).toBeNull();
  });
});
