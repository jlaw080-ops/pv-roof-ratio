import { area } from '@turf/area';
import { polygon as turfPolygon } from '@turf/helpers';
import type { LonLat, Pt } from './tile-math.js';

export function rasterizePolygon(ringPx: Pt[], width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  const n = ringPx.length;
  if (n < 3 || width <= 0 || height <= 0) return out;

  // Clipped bounding box of the polygon, in pixel indices.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of ringPx) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const y0 = Math.max(0, Math.floor(minY - 0.5));
  const y1 = Math.min(height - 1, Math.ceil(maxY - 0.5));
  if (y1 < y0) return out;

  // Scanline: for each pixel row, sample at center y+0.5, find edge crossings,
  // sort them, and fill between pairs (even-odd rule).
  const xs: number[] = [];
  for (let py = y0; py <= y1; py++) {
    const cy = py + 0.5;
    xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [xi, yi] = ringPx[i];
      const [xj, yj] = ringPx[j];
      if (yi > cy !== yj > cy) {
        xs.push(xi + ((cy - yi) * (xj - xi)) / (yj - yi));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      // Pixel centers cx = x + 0.5 with xs[k] <= cx < xs[k+1].
      let start = Math.ceil(xs[k] - 0.5);
      let end = Math.ceil(xs[k + 1] - 0.5); // exclusive
      if (start < 0) start = 0;
      if (end > width) end = width;
      const row = py * width;
      for (let px = start; px < end; px++) out[row + px] = 1;
    }
  }
  return out;
}

export function translateRing(ringPx: Pt[], dx: number, dy: number): Pt[] {
  return ringPx.map(([x, y]) => [x + dx, y + dy]);
}

export function ringAreaM2(ring: LonLat[]): number {
  const first = ring[0];
  const last = ring[ring.length - 1];
  const closed: LonLat[] =
    first && last && (first[0] !== last[0] || first[1] !== last[1]) ? [...ring, first] : ring;
  return area(turfPolygon([closed]));
}

/** 점이 다각형 안에 있는가(짝홀 규칙). */
export function pointInRing([px, py]: Pt, ring: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > py !== yj > py && px < xi + ((py - yi) * (xj - xi)) / (yj - yi)) inside = !inside;
  }
  return inside;
}

/** 다각형의 넓이 중심(넓이가 0이면 꼭짓점 평균). */
export function ringCentroid(ring: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x0, y0] = ring[j];
    const [x1, y1] = ring[i];
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  if (a === 0) {
    const n = Math.max(1, ring.length);
    return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * a), cy / (3 * a)];
}
