import { describe, expect, it } from 'vitest';
import type { RgbImage } from './classify.js';
import { localStd, removeFlatRegions, removeGreenRoof, removeGridless } from './texture.js';

const W = 64;
const H = 32;

/** 왼쪽 절반: 무늬 없는 짙은 청회색 면, 오른쪽 절반: 줄무늬(태양광 모듈처럼). */
function scene(): RgbImage {
  const data = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = x < 32 ? [62, 88, 84] : y % 3 === 0 ? [140, 150, 150] : [75, 100, 95];
      data.set(c, 3 * (y * W + x));
    }
  }
  return { width: W, height: H, data };
}

describe('localStd', () => {
  it('고른 면은 0, 줄무늬는 크다', () => {
    const s = localStd(scene());
    expect(s[10 * W + 10]).toBeCloseTo(0, 5);
    expect(s[10 * W + 48]).toBeGreaterThan(8);
  });
});

describe('removeFlatRegions', () => {
  it('무늬 없는 칸의 모듈 픽셀은 지우고 무늬 있는 칸은 둔다', () => {
    const mask = new Uint8Array(W * H).fill(1);
    const out = removeFlatRegions(mask, scene());
    expect(out[10 * W + 10]).toBe(0);
    expect(out[10 * W + 48]).toBe(1);
    expect(mask[10 * W + 10]).toBe(1); // 입력은 바꾸지 않는다
  });

  it('모듈 픽셀이 없는 칸은 그대로 0', () => {
    const out = removeFlatRegions(new Uint8Array(W * H), scene());
    expect(out.every((v) => v === 0)).toBe(true);
  });
});

describe('removeGridless', () => {
  const mPerPx = 0.24;
  /** 왼쪽: 밝은 격자선이 있는 패널, 오른쪽: 색은 같지만 격자선 없이 서서히 밝아지는 그늘. */
  function panelAndShade(): { img: RgbImage; mask: Uint8Array } {
    const data = new Uint8Array(W * H * 3);
    const mask = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const line = x % 5 === 0 || y % 7 === 0;
        const g = Math.round((x - 34) * 3);
        const c = x < 30 ? (line ? [120, 135, 135] : [60, 85, 82]) : [40 + g, 62 + g, 60 + g];
        data.set(x >= 30 && x < 34 ? [116, 114, 88] : c, 3 * (y * W + x));
        if (y >= 4 && y < 28 && ((x >= 2 && x < 28) || (x >= 36 && x < 62))) mask[y * W + x] = 1;
      }
    }
    return { img: { width: W, height: H, data }, mask };
  }

  it('격자선이 있는 패널은 두고, 격자선이 없는 그늘은 지운다', () => {
    const { img, mask } = panelAndShade();
    const out = removeGridless(mask, img, mPerPx);
    expect(out[10 * W + 12]).toBe(1);
    expect(out[10 * W + 48]).toBe(0);
    expect(mask[10 * W + 48]).toBe(1); // 입력은 바꾸지 않는다
  });
});

describe('removeGreenRoof', () => {
  it('초록이 파랑보다 뚜렷이 강한 옥상은 지우고, 태양광 색은 둔다', () => {
    const data = new Uint8Array(W * H * 3);
    // 왼쪽: 태양광(양재대로 1300의 103동 평균색), 오른쪽: 어두운 녹색 방수 옥상(301동)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set(x < 32 ? [68, 93, 88] : [58, 90, 74], 3 * (y * W + x));
    const mask = new Uint8Array(W * H).fill(1);
    const out = removeGreenRoof(mask, { width: W, height: H, data }, 0.24);
    expect(out[10 * W + 12]).toBe(1);
    expect(out[10 * W + 48]).toBe(0);
    expect(mask[10 * W + 48]).toBe(1); // 입력은 바꾸지 않는다
  });
});
