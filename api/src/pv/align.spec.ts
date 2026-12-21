import { describe, expect, it } from 'vitest';
import type { Pt } from '../geo/tile-math.js';
import { autoAlign, nearestPointToLines, robustNadir } from './align.js';
import type { RgbImage } from './classify.js';

const W = 600;
const H = 600;

function blank(v: number): RgbImage {
  return { width: W, height: H, data: new Uint8Array(W * H * 3).fill(v) };
}
function fill(img: RgbImage, x0: number, y0: number, w: number, h: number, v: number) {
  for (let y = Math.max(0, y0); y < Math.min(H, y0 + h); y++)
    for (let x = Math.max(0, x0); x < Math.min(W, x0 + w); x++) img.data.fill(v, 3 * (y * W + x), 3 * (y * W + x) + 3);
}
const rect = (x: number, y: number, w: number, h: number): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/** 바닥 윤곽 자리는 어둡게(옆면·그림자), 옥상은 shift만큼 밀린 자리에 밝게 그린다. */
function scene(blds: Array<{ x: number; y: number; shift: Pt }>): RgbImage {
  const img = blank(120);
  for (const b of blds) fill(img, b.x, b.y, 80, 60, 40);
  for (const b of blds) fill(img, b.x + b.shift[0], b.y + b.shift[1], 80, 60, 220);
  return img;
}

describe('nearestPointToLines', () => {
  it('두 직선의 교점을 찾는다', () => {
    const p = nearestPointToLines([
      { p: [0, 5], d: [1, 0], w: 1 },
      { p: [3, 0], d: [0, 1], w: 1 },
    ])!;
    expect(p[0]).toBeCloseTo(3);
    expect(p[1]).toBeCloseTo(5);
  });
  it('평행한 직선뿐이면 null', () => {
    expect(nearestPointToLines([{ p: [0, 0], d: [1, 0], w: 1 }, { p: [0, 3], d: [2, 0], w: 1 }])).toBeNull();
  });
});

describe('autoAlign', () => {
  // 촬영 중심 (300,300)에서 바깥쪽으로 밀린 옥상
  const blds = [
    { id: 'a', x: 80, y: 80, shift: [-18, -15] as Pt },
    { id: 'b', x: 440, y: 90, shift: [16, -14] as Pt },
    { id: 'c', x: 90, y: 430, shift: [-15, 17] as Pt },
    { id: 'd', x: 430, y: 440, shift: [14, 16] as Pt },
  ];

  it('윤곽을 밀린 옥상 위치로 옮긴다', () => {
    const { offsets: out, notVisibleIds, uncertainIds } = autoAlign(scene(blds), blds.map((b) => ({ id: b.id, ringPx: rect(b.x, b.y, 80, 60) })));
    expect(notVisibleIds).toEqual([]);
    expect(uncertainIds).toEqual([]);
    for (const b of blds) {
      expect(Math.abs(out[b.id][0] - b.shift[0])).toBeLessThanOrEqual(2);
      expect(Math.abs(out[b.id][1] - b.shift[1])).toBeLessThanOrEqual(2);
    }
  });

  it('이미 맞는 윤곽은 옮기지 않는다', () => {
    const zero = blds.map((b) => ({ ...b, shift: [0, 0] as Pt }));
    const { offsets: out } = autoAlign(scene(zero), zero.map((b) => ({ id: b.id, ringPx: rect(b.x, b.y, 80, 60) })));
    for (const b of zero) expect(out[b.id]).toEqual([0, 0]);
  });

  it('작은 건물과 꼭짓점이 부족한 윤곽은 [0,0]', () => {
    const { offsets } = autoAlign(scene(blds), [
      { id: 'small', ringPx: rect(300, 300, 20, 20) },
      { id: 'bad', ringPx: [[1, 1], [5, 5]] },
    ]);
    expect(offsets).toEqual({ small: [0, 0], bad: [0, 0] });
  });

  it('아주 작은 윤곽은 테두리 확인을 하지 않는다', () => {
    const r = autoAlign(scene(blds), [{ id: 'tiny', ringPx: rect(300, 300, 10, 10) }]);
    expect(r.notVisibleIds).toEqual([]);
    expect(r.uncertainIds).toEqual([]);
    expect(r.edgeCoverage.tiny).toBeUndefined();
  });

  it('건물이 없는 빈 바닥 위의 윤곽은 확인 불가로 표시한다', () => {
    const items = [
      ...blds.map((b) => ({ id: b.id, ringPx: rect(b.x, b.y, 80, 60) })),
      { id: 'empty', ringPx: rect(260, 260, 80, 60) }, // 영상 한가운데 아무것도 없는 곳
    ];
    const r = autoAlign(scene(blds), items);
    expect(r.notVisibleIds).toEqual(['empty']);
    expect(r.offsets.empty).toEqual([0, 0]);
    expect(r.edgeCoverage.empty).toBeLessThan(0.1);
    for (const b of blds) expect(r.edgeCoverage[b.id]).toBeGreaterThan(0.9);
  });
});

describe('robustNadir', () => {
  it('바깥쪽과 크게 어긋나게 움직인 동은 빼고 중심을 다시 찾는다', () => {
    // 중심 (100,100)에서 바깥쪽으로 움직인 세 동 + 엉뚱한 방향으로 움직인 한 동
    const lines = [
      { p: [200, 100] as Pt, d: [10, 0] as Pt, w: 10 },
      { p: [100, 200] as Pt, d: [0, 10] as Pt, w: 10 },
      { p: [200, 200] as Pt, d: [7, 7] as Pt, w: 10 },
      { p: [0, 200] as Pt, d: [30, 5] as Pt, w: 30 },
    ];
    const n = robustNadir(lines)!;
    expect(n[0]).toBeCloseTo(100, 0);
    expect(n[1]).toBeCloseTo(100, 0);
  });
  it('직선이 2개 미만이면 null', () => {
    expect(robustNadir([{ p: [0, 0], d: [1, 0], w: 1 }])).toBeNull();
  });
});
