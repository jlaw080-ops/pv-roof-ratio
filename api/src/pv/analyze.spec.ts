import { analyzeBuildings } from './analyze.js';
import { translateRing } from '../geo/polygon.js';
import type { Pt } from '../geo/tile-math.js';
import type { PvParams, RgbImage } from './classify.js';

const M: PvParams = { blueMinusRed: 8, greenMinusRed: 8, brightnessMin: 210, brightnessMax: 420, minBlobM2: 4, shadowBrightnessMax: 190 };

function solid(w: number, h: number, [r, g, b]: [number, number, number]): RgbImage {
  const data = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) data.set([r, g, b], 3 * i);
  return { width: w, height: h, data };
}
function scene(): RgbImage {
  const img = solid(20, 20, [116, 114, 88]);
  for (let y = 5; y <= 9; y++) for (let x = 5; x <= 9; x++) img.data.set(y % 2 ? [60, 85, 80] : [95, 120, 115], 3 * (y * 20 + x)); // 모듈 줄무늬(무늬 없는 면은 지워지므로)
  return img;
}
function sum(a: Uint8Array): number {
  let s = 0;
  for (const v of a) s += v;
  return s;
}

describe('analyzeBuildings', () => {
  const sq: Pt[] = [[2, 2], [12, 2], [12, 12], [2, 12]];

  it('computes areas and ratios for one building', () => {
    const r = analyzeBuildings(scene(), [{ id: 'a', ringPx: sq, denominatorM2: 100 }], 1, M);
    expect(r.metrics[0]).toMatchObject({ roofAreaM2: 100, moduleAreaM2: 25, arrayAreaM2: 49, ratioModule: 0.25, ratioArray: 0.49, shadowShare: 0, lowConfidence: false });
    expect(r.totals).toMatchObject({ denominatorM2: 100, ratioModule: 0.25, ratioArray: 0.49 });
    expect(sum(r.moduleMask)).toBe(25);
  });

  it('excludes a building outside the image from the totals', () => {
    const out = analyzeBuildings(scene(), [
      { id: 'a', ringPx: sq, denominatorM2: 100 },
      { id: 'b', ringPx: translateRing(sq, 100, 0), denominatorM2: 100 },
    ], 1, M);
    expect(out.metrics[1]).toMatchObject({ ratioModule: null, ratioArray: null, shadowShare: null, lowConfidence: false });
    expect(out.totals).toMatchObject({ denominatorM2: 100, ratioArray: 0.49 });
  });

  it('gives null ratios when the denominator is 0', () => {
    const zero = analyzeBuildings(scene(), [{ id: 'a', ringPx: sq, denominatorM2: 0 }], 1, M);
    expect(zero.metrics[0].ratioModule).toBeNull();
    expect(zero.totals.ratioModule).toBeNull();
  });

  it('flags low confidence on an all-shadow image', () => {
    const dark = analyzeBuildings(solid(20, 20, [28, 50, 48]), [{ id: 'a', ringPx: sq, denominatorM2: 100 }], 1, M);
    expect(dark.metrics[0]).toMatchObject({ moduleAreaM2: 0, shadowShare: 1, lowConfidence: true });
  });

  it('drops blobs smaller than minBlobM2', () => {
    const tiny = analyzeBuildings(scene(), [{ id: 'a', ringPx: sq, denominatorM2: 1 }], 0.1, M);
    expect(tiny.metrics[0].moduleAreaM2).toBe(0);
  });
});
