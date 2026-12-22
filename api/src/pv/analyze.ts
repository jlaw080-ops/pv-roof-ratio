import { rasterizePolygon } from '../geo/polygon.js';
import type { Pt } from '../geo/tile-math.js';
import { classifyModules, shadowMask, type PvParams, type RgbImage } from './classify.js';
import { close, fillHoles, open, open2x2, removeSmallComponents } from './morphology.js';
import { rectifyComponents } from './rectify.js';
import { removeFlatRegions } from './texture.js';

export interface AnalyzeItem {
  id: string; ringPx: Pt[]; denominatorM2: number;
  /** 사람이 직접 그린 어레이(영상 좌표, 이 동의 윤곽 이동을 반영한 자리). 옥상 안쪽만 센다. */
  manualPx?: Pt[][];
  /** 사람이 그린 지우기 영역(같은 좌표). 그 안의 자동 판정 모듈·어레이를 뺀다. 더하기 도형이 우선한다. */
  erasePx?: Pt[][];
  /**
   * 사람이 지정한 '태양광 찾을 범위'. 건물 윤곽이 옛것이거나 어긋났을 때, 윤곽 대신 이 범위 안에서 태양광을 찾는다.
   * 분모에는 넣지 않고, 건물 옥상과 겹치는 곳은 그 동에서 이미 셌으므로 뺀다.
   */
  detect?: boolean;
}
export interface BuildingMetrics {
  id: string; roofAreaM2: number; moduleAreaM2: number; arrayAreaM2: number;
  /** 어레이 외곽 면적 중 직접 그린 도형으로 더해진 부분(자동 판정과 겹치는 곳은 빼고). */
  manualAreaM2: number;
  /** 지우기 영역 때문에 자동 판정 어레이에서 빠진 면적. */
  erasedAreaM2: number;
  ratioModule: number | null; ratioArray: number | null; shadowShare: number | null; lowConfidence: boolean;
}
export interface Totals { denominatorM2: number; moduleAreaM2: number; arrayAreaM2: number; manualAreaM2: number; erasedAreaM2: number;
  /** 찾을 범위에서 찾은 어레이 면적(arrayAreaM2에 이미 들어 있다). */
  detectAreaM2: number;
  ratioModule: number | null; ratioArray: number | null }

/** 어레이로 인정하는 최소 폭(m). */
const ARRAY_MIN_WIDTH_M = 1.6;

export function analyzeBuildings(
  img: RgbImage, items: AnalyzeItem[], mPerPx: number, p: PvParams, autoOff = false,
): { metrics: BuildingMetrics[]; totals: Totals; moduleMask: Uint8Array; arrayMask: Uint8Array; manualMask: Uint8Array; erasedMask: Uint8Array; arrayOwner: Int32Array } {
  const { width: w, height: h } = img;
  // 모듈 칸 사이 어두운 격자선 때문에 판정이 칸 단위로 쪼개지면 뒤의 '가는 띠 지우기'에서 통째로 사라진다.
  // 먼저 3픽셀 닫기로 격자선 틈을 메운다(수색로 300: 이 단계 없이는 대부분의 어레이가 빠졌다).
  const rawPx = classifyModules(img, p);
  const raw = close(rawPx, w, h, 3);
  const minPx = Math.ceil(p.minBlobM2 / (mPerPx * mPerPx));
  // 색은 맞아도 무늬 없는 평평한 면(짙은 청회색 지붕 등)은 태양광이 아니므로 지운다.
  const candidate = removeSmallComponents(removeFlatRegions(open2x2(raw, w, h), img), w, h, minPx);
  // 어레이는 폭이 최소 1.6m쯤 된다. 그보다 가는 띠(난간·옆면 그림자 가장자리)와 어레이에서
  // 삐져나온 돌기를 지운 뒤, 그 안의 모듈 픽셀만 남긴다.
  const k = Math.max(3, 2 * Math.round(ARRAY_MIN_WIDTH_M / mPerPx / 2) + 1);
  const arrayShape = open(fillHoles(close(candidate, w, h, 5), w, h), w, h, k);
  // 모듈 면적(하한)은 메운 틈을 빼고 실제 모듈 색 픽셀만 센다.
  const kept = removeSmallComponents(candidate.map((v, i) => (v && arrayShape[i] ? 1 : 0)), w, h, minPx);
  const moduleAuto = kept.map((v, i) => (v && rawPx[i] ? 1 : 0));
  // 어레이 외곽: 모듈 사이 틈만 메운다(바깥으로 넓히지 않는다: 넓히면 옆 그림자까지 덮는다).
  // 자동 판정 끄기: 모듈·어레이를 모두 비워, 사람이 그린 어레이만 남긴다.
  const module = autoOff ? new Uint8Array(w * h) : moduleAuto;
  // 들쭉날쭉한 가장자리는 덩어리를 감싸는 직사각형으로 고른다(패널 배열은 대개 직사각형).
  const array = autoOff ? module : rectifyComponents(fillHoles(close(module, w, h, 5), w, h), w, h);
  const shadow = shadowMask(img, p);
  const a2 = mPerPx * mPerPx;

  const moduleMask = new Uint8Array(w * h);
  const arrayMask = new Uint8Array(w * h);
  // 어레이 픽셀이 어느 동(items 순번 + 1)의 것인지. 겹쳐 보기용 테두리를 만들 때 쓴다.
  const arrayOwner = new Int32Array(w * h);
  // 직접 그린 도형으로만 더해진 픽셀(자동 판정 어레이에 없는 곳).
  const manualMask = new Uint8Array(w * h);
  // 지우기 영역 때문에 빠진 자동 판정 어레이 픽셀.
  const erasedMask = new Uint8Array(w * h);
  const totals: Totals = { denominatorM2: 0, moduleAreaM2: 0, arrayAreaM2: 0, manualAreaM2: 0, erasedAreaM2: 0, detectAreaM2: 0, ratioModule: null, ratioArray: null };

  // 건물 옥상 픽셀. 찾을 범위가 옥상과 겹치면 그 동에서 이미 셌으므로 범위에서는 빼서 두 번 세지 않는다.
  let claimed: Uint8Array | null = null;
  if (items.some((it) => it.detect)) {
    claimed = new Uint8Array(w * h);
    for (const it of items) {
      if (it.detect || it.denominatorM2 <= 0) continue;
      const r = rasterizePolygon(it.ringPx, w, h);
      for (let i = 0; i < r.length; i++) if (r[i]) claimed[i] = 1;
    }
  }

  const metrics = items.map((it, idx): BuildingMetrics => {
    const roof = rasterizePolygon(it.ringPx, w, h);
    if (it.detect && claimed) for (let i = 0; i < roof.length; i++) if (claimed[i]) roof[i] = 0;
    const manual = unionOf(it.manualPx, w, h);
    const erase = unionOf(it.erasePx, w, h);
    let roofPx = 0, modPx = 0, arrPx = 0, manPx = 0, erPx = 0, shPx = 0;
    for (let i = 0; i < roof.length; i++) {
      if (!roof[i]) continue;
      roofPx++;
      if (shadow[i]) shPx++;
      const erased = erase?.[i] === 1;
      if (module[i] && !erased) modPx++;
      if (array[i] && erased) erPx++;
      if (array[i] && !erased) arrPx++;
      else if (manual?.[i]) { arrPx++; manPx++; }
    }
    const moduleAreaM2 = modPx * a2;
    const arrayAreaM2 = arrPx * a2;
    const manualAreaM2 = manPx * a2;
    const erasedAreaM2 = erPx * a2;
    const base = { id: it.id, roofAreaM2: roofPx * a2, moduleAreaM2, arrayAreaM2, manualAreaM2, erasedAreaM2 };
    if (it.detect) {
      for (let i = 0; i < roof.length; i++) {
        if (!roof[i]) continue;
        const erased = erase?.[i] === 1;
        if (module[i] && !erased) moduleMask[i] = 1;
        if (array[i] && !erased) { arrayMask[i] = 1; arrayOwner[i] = idx + 1; }
        else if (manual?.[i]) manualMask[i] = 1;
        else if (array[i] && erased) erasedMask[i] = 1;
      }
      totals.moduleAreaM2 += moduleAreaM2;
      totals.arrayAreaM2 += arrayAreaM2;
      totals.manualAreaM2 += manualAreaM2;
      totals.erasedAreaM2 += erasedAreaM2;
      totals.detectAreaM2 += arrayAreaM2;
      return { ...base, ratioModule: null, ratioArray: null, shadowShare: null, lowConfidence: false };
    }
    if (roofPx === 0 || it.denominatorM2 <= 0) {
      return { ...base, ratioModule: null, ratioArray: null, shadowShare: null, lowConfidence: false };
    }
    for (let i = 0; i < roof.length; i++) {
      if (!roof[i]) continue;
      const erased = erase?.[i] === 1;
      if (module[i] && !erased) moduleMask[i] = 1;
      if (array[i] && !erased) { arrayMask[i] = 1; arrayOwner[i] = idx + 1; }
      else if (manual?.[i]) manualMask[i] = 1;
      else if (array[i] && erased) erasedMask[i] = 1;
    }
    totals.denominatorM2 += it.denominatorM2;
    totals.moduleAreaM2 += moduleAreaM2;
    totals.arrayAreaM2 += arrayAreaM2;
    totals.manualAreaM2 += manualAreaM2;
    totals.erasedAreaM2 += erasedAreaM2;
    const shadowShare = shPx / roofPx;
    return {
      ...base,
      ratioModule: moduleAreaM2 / it.denominatorM2,
      ratioArray: arrayAreaM2 / it.denominatorM2,
      shadowShare,
      lowConfidence: shadowShare >= 0.5,
    };
  });

  if (totals.denominatorM2 > 0) {
    totals.ratioModule = totals.moduleAreaM2 / totals.denominatorM2;
    totals.ratioArray = totals.arrayAreaM2 / totals.denominatorM2;
  }
  return { metrics, totals, moduleMask, arrayMask, manualMask, erasedMask, arrayOwner };
}

/** 여러 다각형을 합친 픽셀 마스크. 다각형이 없으면 null(큰 배열을 만들지 않는다). */
function unionOf(rings: Pt[][] | undefined, w: number, h: number): Uint8Array | null {
  if (!rings?.length) return null;
  const out = new Uint8Array(w * h);
  for (const ring of rings) {
    const r = rasterizePolygon(ring, w, h);
    for (let i = 0; i < r.length; i++) if (r[i]) out[i] = 1;
  }
  return out;
}
