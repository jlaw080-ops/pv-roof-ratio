import { classifyModules, shadowMask, paramsFromSensitivity, DEFAULT_PARAMS } from './classify.js';
import type { RgbImage, PvParams } from './classify.js';

describe('classify', () => {
  const M: PvParams = { blueMinusRed: 8, greenMinusRed: 8, brightnessMin: 210, brightnessMax: 420, minBlobM2: 4, shadowBrightnessMax: 190 };
  const px = (r: number, g: number, b: number): RgbImage => ({ width: 1, height: 1, data: Uint8Array.of(r, g, b) });

  it('classifies module, roof finish and shadow pixels', () => {
    expect(classifyModules(px(75, 100, 95), M)[0]).toBe(1);    // 수작업 표본: 모듈
    expect(classifyModules(px(116, 114, 88), M)[0]).toBe(0);   // 옥상 마감
    expect(classifyModules(px(28, 50, 48), M)[0]).toBe(0);     // 그림자: 푸르지만 어두움
    expect(shadowMask(px(28, 50, 48), M)[0]).toBe(1);
    expect(shadowMask(px(116, 114, 88), M)[0]).toBe(0);
  });

  it('maps sensitivity to thresholds', () => {
    expect(paramsFromSensitivity(0)).toEqual(DEFAULT_PARAMS);
    const p2 = paramsFromSensitivity(2);
    expect(p2.blueMinusRed).toBe(DEFAULT_PARAMS.blueMinusRed - 2);
    expect(p2.brightnessMin).toBe(DEFAULT_PARAMS.brightnessMin - 16);
    expect(p2.brightnessMax).toBe(DEFAULT_PARAMS.brightnessMax + 16);
    expect(paramsFromSensitivity(99)).toEqual(paramsFromSensitivity(5));
    expect(paramsFromSensitivity(1.6)).toEqual(paramsFromSensitivity(2));
  });
});
