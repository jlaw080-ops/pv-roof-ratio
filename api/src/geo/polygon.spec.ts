import type { LonLat, Pt } from './tile-math.js';
import { pointInRing, rasterizePolygon, ringAreaM2, ringCentroid, translateRing } from './polygon.js';

function sum(a: Uint8Array): number {
  let s = 0;
  for (const v of a) s += v;
  return s;
}

describe('polygon', () => {
  const sq: Pt[] = [
    [2, 2],
    [12, 2],
    [12, 12],
    [2, 12],
  ];

  it('fills a square fully inside the image', () => {
    expect(sum(rasterizePolygon(sq, 20, 20))).toBe(100);
  });

  it('clips the part outside the image without error', () => {
    expect(sum(rasterizePolygon(translateRing(sq, 13, 0), 20, 20))).toBe(50);
  });

  it('returns zero when the polygon is entirely outside the image', () => {
    expect(sum(rasterizePolygon(translateRing(sq, 100, 0), 20, 20))).toBe(0);
  });

  it('writes row-major output with index y*width+x', () => {
    const mask = rasterizePolygon(sq, 20, 20);
    expect(mask.length).toBe(400);
    expect(mask[5 * 20 + 5]).toBe(1);
    expect(mask[1 * 20 + 1]).toBe(0);
    expect(mask[13 * 20 + 5]).toBe(0);
  });

  it('respects holes via the even-odd rule for a concave ring', () => {
    // U-shape: the notch between x 4..8, y 0..6 is outside.
    const u: Pt[] = [
      [0, 0],
      [4, 0],
      [4, 6],
      [8, 6],
      [8, 0],
      [12, 0],
      [12, 12],
      [0, 12],
    ];
    expect(sum(rasterizePolygon(u, 12, 12))).toBe(12 * 12 - 4 * 6);
  });

  it('translates a ring by an offset', () => {
    expect(translateRing([[1, 2]], 3, -1)).toEqual([[4, 1]]);
  });

  it('computes ring area in square meters', () => {
    const a = ringAreaM2([
      [127, 37.5],
      [127.001, 37.5],
      [127.001, 37.501],
      [127, 37.501],
    ]);
    expect(a).toBeGreaterThan(9500);
    expect(a).toBeLessThan(10100);
  });

  it('accepts a ring whose first point is not repeated at the end', () => {
    const open: LonLat[] = [
      [127, 37.5],
      [127.001, 37.5],
      [127.001, 37.501],
      [127, 37.501],
    ];
    const closed: LonLat[] = [...open, open[0]];
    expect(ringAreaM2(open)).toBeCloseTo(ringAreaM2(closed), 6);
  });
});

describe('pointInRing / ringCentroid', () => {
  const sq: Pt[] = [[0, 0], [4, 0], [4, 2], [0, 2]];
  it('안팎을 가린다', () => {
    expect(pointInRing([1, 1], sq)).toBe(true);
    expect(pointInRing([5, 1], sq)).toBe(false);
  });
  it('넓이 중심', () => {
    expect(ringCentroid(sq)).toEqual([2, 1]);
  });
});
