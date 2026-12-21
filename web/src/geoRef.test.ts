import { describe, expect, it } from 'vitest';
import { flattenOutlines, imageCenterLonLat, ringBounds } from './geoRef';
import type { LonLat } from './types';

// api/src/geo/tile-math.ts의 정방향 공식을 그대로 옮겨 왔다.
function lonLatToGlobalPx(p: LonLat, zoom: number): [number, number] {
  const [lon, lat] = p;
  const size = 256 * 2 ** zoom;
  const phi = (lat * Math.PI) / 180;
  const x = ((lon + 180) / 360) * size;
  const y = ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * size;
  return [x, y];
}

describe('imageCenterLonLat', () => {
  it('round-trips a known lon/lat through the forward formula', () => {
    const known: LonLat = [127.0276, 37.4979];
    const zoom = 19;
    const width = 1024, height = 768;
    const [cx, cy] = lonLatToGlobalPx(known, zoom);
    const geo = { zoom, originX: cx - width / 2, originY: cy - height / 2, width, height, mPerPx: 0.24 };
    const [lon, lat] = imageCenterLonLat(geo);
    expect(Math.abs(lon - known[0])).toBeLessThan(1e-6);
    expect(Math.abs(lat - known[1])).toBeLessThan(1e-6);
  });

  it('works at another zoom with odd sizes', () => {
    const known: LonLat = [126.978, 37.5665];
    const zoom = 17;
    const [cx, cy] = lonLatToGlobalPx(known, zoom);
    const geo = { zoom, originX: cx - 301 / 2, originY: cy - 257 / 2, width: 301, height: 257, mPerPx: 1 };
    const [lon, lat] = imageCenterLonLat(geo);
    expect(lon).toBeCloseTo(known[0], 6);
    expect(lat).toBeCloseTo(known[1], 6);
  });
});

describe('ringBounds', () => {
  it('covers every point of every ring', () => {
    const b = ringBounds([
      [[127, 37], [127.1, 37.05], [127.05, 37.2]],
      [[126.9, 37.1], [127.0, 37.15]],
    ]);
    expect(b).toEqual({ minLon: 126.9, minLat: 37, maxLon: 127.1, maxLat: 37.2 });
  });

  it('returns null for no points', () => {
    expect(ringBounds([])).toBeNull();
    expect(ringBounds([[]])).toBeNull();
  });
});

describe('flattenOutlines', () => {
  it('동별 테두리를 펼치고 꼭짓점이 모자란 것은 뺀다', () => {
    const sq: LonLat[] = [[0, 0], [1, 0], [1, 1]];
    expect(flattenOutlines({ a: [sq, [[0, 0], [1, 1]]], b: [sq] })).toEqual([sq, sq]);
    expect(flattenOutlines(undefined)).toEqual([]);
  });
});
