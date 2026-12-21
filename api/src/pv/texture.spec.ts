import { describe, expect, it } from 'vitest';
import type { RgbImage } from './classify.js';
import { localStd, removeFlatRegions } from './texture.js';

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
