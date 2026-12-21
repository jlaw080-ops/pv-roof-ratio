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
