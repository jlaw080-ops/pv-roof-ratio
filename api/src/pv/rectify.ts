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

/** 행·열의 모듈 밀도가 최댓값의 이 비율 이상인 구간만 어레이 직사각형으로 본다. */
export const DENSE_FRAC = 0.4;

/**
 * 어레이 덩어리마다 '실제 모듈 픽셀이 촘촘한' 직사각형 하나로 바꾼다.
 * 1) 덩어리의 가장 작은 기울어진 직사각형으로 방향을 정한다.
 * 2) 그 방향으로 모듈 픽셀을 투영해, 열(긴 변 방향)마다·행마다 모듈 수를 센다.
 * 3) 최댓값의 DENSE_FRAC 이상인 가장 긴 연속 구간을 직사각형의 범위로 삼는다.
 * 그래서 메운 틈 바깥의 테두리(난간·옥상 가장자리)와 덩어리에 붙은 돌기는 빠진다.
 * 돌려준 module은 그 직사각형 안의 모듈 픽셀만 남긴다.
 */
export function fitArrayRects(array: Uint8Array, module: Uint8Array, w: number, h: number, minPx = 4): { array: Uint8Array; module: Uint8Array } {
  const outA = new Uint8Array(array.length);
  const outM = new Uint8Array(array.length);
  const seen = new Uint8Array(array.length);
  const stack: number[] = [];
  const comp: number[] = [];
  const rects: Array<{ px: number[]; split: boolean }> = [];
  for (let s = 0; s < array.length; s++) {
    if (!array[s] || seen[s]) continue;
    comp.length = 0;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      comp.push(i);
      const x = i % w, y = (i - x) / w;
      if (x > 0 && array[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
      if (x < w - 1 && array[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && array[i - w] && !seen[i - w]) { seen[i - w] = 1; stack.push(i - w); }
      if (y < h - 1 && array[i + w] && !seen[i + w]) { seen[i + w] = 1; stack.push(i + w); }
    }
    const mods = comp.filter((i) => module[i]);
    if (comp.length < minPx || mods.length < minPx) continue;
    const { angle } = minAreaRectAngle(comp, w);
    const single = denseRect(mods, angle, w, h);
    const inSingle = new Set(single);
    const covered = mods.reduce((n, i) => n + (inSingle.has(i) ? 1 : 0), 0);
    // 직사각형 하나가 모듈 대부분을 담으면 그대로 쓴다. 어레이 여러 개가 가는 틈으로 이어진 ㄷ자 덩어리는
    // 하나만 남기면 나머지 어레이를 통째로 잃으므로 여러 직사각형으로 나눈다(양재대로 1300의 104동: 425㎡ 중 105㎡만 남았다).
    const filled = comp.reduce((n, i) => n + (inSingle.has(i) ? 1 : 0), 0);
    const oneIsEnough = covered >= SINGLE_RECT_MIN_COVER * mods.length && filled >= SINGLE_RECT_MIN_FILL * single.length;
    const pieces = oneIsEnough ? [single] : splitRects(comp, w, h, minPx);
    for (const px of pieces) if (px.length > 0) rects.push({ px, split: pieces.length > 1 });
  }
  // 큰 직사각형부터 칠한다. 더 큰 직사각형에 닿거나 겹치는 작은 직사각형(그 30% 미만)은
  // 어레이 옆에 붙은 난간·옆벽 조각이라 버린다(테두리에 튀어나온 부분이 생기지 않게).
  rects.sort((a, b) => b.px.length - a.px.length);
  const label = new Int32Array(array.length);
  const sizes: number[] = [];
  rects.forEach(({ px, split }, k) => {
    let touch = 0;
    for (const i of px) {
      const x = i % w;
      for (const j of [i, i - 1, i + 1, i - w, i + w]) {
        if (j < 0 || j >= label.length || (j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue;
        const l = label[j]!;
        if (l && sizes[l - 1]! > touch) touch = sizes[l - 1]!;
      }
    }
    sizes.push(px.length);
    // 한 덩어리를 나눈 조각은 웬만큼 크면 실제 어레이다(헬기장 양옆의 작은 어레이가 앞쪽 큰 어레이에 닿아 있다).
    const keep = split && px.length >= SPLIT_KEEP_BLOBS * minPx;
    if (!keep && touch > 0 && px.length < SIDE_PIECE_FRAC * touch) return;
    for (const i of px) {
      if (!label[i]) label[i] = k + 1;
      outA[i] = 1;
      if (module[i]) outM[i] = 1;
    }
  });
  return { array: outA, module: outM };
}

/** 큰 어레이에 붙은 직사각형이 그 넓이의 이 비율보다 작으면 버린다. */
export const SIDE_PIECE_FRAC = 0.3;

/** 값들을 1픽셀 칸으로 세어, 최댓값의 DENSE_FRAC 이상인 가장 긴(모듈이 가장 많은) 연속 구간 [a, b]. */
function denseRange(vals: number[], lo: number, hi: number): [number, number] {
  const n = Math.max(1, Math.ceil(hi - lo) + 1);
  const hist = new Float64Array(n);
  for (const v of vals) hist[Math.min(n - 1, Math.max(0, Math.floor(v - lo)))]++;
  // 최댓값은 이웃 칸과 고르게 한 값으로(격자선 때문에 한 칸씩 빈 열이 최댓값을 흔들지 않게).
  let max = 0;
  for (let k = 0; k < n; k++) {
    let s = 0, m = 0;
    for (let d = -1; d <= 1; d++) if (k + d >= 0 && k + d < n) { s += hist[k + d]!; m++; }
    if (s / m > max) max = s / m;
  }
  const th = max * DENSE_FRAC;
  // 기준 이상인 칸들을 잇되, 기준 미만 칸이 MAX_GAP개 이하로 끼어 있으면(격자선) 한 구간으로 본다.
  const MAX_GAP = 2;
  let best: [number, number] = [0, n - 1], bestSum = -1;
  for (let k = 0; k < n;) {
    if (hist[k]! < th) { k++; continue; }
    let j = k, last = k, sum = 0, gap = 0;
    while (j < n) {
      if (hist[j]! >= th) { last = j; gap = 0; } else if (++gap > MAX_GAP) break;
      sum += hist[j]!;
      j++;
    }
    if (sum > bestSum) { bestSum = sum; best = [k, last]; }
    k = last + 1;
  }
  return [lo + best[0], lo + best[1]];
}

function minAreaRectAngle(idx: number[], w: number): { angle: number } {
  let bestA = 0, best = Infinity;
  for (let deg = 0; deg < 90; deg++) {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const i of idx) {
      const x = (i % w) + 0.5, y = Math.floor(i / w) + 0.5;
      const u = x * c + y * s, v = -x * s + y * c;
      if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area < best) { best = area; bestA = a; }
  }
  return { angle: bestA };
}

/** 직사각형 하나가 덩어리의 모듈을 이 비율 이상 담으면 나누지 않는다. */
export const SINGLE_RECT_MIN_COVER = 0.8;
/** 직사각형 안이 이 비율 이상 어레이로 차 있지 않으면(가운데 헬기장을 덮는 등) 나눈다. */
export const SINGLE_RECT_MIN_FILL = 0.8;
/** 덩어리를 나눌 때, 직사각형에 든 빈 칸 하나는 채워진 칸 이만큼을 깎는다. 크면 틈을 덜 덮는다. */
const EMPTY_COST = 2;
const MAX_SPLIT = 8;
/** 나눈 직사각형의 최소 폭(px). 이보다 가늘면 난간·이음새 조각이다. */
const SPLIT_MIN_SIDE_PX = 7;
/** 나누기 계산에 쓰는 격자의 짧은 변 최대 칸 수. 큰 덩어리는 성기게 본다. */
const SPLIT_MAX_CELLS = 200;
/** 방향을 고를 때 쓰는 성긴 격자의 짧은 변 칸 수와 각도 간격(도). */
const SPLIT_COARSE_CELLS = 50;
const SPLIT_ANGLE_STEP = 2;
/** 나눈 조각이 최소 덩어리의 이 배수보다 크면 큰 어레이에 닿아 있어도 남긴다. */
const SPLIT_KEEP_BLOBS = 3;

/** 모듈이 촘촘한 직사각형 하나의 픽셀들. */
function denseRect(mods: number[], angle: number, w: number, h: number): number[] {
  const c = Math.cos(angle), sn = Math.sin(angle);
  const U: number[] = [], V: number[] = [];
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const i of mods) {
    const x = (i % w) + 0.5, y = Math.floor(i / w) + 0.5;
    const u = x * c + y * sn, v = -x * sn + y * c;
    U.push(u); V.push(v);
    if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
  }
  const [ua, ub] = denseRange(U, u0, u1);
  // 행 밀도는 고른 열 구간 안의 모듈로만 센다(돌기가 행 범위를 넓히지 않게).
  const Vin = V.filter((_, k) => U[k]! >= ua && U[k]! <= ub);
  const [va, vb] = denseRange(Vin, v0, v1);
  if (ub - ua < 1 || vb - va < 1) return [];
  return rectPixels(angle, ua - 0.5, ub + 0.5, va - 0.5, vb + 0.5, w, h);
}

function rectPixels(angle: number, ua: number, ub: number, va: number, vb: number, w: number, h: number): number[] {
  const c = Math.cos(angle), sn = Math.sin(angle);
  const toXY = (u: number, v: number): Pt => [u * c - v * sn, u * sn + v * c];
  const r = rasterizePolygon([toXY(ua, va), toXY(ub, va), toXY(ub, vb), toXY(ua, vb)], w, h);
  const px: number[] = [];
  for (let i = 0; i < r.length; i++) if (r[i]) px.push(i);
  return px;
}

/** 덩어리를 angle만큼 돌린 격자. 칸 점수는 덩어리 안이면 1, 밖이면 −EMPTY_COST. */
function rotatedGrid(comp: number[], inComp: Set<number>, angle: number, w: number, maxCells: number) {
  const c = Math.cos(angle), sn = Math.sin(angle);
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const i of comp) {
    const x = (i % w) + 0.5, y = Math.floor(i / w) + 0.5;
    const u = x * c + y * sn, v = -x * sn + y * c;
    if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
  }
  const step = Math.max(1, Math.min(u1 - u0, v1 - v0) / maxCells);
  const cols = Math.ceil((u1 - u0) / step) + 1, rows = Math.ceil((v1 - v0) / step) + 1;
  const score = new Float64Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const u = u0 + k * step, v = v0 + r * step;
      const x = Math.floor(u * c - v * sn), y = Math.floor(u * sn + v * c);
      score[r * cols + k] = x >= 0 && x < w && y >= 0 && inComp.has(y * w + x) ? 1 : -EMPTY_COST;
    }
  }
  return { score, cols, rows, step, u0, v0 };
}

type CellRect = [number, number, number, number];

/** 가장 큰 직사각형 하나를 찾고, 다시 고르지 않도록 그 자리를 비운다. */
function takeRect(score: Float64Array, cols: number, rows: number): { rect: CellRect; filled: number; value: number } {
  const rect = bestRect(score, cols, rows);
  const [ka, kb, ra, rb] = rect;
  let filled = 0, value = 0;
  for (let r = ra; r <= rb; r++) {
    for (let k = ka; k <= kb; k++) {
      const s = score[r * cols + k]!;
      if (s > 0) filled++;
      value += s;
      score[r * cols + k] = -EMPTY_COST;
    }
  }
  return { rect, filled, value };
}

/**
 * 덩어리를 여러 직사각형으로 나눈다. 돌린 격자에서 "채워진 칸 − EMPTY_COST × 빈 칸"이 가장 큰 직사각형을 하나씩 떼어 낸다.
 * ㄷ자 덩어리는 감싸는 직사각형의 방향이 비스듬해질 수 있어, 성긴 격자로 큰 직사각형 3개가 가장 잘 들어맞는 방향을 먼저 고른다.
 */
function splitRects(comp: number[], w: number, h: number, minPx: number): number[][] {
  const inComp = new Set(comp);
  let angle = 0, best = -Infinity;
  for (let deg = 0; deg < 90; deg += SPLIT_ANGLE_STEP) {
    const a = (deg * Math.PI) / 180;
    const g = rotatedGrid(comp, inComp, a, w, SPLIT_COARSE_CELLS);
    let value = 0;
    for (let n = 0; n < 3; n++) value += Math.max(0, takeRect(g.score, g.cols, g.rows).value);
    value *= g.step * g.step;
    if (value > best) { best = value; angle = a; }
  }
  const { score, cols, rows, step, u0, v0 } = rotatedGrid(comp, inComp, angle, w, SPLIT_MAX_CELLS);
  const out: number[][] = [];
  for (let n = 0; n < MAX_SPLIT; n++) {
    const { rect: [ka, kb, ra, rb], filled } = takeRect(score, cols, rows);
    if (filled * step * step < minPx) break;
    if (Math.min(kb - ka + 1, rb - ra + 1) * step < SPLIT_MIN_SIDE_PX) continue;
    out.push(rectPixels(angle, u0 + (ka - 0.5) * step, u0 + (kb + 0.5) * step, v0 + (ra - 0.5) * step, v0 + (rb + 0.5) * step, w, h));
  }
  return out;
}

/** 칸 점수의 합이 가장 큰 직사각형 [열 시작, 열 끝, 행 시작, 행 끝]. 짧은 쪽을 두 겹으로 훑어 계산을 줄인다. */
function bestRect(score: Float64Array, cols: number, rows: number): CellRect {
  const byRow = rows <= cols;
  const outer = byRow ? rows : cols, inner = byRow ? cols : rows;
  const at = (o: number, i: number) => (byRow ? score[o * cols + i]! : score[i * cols + o]!);
  let best = -Infinity, o0 = 0, o1 = 0, i0 = 0, i1 = 0;
  const sum = new Float64Array(inner);
  for (let a = 0; a < outer; a++) {
    sum.fill(0);
    for (let b = a; b < outer; b++) {
      let run = 0, start = 0;
      for (let i = 0; i < inner; i++) {
        sum[i] += at(b, i);
        if (run <= 0) { run = 0; start = i; }
        run += sum[i]!;
        if (run > best) { best = run; o0 = a; o1 = b; i0 = start; i1 = i; }
      }
    }
  }
  return byRow ? [i0, i1, o0, o1] : [o0, o1, i0, i1];
}
