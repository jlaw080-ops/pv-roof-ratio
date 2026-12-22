import { rasterizePolygon } from '../geo/polygon.js';
import type { Pt } from '../geo/tile-math.js';

/** 직사각형으로 보정할 최소 채움 비율: 덩어리 픽셀 수 ÷ 그 덩어리를 감싸는 가장 작은 (기울어진) 직사각형 넓이. */
export const RECTIFY_MIN_FILL = 0.6;

/**
 * 어레이 덩어리마다 가장 작은 기울어진 직사각형을 찾아, 덩어리가 그 직사각형을 충분히(RECTIFY_MIN_FILL 이상)
 * 채우면 덩어리를 그 직사각형으로 바꾼다. 가장자리가 들쭉날쭉한 판정을 패널 배열 모양(직사각형)으로 고른다.
 * ㄱ자·여러 줄이 붙은 덩어리처럼 직사각형과 거리가 먼 것은 그대로 둔다. 4방향 연결로 덩어리를 나눈다.
 */
export function rectifyComponents(m: Uint8Array, w: number, h: number, minFill = RECTIFY_MIN_FILL): Uint8Array {
  const out = new Uint8Array(m.length);
  const seen = new Uint8Array(m.length);
  const stack: number[] = [];
  const comp: number[] = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    comp.length = 0;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      comp.push(i);
      const x = i % w, y = (i - x) / w;
      if (x > 0 && m[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
      if (x < w - 1 && m[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && m[i - w] && !seen[i - w]) { seen[i - w] = 1; stack.push(i - w); }
      if (y < h - 1 && m[i + w] && !seen[i + w]) { seen[i + w] = 1; stack.push(i + w); }
    }
    const rect = comp.length >= 4 ? minAreaRect(comp, w) : null;
    if (rect && comp.length / rect.area >= minFill) {
      const r = rasterizePolygon(rect.corners, w, h);
      for (let i = 0; i < r.length; i++) if (r[i]) out[i] = 1;
    }
    for (const i of comp) out[i] = 1; // 직사각형이 원래 픽셀을 놓치지 않게 함께 둔다.
  }
  return out;
}

/** 픽셀 중심들을 0~89° 1° 간격으로 돌려 보며 가장 작은 감싸는 직사각형(픽셀 가장자리까지)을 찾는다. */
function minAreaRect(idx: number[], w: number): { area: number; corners: Pt[] } {
  let best = { area: Infinity, corners: [] as Pt[] };
  for (let deg = 0; deg < 90; deg++) {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const i of idx) {
      const x = (i % w) + 0.5, y = Math.floor(i / w) + 0.5;
      const u = x * c + y * s, v = -x * s + y * c;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    // 축 정렬일 때는 픽셀 반 칸씩, 기울면 그만큼 더 넓게 잡아 픽셀 면적과 견줄 수 있게 한다.
    const pad = 0.5 * (Math.abs(c) + Math.abs(s));
    u0 -= pad; u1 += pad; v0 -= pad; v1 += pad;
    const area = (u1 - u0) * (v1 - v0);
    if (area < best.area) {
      const toXY = (u: number, v: number): Pt => [u * c - v * s, u * s + v * c];
      best = { area, corners: [toXY(u0, v0), toXY(u1, v0), toXY(u1, v1), toXY(u0, v1)] };
    }
  }
  return best;
}
