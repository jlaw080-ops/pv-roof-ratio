import type { GeoImage, LonLat, Pt } from './geo/tile-math.js';
import type { BuildingMetrics, Totals } from './pv/analyze.js';
import type { PvParams } from './pv/classify.js';

export type { LonLat };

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
  /** 처음 분석할 때 자동 맞춤으로 정한 동별 윤곽 이동(px). '위치 초기화'는 이 값으로 되돌린다. */
  autoOffsets: Record<string, Pt>;
  notice: string; disclaimer: string;                          // Global Constraints의 두 문구
}
export interface AnalysisSummary { id: string; createdAt: string; address: string; ratioArray: number | null }
