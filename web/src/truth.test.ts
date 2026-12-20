import { describe, it, expect } from 'vitest';
import { isTruthMode, polygonAreaM2, polygonAreaPx } from './truth';

describe('isTruthMode', () => {
  it('search나 hash에 truth=1이 있을 때만 켠다', () => {
    expect(isTruthMode('?truth=1', '#/a/x')).toBe(true);
    expect(isTruthMode('', '#/a/x?truth=1')).toBe(true);
    expect(isTruthMode('', '#/a/x?foo=2&truth=1')).toBe(true);
    expect(isTruthMode('', '#/a/x?truth=1&foo=2')).toBe(true);
    expect(isTruthMode('', '#/a/x?truth=10')).toBe(false);
    expect(isTruthMode('?truth=0', '#/a/x')).toBe(false);
    expect(isTruthMode('', '')).toBe(false);
  });
});

describe('polygonArea', () => {
  it('신발끈 공식으로 픽셀 면적을 구하고 방향에 상관없이 양수다', () => {
    expect(polygonAreaPx([[0, 0], [10, 0], [10, 5], [0, 5]])).toBe(50);
    expect(polygonAreaPx([[0, 0], [0, 5], [10, 5], [10, 0]])).toBe(50);
    expect(polygonAreaPx([[0, 0], [1, 1]])).toBe(0);
  });
  it('픽셀 면적에 mPerPx²를 곱한다', () => {
    expect(polygonAreaM2([[0, 0], [10, 0], [10, 10], [0, 10]], 0.5)).toBeCloseTo(25);
  });
});
