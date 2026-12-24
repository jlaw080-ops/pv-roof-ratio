/**
 * 태양광 면적 → 설치 용량(kW), 그리고 신재생에너지 설치비율(생산량 ÷ 예상 에너지사용량) 계산.
 * 표의 숫자는 아래 출처의 값을 그대로 옮긴 것이다. 고시·지침이 바뀌면 이 파일만 고친다.
 */
export const SOURCES = {
  rule: {
    label: '재생에너지 설비의 지원 등에 관한 규정 [별표 2] (기후에너지환경부고시 제2026-272호, 2026. 10. 27. 시행)',
    url: 'https://www.law.go.kr/행정규칙/재생에너지설비의지원등에관한규정',
    covers: '산식, 단위 에너지사용량, 지역계수',
  },
  guide: {
    label: '한국에너지공단 재생에너지센터 공공기관 설치의무화제도 안내(지침 [별표 10] 인용, 2026. 12. 24. 확인)',
    url: 'https://www.knrec.or.kr/biz/introduce/new_policy/intro_govinstall.do?gubun=B',
    covers: '태양광 단위 에너지생산량과 원별 보정계수, 연도별 공급의무비율, 적용 대상',
  },
  seoul: {
    label: '서울시 녹색건축물 설계기준(2016년판) 별첨 11: 공동주택은 숙박시설 값을 적용. 현행판 확인 필요',
    url: 'https://seoulsolution.kr/sites/default/files/policy/2016%20%EC%84%9C%EC%9A%B8%EC%8B%9C%20%EB%85%B9%EC%83%89%EA%B1%B4%EC%B6%95%20%EC%84%A4%EA%B3%84%20%EA%B8%B0%EC%A4%80.pdf',
    covers: '공동주택의 단위 에너지사용량',
  },
  module: {
    label: '한화큐셀 Q.TRON XL-G2R.9/BFG 640W 데이터시트(2025-02)',
    url: 'https://qcells.com/kr/static/files/solar-panel/Qcells_Data_sheet_Q.TRON_XL_G2R.9_BFG_series_30T_635-640_2025-02_Rev05_KR.pdf',
    covers: '모듈 출력과 크기의 기본값',
  },
} as const;

/** 태양광 고정식: 단위 에너지생산량(kWh/kW·yr)과 원별 보정계수. */
export const PV_YIELD = 1358;
export const PV_FACTOR = 0.95;

export interface UseOption { key: string; label: string; kwh: number }
/** 용도별 단위 에너지사용량(kWh/㎡·yr). 첫 줄만 서울시 기준의 준용이고, 나머지는 고시 별표 2 그대로다. */
export const USES: UseOption[] = [
  { key: 'apartment', label: '공동주택(숙박시설 값 준용)', kwh: 526.55 },
  { key: 'correction', label: '교정 및 군사시설', kwh: 392.07 },
  { key: 'broadcast', label: '방송통신시설', kwh: 490.18 },
  { key: 'office_public', label: '업무시설(공공용)', kwh: 371.66 },
  { key: 'culture', label: '문화 및 집회시설', kwh: 412.03 },
  { key: 'religion', label: '종교시설', kwh: 257.49 },
  { key: 'medical', label: '의료시설', kwh: 643.52 },
  { key: 'education', label: '교육연구시설', kwh: 231.33 },
  { key: 'senior_child', label: '노유자시설', kwh: 175.58 },
  { key: 'training', label: '수련시설', kwh: 231.33 },
  { key: 'sports', label: '운동시설', kwh: 235.42 },
  { key: 'cemetery', label: '묘지관련시설', kwh: 234.99 },
  { key: 'tourism', label: '관광휴게시설', kwh: 437.08 },
  { key: 'funeral', label: '장례식장', kwh: 234.99 },
  { key: 'retail', label: '판매 및 영업시설', kwh: 408.45 },
  { key: 'transport', label: '운수시설', kwh: 374.47 },
  { key: 'office_commercial', label: '업무시설(상업용)', kwh: 374.47 },
  { key: 'lodging', label: '숙박시설', kwh: 526.55 },
  { key: 'amusement', label: '위락시설', kwh: 400.33 },
];
/** 단위 에너지사용량을 직접 넣을 때의 용도 키. */
export const CUSTOM_USE = 'custom';

export interface RegionOption { key: string; factor: number }
export const REGIONS: RegionOption[] = [
  { key: '서울', factor: 1.0 }, { key: '인천', factor: 0.97 }, { key: '경기', factor: 0.99 },
  { key: '강원 영서', factor: 1.0 }, { key: '강원 영동', factor: 0.97 }, { key: '대전', factor: 1.0 },
  { key: '충북', factor: 1.0 }, { key: '전북', factor: 1.04 }, { key: '충남·세종', factor: 0.99 },
  { key: '광주', factor: 1.01 }, { key: '대구', factor: 1.04 }, { key: '부산', factor: 0.93 },
  { key: '경남', factor: 1.0 }, { key: '울산', factor: 0.93 }, { key: '경북', factor: 0.98 },
  { key: '전남', factor: 0.99 }, { key: '제주', factor: 0.97 },
];

/** 연도별 공급의무비율(공공기관). from년부터 적용. */
export const DUTY_RATES = [
  { from: 2020, rate: 0.3 }, { from: 2022, rate: 0.32 }, { from: 2024, rate: 0.34 },
  { from: 2026, rate: 0.36 }, { from: 2028, rate: 0.38 }, { from: 2030, rate: 0.4 },
];

export const ENERGY_NOTES = [
  '참고 계산입니다. 공공기관 설치의무화 제도는 공공기관 등이 신축·증축·개축하는 연면적 1,000㎡ 이상 건축물이 대상이고 주거용은 제외됩니다. 민간 아파트 단지의 의무 충족 여부를 판정하지 않습니다.',
  '태양광만 센 비율입니다. 지열·연료전지 등 다른 설비의 생산량은 들어 있지 않습니다.',
  '태양광 자동 판정의 오차(오인식·누락)가 용량과 비율에 그대로 들어갑니다.',
];

/** 공동주택을 골랐을 때만 붙이는 안내. */
export const APARTMENT_NOTE =
  '공동주택은 고시에 단위 에너지사용량이 없습니다. 서울시 녹색건축물 설계기준(2016년판)처럼 숙박시설 값 526.55 kWh/㎡·yr를 빌려 썼으며, 현행 기준은 확인하지 못했습니다. 다른 값을 쓰려면 용도에서 ‘직접 입력’을 고르세요.';

export interface EnergyInputs {
  moduleW: number;
  moduleLongMm: number;
  moduleShortMm: number;
  /** 어레이 외곽 면적 가운데 모듈이 차지하는 비율(%). 나머지는 모듈 사이 틈. */
  fillPct: number;
  /** 모듈 경사각(°). 위에서 본 면적을 실제 모듈 면적으로 되돌릴 때 쓴다. 0이면 보정하지 않는다. */
  tiltDeg: number;
  useKey: string;
  /** useKey가 'custom'일 때만 쓴다. */
  customKwh: number | null;
  regionKey: string | null;
  /** 연면적(㎡, 주차장 제외). */
  floorAreaM2: number | null;
  floorSource: 'registry' | 'manual' | null;
  year: number;
}

export interface EnergyFigure {
  areaM2: number;
  capacityKw: number;
  /** 단위 에너지생산량만 곱한 연간 발전량(보정 전, kWh/yr). */
  rawKwh: number;
  /** 원별 보정계수까지 곱한 신재생에너지 생산량(kWh/yr). */
  productionKwh: number;
  /** 설치비율. 연면적·지역 등이 없으면 null. */
  ratio: number | null;
}
export interface EnergyView {
  inputs: EnergyInputs;
  wattPerM2: number;
  unitUseKwh: number | null;
  regionFactor: number | null;
  /** 예상 에너지사용량(kWh/yr). */
  demandKwh: number | null;
  /** 고른 연도의 공공기관 공급의무비율(비교용). */
  dutyRate: number;
  array: EnergyFigure;
  module: EnergyFigure;
  notes: string[];
}

const REGION_WORDS: Array<[RegExp, string]> = [
  [/(^|[\s(])서울/, '서울'], [/(^|[\s(])인천/, '인천'], [/(^|[\s(])경기/, '경기'], [/(^|[\s(])대전/, '대전'],
  [/(^|[\s(])(충청북도|충북)/, '충북'], [/(^|[\s(])(전라북도|전북)/, '전북'], [/(^|[\s(])(충청남도|충남|세종)/, '충남·세종'],
  [/(^|[\s(])광주(광역시|\s)/, '광주'], [/(^|[\s(])대구/, '대구'], [/(^|[\s(])부산/, '부산'], [/(^|[\s(])(경상남도|경남)/, '경남'],
  [/(^|[\s(])울산/, '울산'], [/(^|[\s(])(경상북도|경북)/, '경북'], [/(^|[\s(])(전라남도|전남)/, '전남'], [/(^|[\s(])제주/, '제주'],
];

/** 주소에서 지역계수 지역을 고른다. 강원은 영서·영동을 알 수 없으므로 고르지 않는다. */
export function regionFromAddress(address: string): string | null {
  if (/\[SEO-\d+\]/.test(address)) return '서울';
  if (/\[GGI-\d+\]/.test(address)) return '경기';
  // 단지 이름보다 시·도가 앞에 오도록, 글에서 가장 먼저 나오는 시·도를 쓴다.
  let best: { at: number; key: string } | null = null;
  for (const [re, key] of REGION_WORDS) {
    const at = address.search(re);
    if (at >= 0 && (!best || at < best.at)) best = { at, key };
  }
  return best?.key ?? null;
}

export function dutyRateOf(year: number): number {
  let rate = DUTY_RATES[0].rate;
  for (const d of DUTY_RATES) if (year >= d.from) rate = d.rate;
  return rate;
}

function seoulYear(now: Date): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(now));
}

export function defaultInputs(address: string, now = new Date()): EnergyInputs {
  return {
    moduleW: 640, moduleLongMm: 2465, moduleShortMm: 1134, fillPct: 95, tiltDeg: 0,
    useKey: 'apartment', customKwh: null, regionKey: regionFromAddress(address),
    floorAreaM2: null, floorSource: null, year: seoulYear(now),
  };
}

export function computeEnergy(inputs: EnergyInputs, areas: { arrayAreaM2: number; moduleAreaM2: number }): EnergyView {
  const moduleM2 = (inputs.moduleLongMm * inputs.moduleShortMm) / 1e6;
  const wattPerM2 = inputs.moduleW / moduleM2;
  const slope = 1 / Math.cos((inputs.tiltDeg * Math.PI) / 180);
  const unitUseKwh = inputs.useKey === CUSTOM_USE ? inputs.customKwh : (USES.find((u) => u.key === inputs.useKey)?.kwh ?? null);
  const regionFactor = REGIONS.find((r) => r.key === inputs.regionKey)?.factor ?? null;
  const demandKwh = inputs.floorAreaM2 !== null && unitUseKwh !== null && regionFactor !== null
    ? inputs.floorAreaM2 * unitUseKwh * regionFactor
    : null;
  const figure = (areaM2: number, fill: number): EnergyFigure => {
    const capacityKw = (areaM2 * fill * slope * wattPerM2) / 1000;
    const rawKwh = capacityKw * PV_YIELD;
    const productionKwh = rawKwh * PV_FACTOR;
    return { areaM2, capacityKw, rawKwh, productionKwh, ratio: demandKwh ? productionKwh / demandKwh : null };
  };
  return {
    inputs, wattPerM2, unitUseKwh, regionFactor, demandKwh, dutyRate: dutyRateOf(inputs.year),
    array: figure(areas.arrayAreaM2, inputs.fillPct / 100),
    // 모듈 픽셀은 이미 모듈만 센 면적이므로 틈을 빼지 않는다.
    module: figure(areas.moduleAreaM2, 1),
    notes: inputs.useKey === 'apartment' ? [APARTMENT_NOTE, ...ENERGY_NOTES] : ENERGY_NOTES,
  };
}

/** 보낸 값을 확인해 아는 키만 담는다. 하나라도 범위를 벗어나면 null. */
export function parseInputs(body: unknown): EnergyInputs | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const within = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  const ok =
    within(b.moduleW, 50, 1500) && within(b.moduleLongMm, 300, 4000) && within(b.moduleShortMm, 300, 4000) &&
    within(b.fillPct, 10, 100) && within(b.tiltDeg, 0, 60) &&
    (b.useKey === CUSTOM_USE || USES.some((u) => u.key === b.useKey)) &&
    (b.customKwh === null || within(b.customKwh, 1, 5000)) &&
    (b.regionKey === null || REGIONS.some((r) => r.key === b.regionKey)) &&
    (b.floorAreaM2 === null || within(b.floorAreaM2, 1, 1e8)) &&
    (b.floorSource === null || b.floorSource === 'registry' || b.floorSource === 'manual') &&
    within(b.year, 2020, 2100) && Number.isInteger(b.year);
  if (!ok) return null;
  return {
    moduleW: b.moduleW as number, moduleLongMm: b.moduleLongMm as number, moduleShortMm: b.moduleShortMm as number,
    fillPct: b.fillPct as number, tiltDeg: b.tiltDeg as number,
    useKey: b.useKey as string, customKwh: b.customKwh as number | null,
    regionKey: b.regionKey as string | null,
    floorAreaM2: b.floorAreaM2 as number | null,
    floorSource: b.floorAreaM2 === null ? null : (b.floorSource as EnergyInputs['floorSource']),
    year: b.year as number,
  };
}
