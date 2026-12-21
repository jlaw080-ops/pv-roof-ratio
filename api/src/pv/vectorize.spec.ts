import { describe, expect, it } from 'vitest';
import { ownerOutlines, signedArea, simplifyRing } from './vectorize.js';

function grid(rows: string[]): { owner: Int32Array; w: number; h: number } {
  const h = rows.length, w = rows[0]!.length;
  const owner = new Int32Array(w * h);
  rows.forEach((r, y) => [...r].forEach((c, x) => { owner[y * w + x] = c === '.' ? 0 : Number(c); }));
  return { owner, w, h };
}

describe('ownerOutlines', () => {
  it('직사각형 덩어리는 꼭짓점 4개짜리 테두리 하나', () => {
    const { owner, w, h } = grid(['.....', '.111.', '.111.', '.....']);
    const rings = ownerOutlines(owner, w, h).get(1)!;
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(4);
    expect(signedArea(rings[0]!)).toBe(6);
  });

  it('구멍 테두리는 빼고 바깥 테두리만 돌려준다', () => {
    const { owner, w, h } = grid(['111', '1.1', '111']);
    const rings = ownerOutlines(owner, w, h).get(1)!;
    expect(rings).toHaveLength(1);
    expect(signedArea(rings[0]!)).toBe(9);
  });

  it('서로 붙어 있어도 동 번호가 다르면 따로 나눈다', () => {
    const { owner, w, h } = grid(['1122', '1122']);
    const out = ownerOutlines(owner, w, h);
    expect(signedArea(out.get(1)![0]!)).toBe(4);
    expect(signedArea(out.get(2)![0]!)).toBe(4);
  });

  it('떨어진 두 덩어리는 두 테두리, 대각선으로만 닿아도 넓이는 맞다', () => {
    const { owner, w, h } = grid(['1.1', '.1.']);
    const rings = ownerOutlines(owner, w, h).get(1)!;
    expect(rings.reduce((s, r) => s + signedArea(r), 0)).toBe(3);
  });
});

describe('simplifyRing', () => {
  it('허용 오차 안의 계단은 펴고 큰 꺾임은 남긴다', () => {
    const ring: Array<[number, number]> = [[0, 0], [5, 0], [5, 0.3], [10, 0.3], [10, 10], [0, 10]];
    const s = simplifyRing(ring, 0.75);
    expect(s.length).toBeLessThan(ring.length);
    expect(Math.abs(signedArea(s) - signedArea(ring))).toBeLessThan(5);
  });
});
