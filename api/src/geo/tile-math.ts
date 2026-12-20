// Web Mercator (EPSG:3857) tile math. A tile is 256 px square.

export type LonLat = [number, number];
export type Pt = [number, number];
export interface Bbox {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}
export interface GeoImage {
  zoom: number;
  originX: number;
  originY: number;
  width: number;
  height: number;
  mPerPx: number;
}

const TILE = 256;
const EQUATOR_M_PER_PX_Z0 = 156543.03392;

function worldSize(zoom: number): number {
  return TILE * 2 ** zoom;
}

export function lonLatToGlobalPx(p: LonLat, zoom: number): Pt {
  const [lon, lat] = p;
  const size = worldSize(zoom);
  const phi = (lat * Math.PI) / 180;
  const x = ((lon + 180) / 360) * size;
  const y = ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * size;
  return [x, y];
}

export function globalPxToLonLat(p: Pt, zoom: number): LonLat {
  const [x, y] = p;
  const size = worldSize(zoom);
  const lon = (x / size) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / size;
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(n));
  return [lon, lat];
}

export function metersPerPixel(lat: number, zoom: number): number {
  return (EQUATOR_M_PER_PX_Z0 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
}

export function tileRange(
  b: Bbox,
  zoom: number,
): { xMin: number; xMax: number; yMin: number; yMax: number } {
  // North-west corner gives the minimum tile indices; south-east gives the maximum.
  const [xMin, yMin] = lonLatToGlobalPx([b.minLon, b.maxLat], zoom);
  const [xMax, yMax] = lonLatToGlobalPx([b.maxLon, b.minLat], zoom);
  return {
    xMin: Math.floor(xMin / TILE),
    xMax: Math.floor(xMax / TILE),
    yMin: Math.floor(yMin / TILE),
    yMax: Math.floor(yMax / TILE),
  };
}

export function lonLatToImagePx(p: LonLat, g: GeoImage): Pt {
  const [x, y] = lonLatToGlobalPx(p, g.zoom);
  return [x - g.originX, y - g.originY];
}
