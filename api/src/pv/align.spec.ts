import { describe, expect, it } from 'vitest';
import type { Pt } from '../geo/tile-math.js';
import { autoAlign } from './align.js';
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

  it('사진을 이어 붙인 영상처럼 한 구역만 밀린 방향이 달라도 동마다 제자리를 찾는다', () => {
    // a·b·c는 가운데에서 바깥쪽으로, d는 반대로 가운데 쪽으로 밀렸다.
    const mosaic = [...blds.slice(0, 3), { id: 'd', x: 430, y: 440, shift: [-38, -30] as Pt }];
    const { offsets } = autoAlign(scene(mosaic), mosaic.map((b) => ({ id: b.id, ringPx: rect(b.x, b.y, 80, 60) })));
    for (const b of mosaic) {
      expect(Math.abs(offsets[b.id][0] - b.shift[0])).toBeLessThanOrEqual(2);
      expect(Math.abs(offsets[b.id][1] - b.shift[1])).toBeLessThanOrEqual(2);
    }
  });

  it('비슷한 후보가 둘이면 이웃 동들이 밀린 방향과 맞는 쪽을 고른다', () => {
    const same = [
      { id: 'a', x: 60, y: 200, shift: [0, -50] as Pt },
      { id: 'b', x: 220, y: 200, shift: [0, -50] as Pt },
      { id: 'c', x: 60, y: 400, shift: [0, -50] as Pt },
      { id: 'd', x: 300, y: 400, shift: [0, -50] as Pt },
    ];
    const img = scene(same);
    fill(img, 390, 400, 80, 60, 220); // d의 옥상과 모양이 똑같은 다른 지붕(90px 오른쪽)
    fill(img, 300, 350, 14, 14, 120); // 진짜 옥상은 모서리가 조금 가려짐
    const { offsets } = autoAlign(img, same.map((b) => ({ id: b.id, ringPx: rect(b.x, b.y, 80, 60) })));
    expect(Math.abs(offsets.d[0])).toBeLessThanOrEqual(2);
    expect(Math.abs(offsets.d[1] + 50)).toBeLessThanOrEqual(2);
  });

  it('이웃보다 훨씬 멀리 밀린 고층 동은 방향이 조금 달라도 이웃과 맞는 것으로 본다', () => {
    const near = [
      { id: 'a', x: 40, y: 300, shift: [0, -50] as Pt },
      { id: 'b', x: 160, y: 300, shift: [0, -50] as Pt },
      { id: 'c', x: 40, y: 460, shift: [0, -50] as Pt },
    ];
    const tall = { id: 'd', x: 280, y: 420, shift: [22, -120] as Pt };
    const img = scene(near);
    fill(img, 302, 300, 80, 60, 220);
    fill(img, 412, 300, 80, 60, 220); // 옥상과 모양이 똑같은 다른 지붕(110px 오른쪽)
    fill(img, 302, 300, 16, 16, 120); // 진짜 옥상은 모서리가 조금 가려짐
    const { offsets } = autoAlign(img, [...near, tall].map((b) => ({ id: b.id, ringPx: rect(b.x, b.y, 80, 60) })));
    expect(Math.abs(offsets.d[0] - 22)).toBeLessThanOrEqual(2);
    expect(Math.abs(offsets.d[1] + 120)).toBeLessThanOrEqual(2);
  });

  it('원래 떨어져 있던 두 동이 같은 옥상에 놓이지 않는다', () => {
    const img = scene([{ x: 200, y: 200, shift: [20, 0] }]);
    const { offsets } = autoAlign(img, [
      { id: 'real', ringPx: rect(200, 200, 80, 60) },
      { id: 'gone', ringPx: rect(320, 200, 80, 60) }, // 영상에 없는 건물
    ]);
    expect(Math.abs(offsets.real[0] - 20)).toBeLessThanOrEqual(2);
    expect(Math.abs(offsets.real[1])).toBeLessThanOrEqual(2);
    expect(offsets.gone).toEqual([0, 0]);
  });

  it('윤곽 모양이 옥상과 잘 맞지 않으면 멀리 있는 비슷한 테두리로 끌려가지 않는다', () => {
    // 제자리: 윤곽의 세 변만 보임. 90px 떨어진 곳: 세 변과 나머지 변의 일부가 보이는 다른 지붕.
    const img = blank(120);
    fill(img, 200, 200, 130, 60, 220);
    fill(img, 200, 300, 83, 60, 220);
    fill(img, 283, 300, 47, 54, 220);
    const { offsets } = autoAlign(img, [{ id: 'a', ringPx: rect(200, 200, 80, 60) }]);
    expect(Math.hypot(...offsets.a)).toBeLessThan(60);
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
