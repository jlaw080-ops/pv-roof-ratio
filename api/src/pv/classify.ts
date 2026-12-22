export interface RgbImage {
  width: number;
  height: number;
  data: Uint8Array; // RGB, 픽셀당 3바이트
}

export interface PvParams {
  blueMinusRed: number;
  greenMinusRed: number;
  brightnessMin: number;
  brightnessMax: number;
  minBlobM2: number;
  shadowBrightnessMax: number;
}

export const DEFAULT_PARAMS: PvParams = {
  blueMinusRed: 8,
  greenMinusRed: 8,
  // 모듈 칸은 R+G+B 약 210~310이고 칸 사이 격자선은 더 어둡다(수색로 300 영상). 210이면 어두운 칸이 대거 빠져 180으로 낮췄다.
  brightnessMin: 180,
  brightnessMax: 420,
  minBlobM2: 8, // 모듈 약 4장. 더 작은 덩어리는 옥상 가장자리 그늘 등 오검출이 대부분이었다.
  shadowBrightnessMax: 190,
};

/** 민감도 s(−5~5)만큼 기본값을 조정한다. s가 클수록 더 많이 잡는다. */
export function paramsFromSensitivity(s: number): PvParams {
  const k = Math.min(5, Math.max(-5, Math.round(s)));
  return {
    ...DEFAULT_PARAMS,
    blueMinusRed: DEFAULT_PARAMS.blueMinusRed - k,
    greenMinusRed: DEFAULT_PARAMS.greenMinusRed - k,
    brightnessMin: DEFAULT_PARAMS.brightnessMin - 8 * k,
    brightnessMax: DEFAULT_PARAMS.brightnessMax + 8 * k,
  };
}

/** 모듈 픽셀이면 1, 아니면 0. */
export function classifyModules(img: RgbImage, p: PvParams): Uint8Array {
  const n = img.width * img.height;
  const out = new Uint8Array(n);
  const d = img.data;
  for (let i = 0; i < n; i++) {
    const r = d[3 * i];
    const g = d[3 * i + 1];
    const b = d[3 * i + 2];
    const sum = r + g + b;
    if (b - r > p.blueMinusRed && g - r > p.greenMinusRed && sum > p.brightnessMin && sum < p.brightnessMax) {
      out[i] = 1;
    }
  }
  return out;
}

/** 그림자 픽셀(밝기가 shadowBrightnessMax 미만)이면 1. */
export function shadowMask(img: RgbImage, p: PvParams): Uint8Array {
  const n = img.width * img.height;
  const out = new Uint8Array(n);
  const d = img.data;
  for (let i = 0; i < n; i++) {
    if (d[3 * i] + d[3 * i + 1] + d[3 * i + 2] < p.shadowBrightnessMax) out[i] = 1;
  }
  return out;
}
