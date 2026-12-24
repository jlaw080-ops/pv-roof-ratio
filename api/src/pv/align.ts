import { pointInRing } from '../geo/polygon.js';
import type { Pt } from '../geo/tile-math.js';
import type { RgbImage } from './classify.js';

/**
 * 건물 윤곽 자동 맞춤.
 *
 * 브이월드 항공영상은 지형만 보정한 정사영상이라 고층 건물의 옥상이 바닥 자리에서 밀려 보인다.
 * 그래서 건물 바닥 윤곽을 그대로 겹치면 옥상 대신 옆면과 그림자를 덮는다.
 *
 * 1) 동마다 윤곽을 옮겨 보며 "윤곽의 각 변과 나란한 밝기 경계가 가장 많이 이어지는" 후보 자리 몇 곳을 찾는다.
 * 2) 후보들의 점수가 비슷하면 가까운 동들이 밀린 방향과 맞는 후보를 고른다.
 *
 * 밀린 방향이 한 점(촬영 중심)에서 퍼진다고 가정하지 않는다. 영상은 사진 여러 장을 이어 붙인 것이라
 * 한 단지 안에서도 구역마다 방향이 다르다(은평터널로 15: 서쪽 동은 오른쪽, 동쪽 동은 왼쪽 아래).
 * 작은 건물이나 점수가 충분하지 않은 동은 [0,0](이동 없음)으로 둔다.
 */

export interface AlignItem {
  id: string;
  ringPx: Pt[];
}

export interface AlignOptions {
  /** 탐색 반경(px). 기본 180px ≈ 43m(z19). 양재대로 1300의 고층 동은 160px 넘게 밀려 있었다. */
  maxShift?: number;
  /** 이 둘레(px)보다 짧은 윤곽은 옮기지 않는다. */
  minPerimeterPx?: number;
}

/** 경계 세기를 이 값에서 자른다. 자르지 않으면 일부 변의 강한 그림자 경계가 전체를 이긴다. */
const EDGE_CAP = 30;
/**
 * 윤곽선에서 이만큼(px) 안팎으로 떨어진 곳에도 나란한 경계가 있으면 점수를 깎는다.
 * 창과 발코니 줄무늬가 있는 옆벽은 어디에 놓아도 경계가 많아, 깎지 않으면 옥상을 이긴다.
 */
const SIDE_GAP = 7;
const SIDE_WEIGHT = 0.35;
/** 윤곽선 위 점을 이 간격(px)으로 본다. */
const BOUNDARY_STEP = 2;
const COARSE_STEP = 3;
const MAX_CANDIDATES = 15;
/**
 * 100px 옮길 때마다 깎는 점수. 큰 동은 고층이라 멀리 밀리는 일이 흔해 조금만 깎고,
 * 어린이집·경로당 같은 작은 건물은 낮아서 멀리 밀리지 않으므로 더 깎는다.
 */
const DISTANCE_PENALTY = 0.03;
const SMALL_DISTANCE_PENALTY = 0.045;
/** 둘레가 이보다 짧으면(약 120m, z19) 작은 건물로 본다. */
const SMALL_PERIMETER_PX = 500;
/** 가까운 동들과 밀린 방향이 맞을 때 더하는 점수의 최댓값. */
const NEIGHBOR_WEIGHT = 0.2;
/** 이웃의 영향이 줄어드는 거리(px)와, 이웃 방향에서 옆으로 벗어나도 되는 정도(px). */
const NEIGHBOR_SIGMA = 250;
const DIRECTION_SIGMA = 12;
/** 멀리 밀린 동일수록 방향이 같은 각도만큼 달라도 옆으로 더 많이 벗어나므로, 밀린 거리의 이 비율까지는 봐준다. */
const DIRECTION_SLOPE = 0.2;
const NEIGHBOR_ROUNDS = 5;
/** 옮긴 자리의 점수가 이보다 낮으면 옥상을 찾지 못한 것으로 보고 옮기지 않는다. */
const ACCEPT_SCORE = 0.45;
/** 다른 동과 이보다 많이 겹치면 같은 옥상에 놓인 것으로 본다. */
const SAME_ROOF_SHARE = 0.3;
/** 제자리보다 이만큼은 좋아져야 옮긴다. */
const ACCEPT_GAIN = 0.03;
const COVERAGE_DROP_TOLERANCE = 0.05;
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
  gx: Float32Array;
  gy: Float32Array;
}

function buildField(img: RgbImage): Field {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = (data[3 * i] + data[3 * i + 1] + data[3 * i + 2]) / 3;
  const gxs = new Float32Array(n);
  const gys = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = lum[i - w + 1] + 2 * lum[i + 1] + lum[i + w + 1] - lum[i - w - 1] - 2 * lum[i - 1] - lum[i + w - 1];
      const gy = lum[i + w - 1] + 2 * lum[i + w] + lum[i + w + 1] - lum[i - w - 1] - 2 * lum[i - w] - lum[i - w + 1];
      gxs[i] = gx / 4;
      gys[i] = gy / 4;
    }
  }
  return { w, h, gx: gxs, gy: gys };
}

interface Candidate { pos: Pt; score: number }

/**
 * 윤곽을 옮겨 보며 점수가 높은 자리들을 찾는다(점수 높은 순, 제자리도 항상 포함).
 * 점수는 윤곽선 위 점마다 "변에 수직인 밝기 변화 − 안팎으로 SIDE_GAP 떨어진 곳의 밝기 변화 일부"의 평균(최대 1).
 * 변 방향마다 이 값을 미리 지도로 만들어 두면 옮길 때마다 표만 읽으면 된다.
 */
function findCandidates(ring: Pt[], f: Field, R: number): Candidate[] {
  const { w, h, gx, gy } = f;
  const penalty = perimeter(ring) < SMALL_PERIMETER_PX ? SMALL_DISTANCE_PENALTY : DISTANCE_PENALTY;
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const pad = R + COARSE_STEP + 1;
  const x0 = Math.floor(Math.min(...xs)) - pad;
  const y0 = Math.floor(Math.min(...ys)) - pad;
  const W = Math.ceil(Math.max(...xs)) + pad + 1 - x0;
  const H = Math.ceil(Math.max(...ys)) + pad + 1 - y0;

  // 변 방향(2도 단위)마다 그 변 위 점들의 지도 안 위치를 모은다.
  const byAngle = new Map<number, number[]>();
  let total = 0;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k];
    const b = ring[(k + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!len) continue;
    const angle = ((Math.round((Math.atan2(b[1] - a[1], b[0] - a[0]) * 90) / Math.PI) % 90) + 90) % 90;
    const points = byAngle.get(angle) ?? [];
    const n = Math.ceil(len / BOUNDARY_STEP);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      points.push((Math.round(a[1] + (b[1] - a[1]) * t) - y0) * W + Math.round(a[0] + (b[0] - a[0]) * t) - x0);
    }
    total += n;
    byAngle.set(angle, points);
  }

  const layers = [...byAngle].map(([angle, points]) => {
    const nx = -Math.sin((angle * Math.PI) / 90);
    const ny = Math.cos((angle * Math.PI) / 90);
    // 변에 수직인 밝기 변화. 영상 밖은 0이라 윤곽이 영상 밖으로 도망가지 않는다.
    const at = (X: number, Y: number): number => {
      const xi = Math.round(X);
      const yi = Math.round(Y);
      if (xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1) return 0;
      return Math.abs(gx[yi * w + xi] * nx + gy[yi * w + xi] * ny);
    };
    const near = (X: number, Y: number) =>
      Math.min(EDGE_CAP, Math.max(at(X - nx, Y - ny), at(X, Y), at(X + nx, Y + ny)));
    const map = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const X = x + x0;
        const Y = y + y0;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const sides = near(X - SIDE_GAP * nx, Y - SIDE_GAP * ny) + near(X + SIDE_GAP * nx, Y + SIDE_GAP * ny);
        map[y * W + x] = near(X, Y) - (SIDE_WEIGHT * sides) / 2;
      }
    }
    return { map, points: Int32Array.from(points) };
  });
  const scoreAt = (dx: number, dy: number): number => {
    const move = dy * W + dx;
    let sum = 0;
    for (const { map, points } of layers) for (let i = 0; i < points.length; i++) sum += map[points[i] + move];
    return sum / total / EDGE_CAP - (penalty * Math.hypot(dx, dy)) / 100;
  };

  const half = Math.floor(R / COARSE_STEP);
  const n = 2 * half + 1;
  const grid = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) grid[j * n + i] = scoreAt((i - half) * COARSE_STEP, (j - half) * COARSE_STEP);
  const isPeak = (i: number, j: number): boolean => {
    for (let b = Math.max(0, j - 3); b <= Math.min(n - 1, j + 3); b++) {
      for (let a = Math.max(0, i - 3); a <= Math.min(n - 1, i + 3); a++) if (grid[b * n + a] > grid[j * n + i]) return false;
    }
    return true;
  };
  const peaks: Candidate[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (isPeak(i, j)) peaks.push({ pos: [(i - half) * COARSE_STEP, (j - half) * COARSE_STEP], score: grid[j * n + i] });
    }
  }
  peaks.sort((a, b) => b.score - a.score);
  const refined = peaks.slice(0, MAX_CANDIDATES).map(({ pos: [cx, cy], score }) => {
    let best: Candidate = { pos: [cx, cy], score };
    for (let dy = cy - COARSE_STEP; dy <= cy + COARSE_STEP; dy++) {
      for (let dx = cx - COARSE_STEP; dx <= cx + COARSE_STEP; dx++) {
        const s = scoreAt(dx, dy);
        if (s > best.score) best = { pos: [dx, dy], score: s };
      }
    }
    return best;
  });
  return [...refined, { pos: [0, 0] as Pt, score: scoreAt(0, 0) }].sort((a, b) => b.score - a.score);
}

/** 고리 a의 안쪽 중 고리 b와 겹치는 비율(0~1). 4px 간격의 점으로 어림한다. */
function overlapShare(a: Pt[], b: Pt[]): number {
  const xs = a.map((p) => p[0]);
  const ys = a.map((p) => p[1]);
  let inside = 0;
  let both = 0;
  for (let y = Math.min(...ys) + 2; y < Math.max(...ys); y += 4) {
    for (let x = Math.min(...xs) + 2; x < Math.max(...xs); x += 4) {
      if (!pointInRing([x, y], a)) continue;
      inside++;
      if (pointInRing([x, y], b)) both++;
    }
  }
  return inside ? both / inside : 0;
}

interface Movable { item: AlignItem; center: Pt; candidates: Candidate[]; chosen: Candidate }

/** 후보 pos가 가까운 동들이 밀린 방향과 얼마나 맞는지(0~1). 거의 안 밀린 이웃은 방향을 알려 주지 못하므로 뺀다. */
function neighborSupport(me: Movable, pos: Pt, all: Movable[]): number {
  let sum = 0;
  let weight = 0;
  for (const o of all) {
    if (o === me) continue;
    const [ux, uy] = o.chosen.pos;
    const len = Math.hypot(ux, uy);
    if (len < 8) continue;
    const far = Math.hypot(o.center[0] - me.center[0], o.center[1] - me.center[1]) / NEIGHBOR_SIGMA;
    const wgt = Math.exp((-far * far) / 2) * Math.max(0, o.chosen.score);
    const along = (pos[0] * ux + pos[1] * uy) / len;
    const across = (pos[0] * uy - pos[1] * ux) / len;
    // 이웃과 높이가 달라 밀린 거리는 다를 수 있으니 주로 방향을 본다. 반대쪽으로 간 만큼은 벗어난 것으로 친다.
    const off = Math.hypot(across, Math.min(0, along)) / Math.max(DIRECTION_SIGMA, DIRECTION_SLOPE * Math.hypot(pos[0], pos[1]));
    // 거의 안 움직인 후보는 어느 방향과도 어긋나지 않으므로 절반만 인정한다. 그러지 않으면 고층 동이 옆벽 아래에 머문다.
    const reach = 0.5 + 0.5 * Math.min(1, Math.max(0, along) / (0.6 * len));
    sum += wgt * reach * Math.exp((-off * off) / 2);
    weight += wgt;
  }
  return weight > 0 ? sum / weight : 0;
}

/** 이웃과 방향이 맞는 후보로 바꿔 가며, 더 바뀌지 않을 때까지 되풀이한다. */
function settle(all: Movable[]): void {
  for (let round = 0; round < NEIGHBOR_ROUNDS; round++) {
    const next = all.map((m) => {
      let best = m.chosen;
      let bestValue = -Infinity;
      for (const c of m.candidates) {
        const v = c.score + NEIGHBOR_WEIGHT * neighborSupport(m, c.pos, all);
        if (v > bestValue) {
          bestValue = v;
          best = c;
        }
      }
      return best;
    });
    const changed = all.some((m, i) => m.chosen !== next[i]);
    all.forEach((m, i) => { m.chosen = next[i]; });
    if (!changed) return;
  }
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

export interface AlignResult {
  /** 동마다 윤곽을 옮길 픽셀 양 [dx, dy]. 옮기지 않는 동은 [0,0]. */
  offsets: Record<string, Pt>;
  /** 옮긴 자리에서 잰 테두리 보임 비율(0~1). 아주 작은 윤곽은 재지 않아 없다. */
  edgeCoverage: Record<string, number>;
  /** 테두리가 거의 보이지 않아 영상에서 건물을 확인할 수 없는 동. */
  notVisibleIds: string[];
  /** 테두리가 일부만 보여 사람이 확인해야 하는 동. */
  uncertainIds: string[];
}

/** 윤곽 자동 맞춤과, 영상에서 건물이 보이는지 확인. */
export function autoAlign(img: RgbImage, items: AlignItem[], opts: AlignOptions = {}): AlignResult {
  const R = opts.maxShift ?? 180;
  const minPer = opts.minPerimeterPx ?? 250;
  const out: Record<string, Pt> = {};
  const field = buildField(img);

  const movable: Movable[] = [];
  for (const item of items) {
    out[item.id] = [0, 0];
    const r = item.ringPx;
    if (r.length < 3 || perimeter(r) < minPer) continue;
    const xs = r.map((p) => p[0]);
    const ys = r.map((p) => p[1]);
    const candidates = findCandidates(r, field, R);
    movable.push({
      item, candidates, chosen: candidates[0],
      center: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2],
    });
  }
  settle(movable);
  // 점수가 높은 동부터 자리를 정한다. 원래 떨어져 있던 두 동이 같은 옥상에 놓이면 점수가 낮은 쪽은 옮기지 않는다.
  // (영상에 없는 건물의 윤곽이 옆 동 옥상에 붙는 일을 막는다)
  const placed: Array<{ from: Pt[]; to: Pt[] }> = [];
  for (const { item, candidates, chosen } of [...movable].sort((a, b) => b.chosen.score - a.chosen.score)) {
    const zero = candidates.find((c) => c.pos[0] === 0 && c.pos[1] === 0)!;
    // 옮긴 자리에서 테두리가 원래 자리보다 덜 보이면 옮기지 않는다.
    const moved = shift(item.ringPx, chosen.pos);
    if (placed.some((o) => overlapShare(moved, o.to) > SAME_ROOF_SHARE && overlapShare(item.ringPx, o.from) <= SAME_ROOF_SHARE)) continue;
    if (
      chosen.score >= ACCEPT_SCORE && chosen.score - zero.score >= ACCEPT_GAIN &&
      edgeCoverage(moved, field) >= edgeCoverage(item.ringPx, field) - COVERAGE_DROP_TOLERANCE
    ) {
      out[item.id] = chosen.pos;
      placed.push({ from: item.ringPx, to: moved });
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
  return { offsets: out, edgeCoverage: coverage, notVisibleIds, uncertainIds };
}
