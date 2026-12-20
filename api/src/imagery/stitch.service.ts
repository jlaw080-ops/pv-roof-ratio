import sharp from 'sharp';
import {
  metersPerPixel,
  tileRange,
  type Bbox,
  type GeoImage,
} from '../geo/tile-math.js';
import type { RgbImage } from '../pv/classify.js';
import type { Building } from '../types.js';
import { TileFetchError } from '../vworld/vworld.client.js';

export const MAX_SIDE_PX = 4096;
export const ANALYSIS_ZOOM = 19;
const TILE = 256;
const CONCURRENCY = 6;
const M_PER_DEG_LAT = 111320;

export class ImageTooLargeError extends Error {}

export interface TileSource {
  getTile(z: number, x: number, y: number): Promise<Buffer>;
}

export function bboxOfBuildings(bs: Building[], marginM: number): Bbox {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const b of bs) {
    for (const [lon, lat] of b.ring) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
  if (!Number.isFinite(minLon)) throw new Error('No building coordinates');
  const centerLat = (minLat + maxLat) / 2;
  const dLat = marginM / M_PER_DEG_LAT;
  const dLon =
    marginM / (M_PER_DEG_LAT * Math.cos((centerLat * Math.PI) / 180));
  return {
    minLon: minLon - dLon,
    minLat: minLat - dLat,
    maxLon: maxLon + dLon,
    maxLat: maxLat + dLat,
  };
}

export class StitchService {
  constructor(private readonly tiles: TileSource) {}

  async stitch(
    b: Bbox,
    zoom: number,
  ): Promise<{ image: RgbImage; geo: GeoImage; jpeg: Buffer }> {
    const r = tileRange(b, zoom);
    const cols = r.xMax - r.xMin + 1;
    const rows = r.yMax - r.yMin + 1;
    const width = cols * TILE;
    const height = rows * TILE;
    if (width > MAX_SIDE_PX || height > MAX_SIDE_PX) {
      throw new ImageTooLargeError(
        `Image ${width}x${height} exceeds ${MAX_SIDE_PX}px`,
      );
    }

    const coords: { x: number; y: number }[] = [];
    for (let y = r.yMin; y <= r.yMax; y++)
      for (let x = r.xMin; x <= r.xMax; x++) coords.push({ x, y });

    const data = new Uint8Array(width * height * 3);
    for (let i = 0; i < coords.length; i += CONCURRENCY) {
      const batch = coords.slice(i, i + CONCURRENCY);
      const decoded = await Promise.all(
        batch.map(async ({ x, y }) => {
          const buf = await this.tiles.getTile(zoom, x, y);
          let raw: {
            data: Buffer;
            info: { width: number; height: number; channels: number };
          };
          try {
            raw = await sharp(buf)
              .removeAlpha()
              .toColourspace('srgb')
              .raw()
              .toBuffer({ resolveWithObject: true });
          } catch {
            throw new TileFetchError(
              `Tile ${zoom}/${x}/${y} could not be decoded`,
            );
          }
          if (
            raw.info.width !== TILE ||
            raw.info.height !== TILE ||
            raw.info.channels !== 3
          ) {
            throw new TileFetchError(
              `Tile ${zoom}/${x}/${y} has unexpected size or format`,
            );
          }
          return { x, y, pixels: raw.data };
        }),
      );
      for (const t of decoded) {
        const ox = (t.x - r.xMin) * TILE;
        const oy = (t.y - r.yMin) * TILE;
        for (let row = 0; row < TILE; row++) {
          const src = row * TILE * 3;
          data.set(
            t.pixels.subarray(src, src + TILE * 3),
            ((oy + row) * width + ox) * 3,
          );
        }
      }
    }

    const centerLat = (b.minLat + b.maxLat) / 2;
    const geo: GeoImage = {
      zoom,
      originX: r.xMin * TILE,
      originY: r.yMin * TILE,
      width,
      height,
      mPerPx: metersPerPixel(centerLat, zoom),
    };
    const image: RgbImage = { width, height, data };
    const jpeg = await sharp(
      Buffer.from(data.buffer, data.byteOffset, data.byteLength),
      {
        raw: { width, height, channels: 3 },
      },
    )
      .jpeg({ quality: 90 })
      .toBuffer();
    return { image, geo, jpeg };
  }
}
