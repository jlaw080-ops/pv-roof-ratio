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
  /** 어레이 외곽 면적 중 직접 그려 더한 부분. */
  manualAreaM2: number;
  /** 지우기 영역 때문에 자동 판정 어레이에서 빠진 면적. */
  erasedAreaM2: number;
  ratioModule: number | null; ratioArray: number | null; shadowShare: number | null; lowConfidence: boolean;
}
export interface Totals { denominatorM2: number; moduleAreaM2: number; arrayAreaM2: number; manualAreaM2: number; erasedAreaM2: number; detectAreaM2?: number; ratioModule: number | null; ratioArray: number | null }

export interface Building {
  id: string;
  name: string;
  pnu: string | null;
  ring: LonLat[];
  officialAreaM2: number | null;
  source: 'vworld' | 'manual';
  /** 사용승인일(useapr_day, 예: "20190201"). 비었으면 null. */
  approvalDate: string | null;
  /** 최신 도로명주소 건물과 겹치지 않아 철거된 옛 건물로 보이는 윤곽. */
  likelyDemolished?: boolean;
}

export interface AdjustState {
  sensitivity: number; globalOffset: Pt; offsets: Record<string, Pt>; excludedIds: string[];
  /** 카카오 위성지도를 보고 직접 그린 어레이(경위도). 예전 기록은 없다. */
  manualArrays?: ManualArray[];
  /** 켜면 자동 판정을 모두 빼고 직접 그린 어레이만 센다. */
  autoOff?: boolean;
  /** 카카오 위성지도에서만 쓰는 동별 표시 이동(경도·위도 차). 계산에는 쓰지 않는다. */
  kakaoOffsets?: Record<string, LonLat>;
}
export interface ManualArray {
  ring: LonLat[];
  /** 'erase'면 그 안의 자동 판정을 지우는 영역, 없거나 'add'면 어레이를 더하는 도형. */
  kind?: 'add' | 'erase' | 'detect';
  /** 붙일 동을 정해 둔 경우(오인식 클릭 지우기). */
  owner?: string;
}
export interface BuildingResult extends BuildingMetrics {
  name: string; denominatorM2: number; denominatorSource: 'official' | 'footprint'; included: boolean;
}
// api/src/energy/energy.ts를 옮긴 것.
export interface EnergyInputs {
  moduleW: number; moduleLongMm: number; moduleShortMm: number;
  fillPct: number; tiltDeg: number;
  useKey: string; customKwh: number | null; regionKey: string | null;
  floorAreaM2: number | null; floorSource: 'registry' | 'manual' | null;
  year: number; baseDate?: string | null;
}
export interface EnergyFigure { areaM2: number; capacityKw: number; rawKwh: number; productionKwh: number | null; ratio: number | null }
export interface EnergyView {
  inputs: EnergyInputs; wattPerM2: number; pvFactor: number | null; unitUseKwh: number | null; useFactor: number; regionFactor: number | null;
  demandKwh: number | null; compare: Array<{ label: string; rate: number | null; note: string }>; array: EnergyFigure; module: EnergyFigure; notes: string[];
}
export interface AnalysisView {
  id: string; createdAt: string; address: string;
  geo: GeoImage; imageUrl: string; maskPng: string;            // maskPng는 data:image/png;base64,...
  params: PvParams; state: AdjustState;
  buildings: Array<Building & { ringPx: Pt[] }>;               // ringPx는 이동을 반영한 영상 좌표
  results: BuildingResult[]; totals: Totals;
  /** 처음 분석할 때 자동 맞춤으로 정한 동별 윤곽 이동(px). 예전 기록은 없을 수 있다. */
  autoOffsets?: Record<string, Pt>;
  /** 처음 분석할 때 영상에서 건물 테두리가 보이는지 확인한 결과. 예전 기록은 없을 수 있다. */
  imageCheck?: ImageCheck;
  /** 동별 태양광 어레이 테두리(경위도, 윤곽 이동을 되돌린 자리). 예전 기록은 없을 수 있다. */
  pvOutlines?: Record<string, LonLat[][]>;
  /** state.manualArrays 순서대로 각 도형이 속한 동 id(윤곽 밖이면 null). */
  manualAssignedIds?: Array<string | null>;
  /** 설치 용량과 신재생에너지 설치비율. 서버가 아직 옛 버전이면 없을 수 있다. */
  energy?: EnergyView;
  notice: string; disclaimer: string;                          // Global Constraints의 두 문구
}
export interface ImageCheck {
  /** 윤곽 자리에 건물 테두리가 거의 보이지 않는 동(처음에 제외함). */
  notVisibleIds: string[];
  /** 테두리가 일부만 보여 확인이 필요한 동(포함한 채 경고만). */
  uncertainIds: string[];
}
export interface AnalysisSummary { id: string; createdAt: string; address: string; ratioArray: number | null }
