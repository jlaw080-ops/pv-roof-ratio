import type { GeoImage, LonLat, Pt } from './geo/tile-math.js';
import type { BuildingMetrics, Totals } from './pv/analyze.js';
import type { EnergyInputs, EnergyView } from './energy/energy.js';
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
  /** 도로명주소 건물(최신)과 겹치지 않아 철거된 옛 건물로 보이는 윤곽. 화면에서 기본으로 숨긴다. */
  likelyDemolished?: boolean;
  /** 브이월드 건물 속성의 높이(m). 0이거나 비었으면 null. 예전 기록에는 없다. */
  heightM?: number | null;
  /** 브이월드 건물 속성의 지상 층수. 준공 전 자료(1층, 사용승인일 없음)는 믿을 수 없어 null. */
  floors?: number | null;
}

export interface AdjustState {
  sensitivity: number; globalOffset: Pt; offsets: Record<string, Pt>; excludedIds: string[];
  /** 카카오 위성지도를 보고 사람이 직접 그린 어레이(경위도, 바닥 윤곽 기준 자리). 예전 기록은 없다. */
  manualArrays?: ManualArray[];
  /** 켜면 자동 판정(모듈·어레이)을 모두 빼고, 사람이 그린 어레이만 센다. */
  autoOff?: boolean;
  /**
   * 카카오 위성지도에서만 쓰는 동별 표시 이동(경도·위도 차). 두 영상의 기울기 차이를 사람이 맞춘 값.
   * 계산에는 쓰지 않는다(카카오에서 그린 도형은 저장 전에 이만큼 되돌려 바닥 윤곽 자리로 옮긴다).
   */
  kakaoOffsets?: Record<string, LonLat>;
  /** 용량·신재생 설치비율 가정값. 판정과 무관해서 PUT /analyses/:id/energy로만 바꾼다(다시 계산해도 남는다). */
  energy?: EnergyInputs;
  /** 음영 분석에서 사람이 고친 건물 높이(m, 건물 id별). PUT /analyses/:id/shading/heights로만 바꾼다. */
  shadingHeights?: Record<string, number>;
}
export interface ManualArray {
  ring: LonLat[];
  /** 'erase'면 그 안의 자동 판정을 지우는 영역, 'detect'면 윤곽 대신 그 안에서 태양광을 찾을 범위, 없거나 'add'면 어레이를 더하는 도형. */
  kind?: 'add' | 'erase' | 'detect';
  /** 어느 동에 붙일지 정해 둔 경우(오인식 클릭 지우기). 없으면 가운데가 든 동에 붙인다. */
  owner?: string;
}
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
  /** 처음 분석할 때 영상에서 건물 테두리가 보이는지 확인한 결과. */
  imageCheck: ImageCheck;
  /**
   * 동별 태양광 어레이 테두리(경위도). 영상의 옥상 기울어짐(윤곽 이동)을 되돌린 자리라서,
   * 바닥 윤곽 기준의 지도(카카오 참고 지도) 위에 겹쳐 볼 수 있다. 예전 기록은 빈 값이다.
   */
  pvOutlines: Record<string, LonLat[][]>;
  detectResults: DetectResult[];
  /** state.manualArrays와 같은 순서로, 각 도형이 속한 동 id(어느 동 윤곽에도 안 들면 null). */
  manualAssignedIds: Array<string | null>;
  /** 설치 용량(kW)과 신재생에너지 설치비율(참고 계산). */
  energy: EnergyView;
  notice: string; disclaimer: string;                          // Global Constraints의 두 문구
}
export interface ImageCheck {
  /** 윤곽 자리에 건물 테두리가 거의 보이지 않는 동(처음에 제외함). */
  notVisibleIds: string[];
  /** 테두리가 일부만 보여 확인이 필요한 동(포함한 채 경고만). */
  uncertainIds: string[];
}
export interface AnalysisSummary { id: string; createdAt: string; address: string; ratioArray: number | null }

export interface DetectResult { index: number; areaM2: number; moduleAreaM2: number; arrayAreaM2: number }
