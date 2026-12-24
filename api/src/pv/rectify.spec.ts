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

describe('fitArrayRects', () => {
  it('모듈이 촘촘한 직사각형만 남기고, 메운 테두리와 붙은 돌기는 뺀다', async () => {
    const { fitArrayRects } = await import('./rectify.js');
    const module = new Uint8Array(W * H);
    for (let y = 10; y < 20; y++) for (let x = 5; x < 30; x++) if ((x + y) % 4 !== 0) module[y * W + x] = 1; // 격자 무늬 어레이 25×10
    const array = new Uint8Array(W * H);
    for (let y = 8; y < 22; y++) for (let x = 3; x < 32; x++) array[y * W + x] = 1; // 테두리 2칸까지 메워진 덩어리
    for (let y = 22; y < 32; y++) for (let x = 10; x < 13; x++) { array[y * W + x] = 1; if (y % 2) module[y * W + x] = 1; } // 아래로 붙은 돌기
    const r = fitArrayRects(array, module, W, H);
    expect(count(r.array)).toBe(250);
    expect(r.array[25 * W + 11]).toBe(0); // 돌기 제거
    expect(r.array[9 * W + 4]).toBe(0); // 테두리 제거
    expect(r.module[25 * W + 11]).toBe(0);
  });
});

describe('fitArrayRects 붙은 조각', () => {
  it('큰 어레이 옆에 붙은 작은 직사각형은 버리고, 떨어진 작은 어레이는 남긴다', async () => {
    const { fitArrayRects } = await import('./rectify.js');
    const m = new Uint8Array(W * H);
    for (let y = 5; y < 15; y++) for (let x = 5; x < 30; x++) m[y * W + x] = 1; // 큰 어레이 250
    for (let y = 15; y < 19; y++) for (let x = 14; x < 18; x++) m[y * W + x] = 1; // 아래에 붙은 조각 16
    for (let y = 30; y < 34; y++) for (let x = 5; x < 10; x++) m[y * W + x] = 1; // 떨어진 작은 어레이 20
    const r = fitArrayRects(m, m, W, H);
    expect(r.array[16 * W + 15]).toBe(0);
    expect(r.array[31 * W + 6]).toBe(1);
    expect(count(r.array)).toBe(270);
  });
});

describe('fitArrayRects ㄷ자 덩어리', () => {
  const w = 160, h = 140;
  /** 30도 돌아간 옥상: 가운데 빈 헬기장을 앞·왼쪽·오른쪽 어레이가 둘러싸고 서로 붙어 있다. */
  function helipadRoof(deg: number) {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const m = new Uint8Array(w * h), parts = [0, 0, 0], total = [0, 0, 0];
    const part = (x: number, y: number) => {
      const u = (x - 80) * c + (y - 70) * s, v = -(x - 80) * s + (y - 70) * c;
      if (Math.abs(u) > 45) return -1;
      if (v >= 5 && v < 35) return 0;
      if (v < 5 && v > -35 && u < -25) return 1;
      if (v < 5 && v > -20 && u > 25) return 2;
      return -1;
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (part(x, y) >= 0) { m[y * w + x] = 1; total[part(x, y)]++; }
    return { m, part, parts, total };
  }

  it.each([0, 17, 30])('%i도 기울어져도 어레이 셋을 모두 남기고 가운데 헬기장은 덮지 않는다', async (deg) => {
    const { fitArrayRects } = await import('./rectify.js');
    const { m, part, parts, total } = helipadRoof(deg);
    const { array } = fitArrayRects(m, m, w, h, 100);
    let outside = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (array[y * w + x]) { const k = part(x, y); if (k >= 0) parts[k]++; else outside++; }
    for (const k of [0, 1, 2]) expect(parts[k] / total[k]).toBeGreaterThan(0.85);
    expect(outside / count(m)).toBeLessThan(0.08);
  });
});
