import type { Pt } from '../geo/tile-math.js';

/**
 * 픽셀 마스크를 동별 바깥 테두리 다각형으로 바꾼다.
 * owner[i]는 픽셀 i가 속한 동의 번호(1부터, 0은 비어 있음). 같은 번호끼리만 한 덩어리로 본다.
 * 돌려주는 꼭짓점은 픽셀 모서리 좌표(픽셀 (x,y)는 [x,x+1]×[y,y+1])이고, 구멍 테두리는 뺀다.
 */
export function ownerOutlines(owner: Int32Array, w: number, h: number, tolerancePx = 0.75): Map<number, Pt[][]> {
  const W1 = w + 1;
  const sx: number[] = [], sy: number[] = [], ex: number[] = [], ey: number[] = [], eo: number[] = [];
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : owner[y * w + x]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = owner[y * w + x];
      if (!o) continue;
      // 화면 좌표(y 아래쪽)에서 시계 방향으로 돈다: 바깥 테두리는 넓이 부호가 +, 구멍은 -.
      if (at(x, y - 1) !== o) push(x, y, x + 1, y, o);
      if (at(x + 1, y) !== o) push(x + 1, y, x + 1, y + 1, o);
      if (at(x, y + 1) !== o) push(x + 1, y + 1, x, y + 1, o);
      if (at(x - 1, y) !== o) push(x, y + 1, x, y, o);
    }
  }
  function push(a: number, b: number, c: number, d: number, o: number) {
    sx.push(a); sy.push(b); ex.push(c); ey.push(d); eo.push(o);
  }

  const keyOf = (o: number, x: number, y: number) => o * W1 * (h + 1) + y * W1 + x;
  const byStart = new Map<number, number[]>();
  for (let i = 0; i < sx.length; i++) {
    const k = keyOf(eo[i], sx[i], sy[i]);
    const list = byStart.get(k);
    if (list) list.push(i);
    else byStart.set(k, [i]);
  }
  const used = new Uint8Array(sx.length);
  const out = new Map<number, Pt[][]>();
  for (let start = 0; start < sx.length; start++) {
    if (used[start]) continue;
    const o = eo[start];
    const pts: Pt[] = [[sx[start], sy[start]]];
    let cur = start;
    for (;;) {
      used[cur] = 1;
      const x = ex[cur], y = ey[cur];
      if (x === sx[start] && y === sy[start]) break;
      pts.push([x, y]);
      const next = byStart.get(keyOf(o, x, y))?.find((i) => !used[i]);
      if (next === undefined) break;
      cur = next;
    }
    if (pts.length < 4 || signedArea(pts) <= 0) continue;
    const ring = simplifyRing(dropCollinear(pts), tolerancePx);
    if (ring.length < 3) continue;
    const list = out.get(o);
    if (list) list.push(ring);
    else out.set(o, [ring]);
  }
  return out;
}

export function signedArea(pts: Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

function dropCollinear(pts: Pt[]): Pt[] {
  const n = pts.length;
  return pts.filter((p, i) => {
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
  });
}

/** 닫힌 다각형을 더글러스-포이커 방식으로 줄인다. */
export function simplifyRing(pts: Pt[], tol: number): Pt[] {
  if (pts.length <= 4 || tol <= 0) return pts;
  let far = 0, best = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > best) { best = d; far = i; }
  }
  const a = simplifyLine(pts.slice(0, far + 1), tol);
  const b = simplifyLine([...pts.slice(far), pts[0]], tol);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

function simplifyLine(pts: Pt[], tol: number): Pt[] {
  if (pts.length <= 2) return pts;
  const [x1, y1] = pts[0];
  const [x2, y2] = pts[pts.length - 1];
  const len = Math.hypot(x2 - x1, y2 - y1);
  let idx = -1, max = -1;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    const d = len === 0 ? Math.hypot(x - x1, y - y1) : Math.abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / len;
    if (d > max) { max = d; idx = i; }
  }
  if (max <= tol) return [pts[0], pts[pts.length - 1]];
  const left = simplifyLine(pts.slice(0, idx + 1), tol);
  const right = simplifyLine(pts.slice(idx), tol);
  return [...left.slice(0, -1), ...right];
}
