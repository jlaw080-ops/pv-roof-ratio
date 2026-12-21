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
const CONFIDENT_COVERAGE = 0.6;
const COVERAGE_DROP_TOLERANCE = 0.05;
/** 촬영 중심 방향에서 이 각도(도)보다 벗어나 움직인 동은 중심 추정에서 뺀다. */
const NADIR_OUTLIER_DEG = 30;
/** 윤곽선을 따라 이 세기 이상(윤곽선에 수직 방향)의 밝기 경계가 있으면 '테두리가 보인다'고 센다. */
const EDGE_PRESENT_MIN = 20;
/**
 * 테두리 보임 비율 기준. 올림픽로 393 영상에서 실제 동은 0.48~1.0(윤곽 모양이 옥상과 조금 다른
 * 저층 건물이 0.48~0.5), 흙바닥·도로·그림자 위에 놓은 윤곽은 0.08~0.54였다.
 * NOT_VISIBLE 미만: 영상에서 건물이 보이지 않음(처음부터 제외). UNCERTAIN 미만: 확인 필요(경고만).
 */
export const COVERAGE_NOT_VISIBLE = 0.45;
export const COVERAGE_UNCERTAIN = 0.52;
/** 둘레가 이보다 짧은(약 3.5m 정사각형 이하) 윤곽은 테두리로 판단하기 어려워 확인하지 않는다. */
const CHECK_MIN_PERIMETER_PX = 60;

interface Field {
  w: number;
  h: number;
  grad: Float32Array;
  gx: Float32Array;
  gy: Float32Array;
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
  const gxs = new Float32Array(n);
  const gys = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = lum[i - w + 1] + 2 * lum[i + 1] + lum[i + w + 1] - lum[i - w - 1] - 2 * lum[i - 1] - lum[i + w - 1];
      const gy = lum[i + w - 1] + 2 * lum[i + w] + lum[i + w + 1] - lum[i - w - 1] - 2 * lum[i - w] - lum[i - w + 1];
      gxs[i] = gx / 4;
      gys[i] = gy / 4;
      grad[i] = Math.min(255, Math.hypot(gx, gy) / 4);
    }
  }
  return { w, h, grad, gx: gxs, gy: gys, dark };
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

/**
 * 윤곽선 위 점들 중, 가까이(±2px)에 윤곽선과 나란한 뚜렷한 밝기 경계가 있는 점의 비율(0~1).
 * 실제 옥상이면 테두리가 대부분 보이고, 흙바닥·도로·그림자 위에 놓인 윤곽은 낮다.
 */
function edgeCoverage(ring: Pt[], f: Field): number {
  const { w, h, gx, gy } = f;
  let seen = 0;
  let total = 0;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k];
    const b = ring[(k + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!len) continue;
    const nx = -(b[1] - a[1]) / len;
    const ny = (b[0] - a[0]) / len;
    const steps = Math.ceil(len);
    for (let t = 0; t < steps; t++) {
      const X = Math.round(a[0] + ((b[0] - a[0]) * t) / steps);
      const Y = Math.round(a[1] + ((b[1] - a[1]) * t) / steps);
      if (X < 3 || Y < 3 || X >= w - 3 || Y >= h - 3) continue;
      total++;
      let found = false;
      for (let dy = -2; dy <= 2 && !found; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const j = (Y + dy) * w + X + dx;
          if (Math.abs(gx[j] * nx + gy[j] * ny) >= EDGE_PRESENT_MIN) {
            found = true;
            break;
          }
        }
      }
      if (found) seen++;
    }
  }
  return total ? seen / total : 0;
}

function perimeter(r: Pt[]): number {
  let p = 0;
  for (let k = 0; k < r.length; k++) {
    const a = r[k];
    const b = r[(k + 1) % r.length];
    p += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return p;
}

const shift = (ring: Pt[], [dx, dy]: Pt): Pt[] => ring.map(([x, y]) => [x + dx, y + dy] as Pt);

/** 점 c에서 바깥쪽 방향과 이동 방향 d가 이루는 각이 기준 이내인가. */
function pointsOutward(c: Pt, p: Pt, d: Pt): boolean {
  const rx = p[0] - c[0];
  const ry = p[1] - c[1];
  const den = Math.hypot(rx, ry) * Math.hypot(d[0], d[1]);
  if (!den) return false;
  return (rx * d[0] + ry * d[1]) / den >= Math.cos((NADIR_OUTLIER_DEG * Math.PI) / 180);
}

/**
 * 이동 방향 직선들로 촬영 중심을 추정한다. 엉뚱하게 움직인 동이 섞여도 흔들리지 않도록,
 * 직선 두 개씩의 교점을 후보로 두고 "바깥쪽으로 움직인 동"이 가장 많은 후보를 고른 뒤,
 * 그 동들만으로 다시 최소제곱 추정한다. 쓸 직선이 2개 미만이면 null.
 */
export function robustNadir(lines: Array<{ p: Pt; d: Pt; w: number }>): Pt | null {
  if (lines.length < 2) return null;
  let bestInliers: typeof lines = [];
  let bestWeight = 0;
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const c = nearestPointToLines([lines[i], lines[j]]);
      if (!c) continue;
      const inliers = lines.filter((l) => pointsOutward(c, l.p, l.d));
      // 많이 움직인 동 하나가 이기지 않도록 개수로 센다(동률이면 가중치 합으로).
      const weight = inliers.length + inliers.reduce((sum, l) => sum + l.w, 0) * 1e-6;
      if (weight > bestWeight) {
        bestWeight = weight;
        bestInliers = inliers;
      }
    }
  }
  return bestInliers.length >= 2 ? nearestPointToLines(bestInliers) : null;
}

export interface AlignResult {
  /** 동마다 윤곽을 옮길 픽셀 양 [dx, dy]. 옮기지 않는 동은 [0,0]. */
  offsets: Record<string, Pt>;
  /** 옮긴 자리에서 잰 테두리 보임 비율(0~1). 아주 작은 윤곽은 재지 않아 없다. */
  edgeCoverage: Record<string, number>;
  /** 테두리가 거의 보이지 않아 영상에서 건물을 확인할 수 없는 동. */
  notVisibleIds: string[];
  /** 테두리가 일부만 보여 사람이 확인해야 하는 동. */
  uncertainIds: string[];
  /** 추정한 촬영 중심(영상 px). 추정하지 못했으면 null. */
  nadir: Pt | null;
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

/** 윤곽 자동 맞춤과, 영상에서 건물이 보이는지 확인. */
export function autoAlign(img: RgbImage, items: AlignItem[], opts: AlignOptions = {}): AlignResult {
  const R = opts.maxShift ?? 110;
  const minPer = opts.minPerimeterPx ?? 250;
  const out: Record<string, Pt> = {};
  const field = buildField(img);

  const cands: Array<{ p: Prepared; ring: Pt[]; free: Pt; freeScore: number; zero: number }> = [];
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
    cands.push({ p, ring: item.ringPx, free: r.best, freeScore: r.score, zero });
  }

  // 촬영 중심 추정에는 "옮긴 자리에서 테두리가 뚜렷한" 동만 쓴다. 영상에 없는 건물의 윤곽은
  // 엉뚱한 곳으로 움직이므로, 섞이면 중심이 틀어져 진짜 동들까지 잘못 옮겨진다.
  const confident = cands.filter(
    (c) =>
      c.freeScore - c.zero > CONFIDENT_GAIN &&
      Math.hypot(...c.free) > CONFIDENT_MIN_SHIFT &&
      edgeCoverage(shift(c.ring, c.free), field) >= CONFIDENT_COVERAGE,
  );
  const nadir = robustNadir(confident.map((c) => ({ p: c.p.center, d: c.free, w: Math.hypot(...c.free) })));

  for (const c of cands) {
    let best: Pt = [0, 0];
    let bs = c.zero;
    const dn = nadir ? Math.hypot(c.p.center[0] - nadir[0], c.p.center[1] - nadir[1]) : 0;
    if (nadir && dn > 1) {
      const u: Pt = [(c.p.center[0] - nadir[0]) / dn, (c.p.center[1] - nadir[1]) / dn];
      // 촬영 중심에서 바깥쪽 거리 t마다 점수가 가장 좋은 자리를 하나씩 고른 뒤,
      // 그중 "점수 + 테두리 보임 비율"이 가장 큰 자리를 택한다. 점수만 보면 어두운 옥상
      // (태양광으로 덮인 옥상 포함)이 밝은 바닥 쪽으로 끌려가는 경우가 있어서다.
      const perT: Array<{ pos: Pt; score: number }> = [];
      for (let t = -6; t <= R; t += 2) {
        const sMax = 0.15 * Math.abs(t) + 6;
        let tb: Pt = [0, 0];
        let ts = -Infinity;
        for (let s = -Math.floor(sMax / 2) * 2; s <= sMax; s += 2) {
          const dx = Math.round(t * u[0] - s * u[1]);
          const dy = Math.round(t * u[1] + s * u[0]);
          const sc = c.p.score(dx, dy);
          if (sc > ts) {
            ts = sc;
            tb = [dx, dy];
          }
        }
        if (ts - c.zero >= ACCEPT_GAIN) perT.push({ pos: tb, score: ts });
      }
      let bestCombined = c.zero + edgeCoverage(c.ring, field);
      for (const cand of perT) {
        const comb = cand.score + edgeCoverage(shift(c.ring, cand.pos), field);
        if (comb > bestCombined) {
          bestCombined = comb;
          best = cand.pos;
          bs = cand.score;
        }
      }
      if (best[0] !== 0 || best[1] !== 0) {
        const r = refine(c.p, best, bs, 2);
        const covHere = edgeCoverage(shift(c.ring, best), field);
        if (edgeCoverage(shift(c.ring, r.best), field) >= covHere - COVERAGE_DROP_TOLERANCE) {
          best = r.best;
          bs = r.score;
        }
      }
    } else {
      // 촬영 중심을 추정할 수 없으면(확실한 동이 부족) 자유 탐색 결과를 확실한 경우에만 쓴다.
      if (c.freeScore - c.zero > CONFIDENT_GAIN) {
        best = c.free;
        bs = c.freeScore;
      }
    }
    // 점수가 충분히 좋아지고, 옮긴 자리에서 테두리가 원래 자리보다 덜 보이지 않을 때만 옮긴다.
    // (어두운 옥상은 밝은 바닥 쪽으로 옮길수록 점수가 오르는 경우가 있어 테두리로 한 번 더 확인)
    if (
      bs - c.zero >= ACCEPT_GAIN &&
      edgeCoverage(shift(c.ring, best), field) >= edgeCoverage(c.ring, field) - COVERAGE_DROP_TOLERANCE
    ) {
      out[c.p.id] = [best[0] + 0, best[1] + 0];
    }
  }

  const coverage: Record<string, number> = {};
  const notVisibleIds: string[] = [];
  const uncertainIds: string[] = [];
  for (const item of items) {
    if (item.ringPx.length < 3 || perimeter(item.ringPx) < CHECK_MIN_PERIMETER_PX) continue;
    const [dx, dy] = out[item.id];
    const cov = edgeCoverage(shift(item.ringPx, [dx, dy]), field);
    coverage[item.id] = Math.round(cov * 100) / 100;
    if (cov < COVERAGE_NOT_VISIBLE) notVisibleIds.push(item.id);
    else if (cov < COVERAGE_UNCERTAIN) uncertainIds.push(item.id);
  }
  return { offsets: out, edgeCoverage: coverage, notVisibleIds, uncertainIds, nadir };
}
