import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { RgbImage } from '../pv/classify.js';
import { TileFetchError } from '../vworld/vworld.client.js';
import {
  bboxOfBuildings,
  encodeWithinLimit,
  ImageTooLargeError,
  StitchService,
  type TileSource,
} from './stitch.service.js';
import type { Building } from '../types.js';

function colorTiles(): TileSource & { calls: number } {
  const state = {
    calls: 0,
    async getTile(_z: number, x: number, _y: number): Promise<Buffer> {
      state.calls++;
      const background =
        x % 2 === 0 ? { r: 200, g: 0, b: 0 } : { r: 0, g: 0, b: 200 };
      return sharp({
        create: { width: 256, height: 256, channels: 3, background },
      })
        .png()
        .toBuffer();
    },
  };
  return state;
}

function rgbAt(image: RgbImage, x: number, y: number): number[] {
  const i = (y * image.width + x) * 3;
  return [image.data[i], image.data[i + 1], image.data[i + 2]];
}

const box = { minLon: -1, minLat: -1, maxLon: 1, maxLat: 1 };

describe('StitchService', () => {
  it('이어 붙인 영상과 좌표 정보를 만든다', async () => {
    const src = colorTiles();
    const { image, geo, jpeg } = await new StitchService(src).stitch(box, 1);
    expect([image.width, image.height]).toEqual([512, 512]);
    expect(geo).toMatchObject({
      zoom: 1,
      originX: 0,
      originY: 0,
      width: 512,
      height: 512,
    });
    expect(rgbAt(image, 10, 10)).toEqual([200, 0, 0]);
    expect(rgbAt(image, 300, 10)).toEqual([0, 0, 200]);
    expect(jpeg.length).toBeGreaterThan(0);
    expect(src.calls).toBe(4);
  });

  it('너무 크면 타일을 받기 전에 ImageTooLargeError', async () => {
    const big = colorTiles();
    await expect(
      new StitchService(big).stitch(
        { minLon: 126, minLat: 37, maxLon: 128, maxLat: 38 },
        19,
      ),
    ).rejects.toBeInstanceOf(ImageTooLargeError);
    expect(big.calls).toBe(0);
  });

  it('타일 하나라도 실패하면 TileFetchError', async () => {
    const broken: TileSource = {
      getTile: async () => {
        throw new TileFetchError('x');
      },
    };
    await expect(
      new StitchService(broken).stitch(box, 1),
    ).rejects.toBeInstanceOf(TileFetchError);
  });
});

describe('StitchService tile validation', () => {
  const one = { minLon: 0.1, minLat: -0.1, maxLon: 0.2, maxLat: -0.05 };
  it('128x128 타일은 TileFetchError', async () => {
    const small: TileSource = {
      getTile: () =>
        sharp({
          create: { width: 128, height: 128, channels: 3, background: '#fff' },
        })
          .png()
          .toBuffer(),
    };
    await expect(
      new StitchService(small).stitch(one, 1),
    ).rejects.toBeInstanceOf(TileFetchError);
  });
  it('이미지가 아닌 데이터는 TileFetchError', async () => {
    const bad: TileSource = {
      getTile: async () => Buffer.from('not an image'),
    };
    await expect(new StitchService(bad).stitch(one, 1)).rejects.toBeInstanceOf(
      TileFetchError,
    );
  });
  it('흑백+투명 PNG도 RGB로 변환한다', async () => {
    const gray: TileSource = {
      getTile: () =>
        sharp({
          create: {
            width: 256,
            height: 256,
            channels: 4,
            background: { r: 100, g: 100, b: 100, alpha: 1 },
          },
        })
          .toColourspace('b-w')
          .png()
          .toBuffer(),
    };
    const { image } = await new StitchService(gray).stitch(one, 1);
    expect(image.width).toBe(256);
    expect(rgbAt(image, 5, 5)).toEqual([100, 100, 100]);
  });
});

describe('bboxOfBuildings', () => {
  const b = (ring: [number, number][]): Building => ({
    id: '1',
    name: '',
    pnu: null,
    ring,
    officialAreaM2: null,
    source: 'vworld',
    approvalDate: null,
  });
  it('여백만큼 넓힌다', () => {
    const r = bboxOfBuildings(
      [
        b([
          [127, 37],
          [127.001, 37],
          [127.001, 37.001],
        ]),
      ],
      100,
    );
    expect(r.minLat).toBeCloseTo(37 - 100 / 111320, 8);
    expect(r.maxLat).toBeCloseTo(37.001 + 100 / 111320, 8);
    expect(r.minLon).toBeLessThan(127);
    expect(r.maxLon).toBeGreaterThan(127.001);
  });
  it('빈 목록은 오류', () => {
    expect(() => bboxOfBuildings([], 10)).toThrow();
  });
});

describe('StitchService deadline', () => {
  it('타일이 매달리면 기한 안에 TileFetchError', async () => {
    let seen: AbortSignal | undefined;
    const hang: TileSource = {
      getTile: (_z, _x, _y, signal) => {
        seen = signal;
        return new Promise<Buffer>(() => {});
      },
    };
    const t0 = Date.now();
    await expect(
      new StitchService(hang, { deadlineMs: 50 }).stitch(box, 1),
    ).rejects.toBeInstanceOf(TileFetchError);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(seen?.aborted).toBe(true);
  });
});

describe('encodeWithinLimit', () => {
  it('q80이 한도 안이면 그대로', async () => {
    const qs: number[] = [];
    const out = await encodeWithinLimit(async (q) => {
      qs.push(q);
      return Buffer.alloc(10);
    }, 100);
    expect(out.length).toBe(10);
    expect(qs).toEqual([80]);
  });
  it('크면 q70, q60 순으로 낮춘다', async () => {
    const qs: number[] = [];
    const sizes: Record<number, number> = { 80: 300, 70: 150, 60: 90 };
    const out = await encodeWithinLimit(async (q) => {
      qs.push(q);
      return Buffer.alloc(sizes[q]!);
    }, 100);
    expect(qs).toEqual([80, 70, 60]);
    expect(out.length).toBe(90);
  });
  it('q60도 크면 ImageTooLargeError', async () => {
    await expect(
      encodeWithinLimit(async () => Buffer.alloc(200), 100),
    ).rejects.toBeInstanceOf(ImageTooLargeError);
  });
  it('StitchService도 한도를 넘으면 ImageTooLargeError', async () => {
    await expect(
      new StitchService(colorTiles(), { maxJpegBytes: 10 }).stitch(box, 1),
    ).rejects.toBeInstanceOf(ImageTooLargeError);
  });
});
