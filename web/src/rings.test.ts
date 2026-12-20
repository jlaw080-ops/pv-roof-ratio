import { describe, it, expect } from 'vitest';
import { centroid, pointsAttr } from './rings';

describe('rings', () => {
  it('꼭짓점 평균을 구하고 빈 목록은 원점이다', () => {
    expect(centroid([[0, 0], [10, 0], [10, 4], [0, 4]])).toEqual([5, 2]);
    expect(centroid([])).toEqual([0, 0]);
  });
  it('points 속성을 만들고 이동량을 더한다', () => {
    expect(pointsAttr([[1, 2], [3, 4]])).toBe('1,2 3,4');
    expect(pointsAttr([[1, 2], [3, 4]], 10, -1)).toBe('11,1 13,3');
  });
});
