import type { Pt } from './types';

/** 꼭짓점 평균(동 이름을 놓을 자리). */
export function centroid(pts: Pt[]): Pt {
  let sx = 0;
  let sy = 0;
  for (const [x, y] of pts) { sx += x; sy += y; }
  const n = Math.max(1, pts.length);
  return [sx / n, sy / n];
}

/** SVG polygon/polyline의 points 속성. dx, dy만큼 옮겨 쓴다. */
export const pointsAttr = (pts: Pt[], dx = 0, dy = 0): string => pts.map(([x, y]) => `${x + dx},${y + dy}`).join(' ');
