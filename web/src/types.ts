// api/src/types.ts (와 geo/tile-math.ts, pv/classify.ts, pv/analyze.ts)의 응답 타입을 그대로 옮긴 것.
// 서버 타입이 바뀌면 이 파일도 함께 바꾼다.

export type LonLat = [number, number];
export type Pt = [number, number];

export interface GeoImage {
  zoom: number;
  originX: number;
  originY: number;
  width: number;
  height: number;
  mPerPx: number;
}

export interface PvParams {
  blueMinusRed: number;
  greenMinusRed: number;
  brightnessMin: number;
  brightnessMax: number;
  minBlobM2: number;
  shadowBrightnessMax: number;
}

export interface BuildingMetrics {
  id: string; roofAreaM2: number; moduleAreaM2: number; arrayAreaM2: number;
  ratioModule: number | null; ratioArray: number | null; shadowShare: number | null; lowConfidence: boolean;
}
export interface Totals { denominatorM2: number; moduleAreaM2: number; arrayAreaM2: number; ratioModule: number | null; ratioArray: number | null }

export interface Building {
  id: string;
  name: string;
  pnu: string | null;
  ring: LonLat[];
  officialAreaM2: number | null;
  source: 'vworld' | 'manual';
  /** 사용승인일(useapr_day, 예: "20190201"). 비었으면 null. */
  approvalDate: string | null;
}

export interface AdjustState { sensitivity: number; globalOffset: Pt; offsets: Record<string, Pt>; excludedIds: string[] }
export interface BuildingResult extends BuildingMetrics {
  name: string; denominatorM2: number; denominatorSource: 'official' | 'footprint'; included: boolean;
}
export interface AnalysisView {
  id: string; createdAt: string; address: string;
  geo: GeoImage; imageUrl: string; maskPng: string;            // maskPng는 data:image/png;base64,...
  params: PvParams; state: AdjustState;
  buildings: Array<Building & { ringPx: Pt[] }>;               // ringPx는 이동을 반영한 영상 좌표
  results: BuildingResult[]; totals: Totals;
  /** 처음 분석할 때 자동 맞춤으로 정한 동별 윤곽 이동(px). 예전 기록은 없을 수 있다. */
  autoOffsets?: Record<string, Pt>;
  notice: string; disclaimer: string;                          // Global Constraints의 두 문구
}
export interface AnalysisSummary { id: string; createdAt: string; address: string; ratioArray: number | null }
