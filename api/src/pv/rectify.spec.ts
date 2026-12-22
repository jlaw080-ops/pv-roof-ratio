import { describe, expect, it } from 'vitest';
import { rectifyComponents } from './rectify.js';

const W = 40, H = 40;
const count = (m: Uint8Array) => m.reduce((n, v) => n + v, 0);

describe('rectifyComponents', () => {
  it('가장자리가 들쭉날쭉한 덩어리를 감싸는 직사각형으로 채운다', () => {
    const m = new Uint8Array(W * H);
    for (let y = 5; y < 15; y++) for (let x = 5; x < 25; x++) m[y * W + x] = 1;
    // 가장자리 몇 곳을 파낸다.
    for (const [x, y] of [[5, 5], [6, 5], [24, 14], [12, 14], [13, 14], [5, 10]]) m[y * W + x] = 0;
    const r = rectifyComponents(m, W, H);
    expect(count(r)).toBe(200);
    expect(r[0]).toBe(0);
  });

  it('ㄱ자처럼 직사각형과 먼 덩어리는 그대로 둔다', () => {
    const m = new Uint8Array(W * H);
    for (let y = 0; y < 30; y++) for (let x = 0; x < 4; x++) m[y * W + x] = 1;
    for (let y = 26; y < 30; y++) for (let x = 0; x < 30; x++) m[y * W + x] = 1;
    const r = rectifyComponents(m, W, H);
    expect(count(r)).toBe(count(m));
  });

  it('기울어진 들쭉날쭉한 띠도 기울어진 직사각형으로 고르되 바깥으로 크게 넘치지 않는다', () => {
    const m = new Uint8Array(W * H);
    const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = (x - 20) * c + (y - 20) * s, v = -(x - 20) * s + (y - 20) * c;
      if (Math.abs(u) < 12 && Math.abs(v) < 4 && (x + y) % 7 !== 0) m[y * W + x] = 1;
    }
    const r = rectifyComponents(m, W, H);
    expect(count(r)).toBeGreaterThan(count(m));
    expect(count(r)).toBeLessThan(24 * 8 * 1.2);
  });
});
