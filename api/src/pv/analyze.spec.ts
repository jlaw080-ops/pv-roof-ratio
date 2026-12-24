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
  for (let y = 5; y <= 9; y++) for (let x = 5; x <= 9; x++) if (x !== 7) img.data.set(y % 2 ? [60, 85, 80] : [95, 120, 115], 3 * (y * 20 + x)); // 모듈 줄무늬(무늬 없는 면은 지워지므로)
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
    expect(r.metrics[0]).toMatchObject({ roofAreaM2: 100, moduleAreaM2: 20, arrayAreaM2: 25, ratioModule: 0.2, ratioArray: 0.25, shadowShare: 0, lowConfidence: false });
    expect(r.totals).toMatchObject({ denominatorM2: 100, ratioModule: 0.2, ratioArray: 0.25 });
    expect(sum(r.moduleMask)).toBe(20);
  });

  it('excludes a building outside the image from the totals', () => {
    const out = analyzeBuildings(scene(), [
      { id: 'a', ringPx: sq, denominatorM2: 100 },
      { id: 'b', ringPx: translateRing(sq, 100, 0), denominatorM2: 100 },
    ], 1, M);
    expect(out.metrics[1]).toMatchObject({ ratioModule: null, ratioArray: null, shadowShare: null, lowConfidence: false });
    expect(out.totals).toMatchObject({ denominatorM2: 100, ratioArray: 0.25 });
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

  it('어레이에 붙은 가는 띠(옆 그림자 가장자리 등)는 지우고, 어레이 바깥으로 넓히지 않는다', () => {
    // 0.2 m/px: 60×60 영상, 30×30 어레이(6m) + 오른쪽에 붙은 폭 4px(0.8m)·길이 20px 띠
    const img = solid(60, 60, [116, 114, 88]);
    const stripe = (x: number, y: number) => img.data.set(y % 2 ? [60, 85, 80] : [95, 120, 115], 3 * (y * 60 + x));
    for (let y = 10; y < 40; y++) for (let x = 10; x < 40; x++) stripe(x, y);
    for (let y = 20; y < 24; y++) for (let x = 40; x < 60; x++) stripe(x, y);
    const ring: Pt[] = [[0, 0], [60, 0], [60, 60], [0, 60]];
    const r = analyzeBuildings(img, [{ id: 'a', ringPx: ring, denominatorM2: 100 }], 0.2, M);
    expect(r.moduleMask[22 * 60 + 50]).toBe(0); // 띠는 지워짐
    expect(r.moduleMask[25 * 60 + 25]).toBe(1); // 어레이는 남음
    expect(r.arrayMask[25 * 60 + 8]).toBe(0); // 어레이 바깥 2px은 덮지 않음
    expect(r.metrics[0].arrayAreaM2).toBeCloseTo(30 * 30 * 0.04, 5);
  });

  it('옥상 윤곽 밖은 세지 않고, 윤곽 밖에 이어진 같은 색 면이 안쪽 어레이 모양을 바꾸지도 않는다', () => {
    const roof: Pt[] = [[11, 2], [18, 2], [18, 12], [11, 12]]; // 어레이(5~9) 바로 오른쪽에 어긋난 윤곽
    const off = analyzeBuildings(scene(), [{ id: 'a', ringPx: roof, denominatorM2: 70 }], 1, M);
    expect(off.metrics[0]!.arrayAreaM2).toBe(0);
    expect(off.metrics[0]!.roofAreaM2).toBe(70);

    // 0.2 m/px: 윤곽 안 30×30 어레이와, 윤곽 아래로 비스듬히 이어진 같은 색 옆벽
    const img = solid(80, 80, [116, 114, 88]);
    const stripe = (x: number, y: number) => img.data.set(y % 2 ? [60, 85, 80] : [95, 120, 115], 3 * (y * 80 + x));
    for (let y = 10; y < 40; y++) for (let x = 10; x < 40; x++) stripe(x, y);
    for (let y = 40; y < 70; y++) for (let x = 10 + (y - 40); x < 40 + (y - 40); x++) stripe(x, y);
    const ring: Pt[] = [[0, 0], [80, 0], [80, 40], [0, 40]];
    const r = analyzeBuildings(img, [{ id: 'a', ringPx: ring, denominatorM2: 100 }], 0.2, M);
    expect(r.metrics[0]!.arrayAreaM2).toBeCloseTo(30 * 30 * 0.04, 5);
  });

  it('찾을 범위는 옥상 윤곽 밖이어도 그 안에서 센다', () => {
    const roof: Pt[] = [[13, 2], [18, 2], [18, 12], [13, 12]];
    const r = analyzeBuildings(scene(), [
      { id: 'a', ringPx: roof, denominatorM2: 50 },
      { id: 'detect:0', ringPx: sq, denominatorM2: 0, detect: true },
    ], 1, M);
    expect(r.totals.detectAreaM2).toBe(25);
  });

  it('drops blobs smaller than minBlobM2', () => {
    const tiny = analyzeBuildings(scene(), [{ id: 'a', ringPx: sq, denominatorM2: 1 }], 0.1, M);
    expect(tiny.metrics[0].moduleAreaM2).toBe(0);
  });
});
