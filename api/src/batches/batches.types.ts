/** 일괄 분석 목록의 한 단지. 진행은 웹 화면이 한 단지씩 기존 분석 API로 하고, 결과를 여기에 적는다. */
export type BatchStatus = 'pending' | 'done' | 'failed';

export interface BatchItem {
  /** 단지명(없으면 구역·조합 이름). */
  name: string;
  address: string;
  /** 목록에 있던 좌표. 정밀하지 않으면 주소로 다시 찾는다. */
  lat: number | null;
  lon: number | null;
  coordPrecise: boolean;
  /** 목록의 건축면적(㎡). 분석한 동의 분모 합과 비교해 엉뚱한 단지를 잡았는지 본다. */
  listedAreaM2: number | null;
  completionDate: string | null;
  households: number | null;
  /** 최초 사업시행인가(신청)일, YYYY-MM-DD. 결과 분석에서 당시 계수와 의무비율을 고를 때 쓴다. */
  firstPermitDate?: string | null;
  /** 착공 전 마지막 변경인가(신청)일. 변경이 없었으면 최초 인가일과 같은 날을 넣는다. */
  changePermitDate?: string | null;
  /** 연면적(㎡, 주차장 제외). 목록값이 있으면 그 값, 없으면 건축물대장. */
  floorAreaM2?: number | null;
  floorSource?: 'list' | 'registry';
  status: BatchStatus;
  analysisId?: string;
  ratioArray?: number | null;
  ratioModule?: number | null;
  denominatorM2?: number;
  /** 분석한 어레이 면적 합(㎡). 대장 건축면적으로 나눈 비율을 낼 때 쓴다. */
  arrayAreaM2?: number;
  /** 건축물대장 건축면적(㎡, 총괄표제부 또는 동별 합). */
  regAreaM2?: number | null;
  /** 건축물대장 주건축물(동) 수. */
  regMainCount?: number;
  /** 건축물대장을 못 받았을 때의 이유. */
  regError?: string;
  /** 대표 분모(㎡): 목록 건축면적 → 대장 → 윤곽 면적 순. */
  refDenomM2?: number;
  refSource?: 'list' | 'registry' | 'outline';
  /** 어레이 면적 ÷ 대표 분모 */
  ratioRef?: number | null;
  buildingCount?: number;
  /** 검토가 필요한 이유(웹이 정한 짧은 코드). */
  flags?: string[];
  error?: string;
  /** 사람이 분석 화면에서 확인을 마쳤는가. */
  reviewed?: boolean;
}

export interface Batch { id: string; name: string; createdAt: string; items: BatchItem[] }
export interface BatchSummary { id: string; name: string; createdAt: string; total: number; done: number; failed: number }
