import type { GeoImage, LonLat } from './types';

const TILE = 256;

export interface LonLatBounds { minLon: number; minLat: number; maxLon: number; maxLat: number }

/** 분석 영상 가운데의 경위도(웹 메르카토르 역변환). */
export function imageCenterLonLat(geo: GeoImage): LonLat {
  const size = TILE * 2 ** geo.zoom;
  const x = geo.originX + geo.width / 2;
  const y = geo.originY + geo.height / 2;
  const lon = (x / size) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / size;
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(n));
  return [lon, lat];
}

/** 여러 윤곽을 모두 담는 경위도 범위. 점이 하나도 없으면 null. */
export function ringBounds(rings: LonLat[][]): LonLatBounds | null {
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  for (const ring of rings) {
    for (const [lon, lat] of ring) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
  return minLon === Infinity ? null : { minLon, minLat, maxLon, maxLat };
}

/** 동별 태양광 테두리를 한 목록으로 펼친다(꼭짓점 3개 미만은 뺀다). */
export function flattenOutlines(outlines: Record<string, LonLat[][]> | undefined): LonLat[][] {
  if (!outlines) return [];
  return Object.values(outlines).flat().filter((r) => r.length >= 3);
}

/** 고리를 경도·위도 차만큼 옮긴다. */
export function shiftRing(ring: LonLat[], off: LonLat | undefined): LonLat[] {
  if (!off) return ring;
  return ring.map(([x, y]) => [x + off[0], y + off[1]] as LonLat);
}

/** 점이 고리 안에 있는가(짝홀 규칙). */
export function pointInRing(pt: LonLat, ring: LonLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 꼭짓점 평균. */
export function ringMean(ring: LonLat[]): LonLat {
  const n = ring.length || 1;
  return [ring.reduce((a, p) => a + p[0], 0) / n, ring.reduce((a, p) => a + p[1], 0) / n];
}

/** 동·북쪽으로 미터만큼 옮기는 경도·위도 차. */
export function metersToLonLat(eastM: number, northM: number, lat: number): LonLat {
  return [eastM / (111320 * Math.cos((lat * Math.PI) / 180)), northM / 110540];
}

/** 고리를 가운데에서 바깥쪽으로 marginM(m)만큼 넓힌다(꼭짓점을 가운데에서 멀리). */
export function growRing(ring: LonLat[], marginM: number): LonLat[] {
  const [cx, cy] = ringMean(ring);
  const kx = 111320 * Math.cos((cy * Math.PI) / 180);
  const ky = 110540;
  return ring.map(([x, y]) => {
    const dx = (x - cx) * kx, dy = (y - cy) * ky;
    const d = Math.hypot(dx, dy) || 1;
    const f = (d + marginM) / d;
    return [cx + (dx * f) / kx, cy + (dy * f) / ky] as LonLat;
  });
}
