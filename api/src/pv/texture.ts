import type { RgbImage } from './classify.js';

/**
 * 무늬 없는 평평한 면 지우기.
 *
 * 태양광 모듈은 모듈 테두리와 줄 사이 틈 때문에 가까이에서 밝기가 촘촘히 바뀐다.
 * 짙은 청회색 방수 지붕처럼 색은 비슷해도 평평한 면은 밝기 변화가 거의 없다.
 * 판정된 모듈 픽셀을 cell×cell 칸으로 나눠, 칸 안 모듈 픽셀 중 "주변 5×5의 밝기 표준편차가
 * stdMin 이상"인 픽셀 비율이 minTexturedFrac보다 낮으면 그 칸의 모듈 픽셀을 지운다.
 *
 * 올림픽로 393 영상: 실제 태양광은 무늬 있는 픽셀 비율 0.83~0.99, 태양광이 없는
 * 짙은 지붕(건물 334)은 0.19였다.
 */
export interface FlatOptions {
  cell?: number;
  stdMin?: number;
  minTexturedFrac?: number;
}

/** 각 픽셀 주변 (2r+1)×(2r+1) 창의 밝기 표준편차. 가장자리는 창을 영상 안으로 자른다. */
export function localStd(img: RgbImage, r = 2): Float32Array {
  const { width: w, height: h, data } = img;
  const W1 = w + 1;
  const s = new Float64Array(W1 * (h + 1));
  const ss = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0;
    let rss = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const l = (data[3 * i] + data[3 * i + 1] + data[3 * i + 2]) / 3;
      rs += l;
      rss += l * l;
      s[(y + 1) * W1 + x + 1] = s[y * W1 + x + 1] + rs;
      ss[(y + 1) * W1 + x + 1] = ss[y * W1 + x + 1] + rss;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const n = (y1 - y0) * (x1 - x0);
      const sum = s[y1 * W1 + x1] - s[y0 * W1 + x1] - s[y1 * W1 + x0] + s[y0 * W1 + x0];
      const sq = ss[y1 * W1 + x1] - ss[y0 * W1 + x1] - ss[y1 * W1 + x0] + ss[y0 * W1 + x0];
      const m = sum / n;
      out[y * w + x] = Math.sqrt(Math.max(0, sq / n - m * m));
    }
  }
  return out;
}

export function removeFlatRegions(mask: Uint8Array, img: RgbImage, opts: FlatOptions = {}): Uint8Array {
  const cell = opts.cell ?? 16;
  const stdMin = opts.stdMin ?? 8;
  const minFrac = opts.minTexturedFrac ?? 0.35;
  const { width: w, height: h } = img;
  const std = localStd(img);
  const out = Uint8Array.from(mask);
  for (let cy = 0; cy < h; cy += cell) {
    for (let cx = 0; cx < w; cx += cell) {
      const yEnd = Math.min(h, cy + cell);
      const xEnd = Math.min(w, cx + cell);
      let n = 0;
      let textured = 0;
      for (let y = cy; y < yEnd; y++) {
        for (let x = cx; x < xEnd; x++) {
          const i = y * w + x;
          if (!mask[i]) continue;
          n++;
          if (std[i] >= stdMin) textured++;
        }
      }
      if (n === 0 || textured >= minFrac * n) continue;
      for (let y = cy; y < yEnd; y++) for (let x = cx; x < xEnd; x++) out[y * w + x] = 0;
    }
  }
  return out;
}
