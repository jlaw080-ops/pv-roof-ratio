import type { Pt } from './types';

/** 참값 그리기 모드: 주소의 search나 hash에 truth=1이 있을 때. */
export function isTruthMode(search: string, hash: string): boolean {
  return new URLSearchParams(search).get('truth') === '1' || /[?&]truth=1(&|$)/.test(hash);
}

/** 신발끈 공식, 영상 픽셀². */
export function polygonAreaPx(pts: Pt[]): number {
  if (pts.length < 3) return 0;
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

export function polygonAreaM2(pts: Pt[], mPerPx: number): number {
  return polygonAreaPx(pts) * mPerPx * mPerPx;
}
