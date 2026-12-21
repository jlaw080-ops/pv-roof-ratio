import type { Pt } from '../geo/tile-math.js';
import type { RgbImage } from './classify.js';

/**
 * 건물 윤곽 자동 맞춤.
 *
 * 브이월드 항공영상은 지형만 보정한 정사영상이라 고층 건물의 옥상이 촬영 중심(nadir)에서
 * 바깥쪽으로 밀려 보인다. 그래서 건물 바닥 윤곽을 그대로 겹치면 옥상 대신 옆면과 그림자를 덮는다.
 * 여기서는 윤곽을 옮겨 보며 "윤곽선 위의 밝기 경계가 뚜렷하고, 안쪽에 어두운(그림자) 부분이 적은"
 * 위치를 찾는다.
 *
 * 1) 각 동을 넓게(±maxShift) 자유 탐색한다.
 * 2) 확실히 옮겨진 큰 동들의 이동 방향 직선이 모이는 점을 촬영 중심으로 추정한다(최소제곱).
 * 3) 모든 동을 "촬영 중심 → 동 중심" 방향 근처에서만 다시 찾는다. 이렇게 하면 엉뚱한 지붕에
 *    붙는 일을 막는다.
 * 작은 건물이나 점수가 충분히 좋아지지 않는 동은 [0,0](이동 없음)으로 둔다.
 */

export interface AlignItem {
  id: string;
  ringPx: Pt[];
}

export interface AlignOptions {
  /** 탐색 반경(px). 기본 110px ≈ 26m(z19). */
  maxShift?: number;
  /** 이 둘레(px)보다 짧은 윤곽은 옮기지 않는다. */
  minPerimeterPx?: number;
}

const DARK_SUM_MAX = 230; // r+g+b가 이보다 작으면 그림자로 본다
const EDGE_SCALE = 40;
const COARSE_STEP = 3;
const INTERIOR_STEP = 3;
const CONFIDENT_GAIN = 0.3;
const CONFIDENT_MIN_SHIFT = 8;
const ACCEPT_GAIN = 0.2;

interface Field {
  w: number;
  h: number;
  grad: Float32Array;
  dark: Uint8Array;
}

function buildField(img: RgbImage): Field {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const lum = new Float32Array(n);
  const dark = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const s = data[3 * i] + data[3 * i + 1] + data[3 * i + 2];
    lum[i] = s / 3;
    dark[i] = s < DARK_SUM_MAX ? 1 : 0;
  }
  const grad = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = lum[i - w + 1] + 2 * lum[i + 1] + lum[i + w + 1] - lum[i - w - 1] - 2 * lum[i - 1] - lum[i + w - 1];
      const gy = lum[i + w - 1] + 2 * lum[i + w] + lum[i + w + 1] - lum[i - w - 1] - 2 * lum[i - w] - lum[i - w + 1];
      grad[i] = Math.min(255, Math.hypot(gx, gy) / 4);
    }
  }
  return { w, h, grad, dark };
}

function pointInRing(x: number, y: number, r: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i];
    const [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

interface Prepared {
  id: string;
  boundary: Pt[];
  interior: Pt[];
  center: Pt;
  score: (dx: number, dy: number) => number;
}

function prepare(item: AlignItem, f: Field): Prepared | null {
  const r = item.ringPx;
  if (r.length < 3) return null;
  const boundary: Pt[] = [];
  for (let k = 0; k < r.length; k++) {
    const a = r[k];
    const b = r[(k + 1) % r.length];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
    for (let t = 0; t < n; t++) boundary.push([a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n]);
  }
  const xs = r.map((p) => p[0]);
  const ys = r.map((p) => p[1]);
  const interior: Pt[] = [];
  for (let y = Math.min(...ys); y < Math.max(...ys); y += INTERIOR_STEP) {
    for (let x = Math.min(...xs); x < Math.max(...xs); x += INTERIOR_STEP) {
      if (pointInRing(x, y, r)) interior.push([x, y]);
    }
  }
  const center: Pt = [xs.reduce((a, v) => a + v, 0) / r.length, ys.reduce((a, v) => a + v, 0) / r.length];
  const { w, h, grad, dark } = f;
  const score = (dx: number, dy: number): number => {
    let e = 0;
    let ne = 0;
    for (const [x, y] of boundary) {
      const X = Math.round(x + dx);
      const Y = Math.round(y + dy);
      if (X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1) continue;
      e += grad[Y * w + X];
      ne++;
    }
    let d = 0;
    for (const [x, y] of interior) {
      const X = Math.round(x + dx);
      const Y = Math.round(y + dy);
      // 영상 밖은 어두운 것으로 친다: 윤곽이 영상 밖으로 도망가지 않게
      d += X < 0 || Y < 0 || X >= w || Y >= h ? 1 : dark[Y * w + X];
    }
    if (!ne || !interior.length) return -Infinity;
    return e / ne / EDGE_SCALE + (1 - d / interior.length);
  };
  return { id: item.id, boundary, interior, center, score };
}

function refine(p: Prepared, start: Pt, startScore: number, radius: number): { best: Pt; score: number } {
  let best: Pt = start;
  let bs = startScore;
  for (let dy = start[1] - radius; dy <= start[1] + radius; dy++) {
    for (let dx = start[0] - radius; dx <= start[0] + radius; dx++) {
      const s = p.score(dx, dy);
      if (s > bs) {
        bs = s;
        best = [dx, dy];
      }
    }
  }
  return { best, score: bs };
}

/** 여러 직선(점 p, 방향 d, 가중치 w)에 가장 가까운 점. 직선이 모두 평행하면 null. */
export function nearestPointToLines(lines: Array<{ p: Pt; d: Pt; w: number }>): Pt | null {
  let a00 = 0, a01 = 0, a11 = 0, b0 = 0, b1 = 0;
  for (const { p, d, w } of lines) {
    const n = Math.hypot(d[0], d[1]);
    if (!n) continue;
    const ux = d[0] / n;
    const uy = d[1] / n;
    const p00 = 1 - ux * ux, p01 = -ux * uy, p11 = 1 - uy * uy;
    a00 += w * p00; a01 += w * p01; a11 += w * p11;
    b0 += w * (p00 * p[0] + p01 * p[1]);
    b1 += w * (p01 * p[0] + p11 * p[1]);
  }
  const det = a00 * a11 - a01 * a01;
  if (Math.abs(det) < 1e-6 * Math.max(1, a00 * a11)) return null;
  return [(a11 * b0 - a01 * b1) / det, (a00 * b1 - a01 * b0) / det];
}

/** 동마다 윤곽을 옮길 픽셀 양 [dx, dy]. 옮기지 않는 동은 [0,0]. */
export function autoAlign(img: RgbImage, items: AlignItem[], opts: AlignOptions = {}): Record<string, Pt> {
  const R = opts.maxShift ?? 110;
  const minPer = opts.minPerimeterPx ?? 250;
  const out: Record<string, Pt> = {};
  const field = buildField(img);

  const cands: Array<{ p: Prepared; free: Pt; freeScore: number; zero: number }> = [];
  for (const item of items) {
    out[item.id] = [0, 0];
    const p = prepare(item, field);
    if (!p || p.boundary.length < minPer) continue;
    const zero = p.score(0, 0);
    let free: Pt = [0, 0];
    let fs = zero;
    for (let dy = -R; dy <= R; dy += COARSE_STEP) {
      for (let dx = -R; dx <= R; dx += COARSE_STEP) {
        const s = p.score(dx, dy);
        if (s > fs) {
          fs = s;
          free = [dx, dy];
        }
      }
    }
    const r = refine(p, free, fs, COARSE_STEP);
    cands.push({ p, free: r.best, freeScore: r.score, zero });
  }

  const confident = cands.filter((c) => c.freeScore - c.zero > CONFIDENT_GAIN && Math.hypot(...c.free) > CONFIDENT_MIN_SHIFT);
  const nadir =
    confident.length >= 2
      ? nearestPointToLines(confident.map((c) => ({ p: c.p.center, d: c.free, w: Math.hypot(...c.free) })))
      : null;

  for (const c of cands) {
    let best: Pt = [0, 0];
    let bs = c.zero;
    const dn = nadir ? Math.hypot(c.p.center[0] - nadir[0], c.p.center[1] - nadir[1]) : 0;
    if (nadir && dn > 1) {
      const u: Pt = [(c.p.center[0] - nadir[0]) / dn, (c.p.center[1] - nadir[1]) / dn];
      for (let t = -6; t <= R; t += 2) {
        const sMax = 0.15 * Math.abs(t) + 6;
        for (let s = -Math.floor(sMax / 2) * 2; s <= sMax; s += 2) {
          const dx = Math.round(t * u[0] - s * u[1]);
          const dy = Math.round(t * u[1] + s * u[0]);
          const sc = c.p.score(dx, dy);
          if (sc > bs) {
            bs = sc;
            best = [dx, dy];
          }
        }
      }
      const r = refine(c.p, best, bs, 2);
      best = r.best;
      bs = r.score;
    } else {
      // 촬영 중심을 추정할 수 없으면(확실한 동이 부족) 자유 탐색 결과를 확실한 경우에만 쓴다.
      if (c.freeScore - c.zero > CONFIDENT_GAIN) {
        best = c.free;
        bs = c.freeScore;
      }
    }
    if (bs - c.zero >= ACCEPT_GAIN) out[c.p.id] = [best[0] + 0, best[1] + 0];
  }
  return out;
}
