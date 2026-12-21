import { rasterizePolygon } from '../geo/polygon.js';
import type { Pt } from '../geo/tile-math.js';
import { classifyModules, shadowMask, type PvParams, type RgbImage } from './classify.js';
import { close, dilate, fillHoles, open2x2, removeSmallComponents } from './morphology.js';
import { removeFlatRegions } from './texture.js';

export interface AnalyzeItem { id: string; ringPx: Pt[]; denominatorM2: number }
export interface BuildingMetrics {
  id: string; roofAreaM2: number; moduleAreaM2: number; arrayAreaM2: number;
  ratioModule: number | null; ratioArray: number | null; shadowShare: number | null; lowConfidence: boolean;
}
export interface Totals { denominatorM2: number; moduleAreaM2: number; arrayAreaM2: number; ratioModule: number | null; ratioArray: number | null }

export function analyzeBuildings(
  img: RgbImage, items: AnalyzeItem[], mPerPx: number, p: PvParams,
): { metrics: BuildingMetrics[]; totals: Totals; moduleMask: Uint8Array; arrayMask: Uint8Array } {
  const { width: w, height: h } = img;
  const raw = classifyModules(img, p);
  const minPx = Math.ceil(p.minBlobM2 / (mPerPx * mPerPx));
  // 색은 맞아도 무늬 없는 평평한 면(짙은 청회색 지붕 등)은 태양광이 아니므로 지운다.
  const module = removeSmallComponents(removeFlatRegions(open2x2(raw, w, h), img), w, h, minPx);
  const array = dilate(fillHoles(close(module, w, h, 5), w, h), w, h, 3);
  const shadow = shadowMask(img, p);
  const a2 = mPerPx * mPerPx;

  const moduleMask = new Uint8Array(w * h);
  const arrayMask = new Uint8Array(w * h);
  const totals: Totals = { denominatorM2: 0, moduleAreaM2: 0, arrayAreaM2: 0, ratioModule: null, ratioArray: null };

  const metrics = items.map((it): BuildingMetrics => {
    const roof = rasterizePolygon(it.ringPx, w, h);
    let roofPx = 0, modPx = 0, arrPx = 0, shPx = 0;
    for (let i = 0; i < roof.length; i++) {
      if (!roof[i]) continue;
      roofPx++;
      if (shadow[i]) shPx++;
      if (module[i]) modPx++;
      if (array[i]) arrPx++;
    }
    const moduleAreaM2 = modPx * a2;
    const arrayAreaM2 = arrPx * a2;
    const base = { id: it.id, roofAreaM2: roofPx * a2, moduleAreaM2, arrayAreaM2 };
    if (roofPx === 0 || it.denominatorM2 <= 0) {
      return { ...base, ratioModule: null, ratioArray: null, shadowShare: null, lowConfidence: false };
    }
    for (let i = 0; i < roof.length; i++) {
      if (!roof[i]) continue;
      if (module[i]) moduleMask[i] = 1;
      if (array[i]) arrayMask[i] = 1;
    }
    totals.denominatorM2 += it.denominatorM2;
    totals.moduleAreaM2 += moduleAreaM2;
    totals.arrayAreaM2 += arrayAreaM2;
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
  return { metrics, totals, moduleMask, arrayMask };
}
