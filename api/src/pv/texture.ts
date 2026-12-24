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

/**
 * 모듈 격자선이 없는 면 지우기.
 *
 * 태양광 모듈은 테두리와 줄 사이 틈이 "양옆보다 밝은 가는 선"으로 촘촘히 보인다. 난간·승강기탑 그늘은
 * 색과 밝기 변화 폭이 비슷해도 가는 선이 드물다. 판정된 픽셀마다 주변 창 안의 판정 픽셀 중 선 픽셀의
 * 비율을 구해 minLineFrac보다 낮으면 지운다.
 *
 * contrast를 15로 올리면 수색로 300의 격자선이 흐린 짙은 패널 6곳이 통째로 지워졌다. 8에서는 모두 남는다.
 */
export interface GridOptions {
  /** 양옆보다 이만큼(0~255 밝기) 넘게 밝아야 선으로 본다. */
  contrast?: number;
  /** 비율을 재는 창의 한 변(m). */
  windowM?: number;
  minLineFrac?: number;
}

export function removeGridless(mask: Uint8Array, img: RgbImage, mPerPx: number, opts: GridOptions = {}): Uint8Array {
  const contrast = 3 * (opts.contrast ?? 8);
  const r = Math.max(1, Math.round((opts.windowM ?? 5) / mPerPx / 2));
  const minFrac = opts.minLineFrac ?? 0.16;
  const { width: w, height: h, data } = img;
  // 선 폭은 0.2~0.4m쯤이라, 0.5m와 0.75m 떨어진 양옆과 견준다.
  const gaps = [...new Set([0.5, 0.75].map((m) => Math.max(1, Math.round(m / mPerPx))))];
  const lum = (i: number) => data[3 * i] + data[3 * i + 1] + data[3 * i + 2];
  const isLine = (x: number, y: number): boolean => {
    const i = y * w + x;
    const min = lum(i) - contrast;
    return gaps.some((d) =>
      (x >= d && x + d < w && lum(i - d) < min && lum(i + d) < min)
      || (y >= d && y + d < h && lum(i - d * w) < min && lum(i + d * w) < min));
  };
  // 누적합: 창 안의 판정 픽셀 수와 선 픽셀 수를 한 번에 센다.
  const W1 = w + 1;
  const count = new Int32Array(W1 * (h + 1));
  const lines = new Int32Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowCount = 0;
    let rowLines = 0;
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        rowCount++;
        if (isLine(x, y)) rowLines++;
      }
      const j = (y + 1) * W1 + x + 1;
      count[j] = count[j - W1] + rowCount;
      lines[j] = lines[j - W1] + rowLines;
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const top = Math.max(0, y - r) * W1;
    const bottom = Math.min(h, y + r + 1) * W1;
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const inWindow = (s: Int32Array) => s[bottom + x1] - s[top + x1] - s[bottom + x0] + s[top + x0];
      if (inWindow(lines) >= minFrac * inWindow(count)) out[y * w + x] = 1;
    }
  }
  return out;
}

/**
 * 녹색 방수 옥상 지우기.
 *
 * 녹색 방수 옥상은 어두우면 모듈 색 기준을 통과하지만 초록이 파랑보다 뚜렷하게 강하다.
 * 판정된 픽셀의 (초록 − 파랑)은 태양광이 있는 5개 단지에서 가운뎃값 2~5(90%가 12 이하)였고,
 * 양재대로 1300의 녹색 옥상 9곳은 가운뎃값 12~16이었다. 픽셀 하나는 영상 압축 때문에 흔들리므로 주변 평균으로 본다.
 */
export interface GreenOptions {
  /** 주변 판정 픽셀의 (초록 − 파랑) 평균이 이보다 크면 지운다. */
  maxGreenMinusBlue?: number;
  /** 평균을 내는 창의 한 변(m). */
  windowM?: number;
}

export function removeGreenRoof(mask: Uint8Array, img: RgbImage, mPerPx: number, opts: GreenOptions = {}): Uint8Array {
  const max = opts.maxGreenMinusBlue ?? 9;
  const r = Math.max(1, Math.round((opts.windowM ?? 3) / mPerPx / 2));
  const { width: w, height: h, data } = img;
  const W1 = w + 1;
  const count = new Int32Array(W1 * (h + 1));
  const green = new Int32Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowCount = 0;
    let rowGreen = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i]) {
        rowCount++;
        rowGreen += data[3 * i + 1] - data[3 * i + 2];
      }
      const j = (y + 1) * W1 + x + 1;
      count[j] = count[j - W1] + rowCount;
      green[j] = green[j - W1] + rowGreen;
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const top = Math.max(0, y - r) * W1;
    const bottom = Math.min(h, y + r + 1) * W1;
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const inWindow = (s: Int32Array) => s[bottom + x1] - s[top + x1] - s[bottom + x0] + s[top + x0];
      if (inWindow(green) <= max * inWindow(count)) out[y * w + x] = 1;
    }
  }
  return out;
}
