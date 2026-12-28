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
    label: '서울특별시 녹색건축물 설계기준 제2조제1항(서울특별시고시 제2025-7호, 2025. 1. 2. 시행, 2026. 12. 24. 확인)',
    url: 'https://www.law.go.kr/자치법규/서울특별시녹색건축물설계기준',
    covers: '공동주택의 단위 에너지사용량과 서울시 민간 공동주택 의무비율',
  },
  past: {
    label: '사용자가 정리한 기간별 원별 보정계수 표(2026. 12. 24. 확인). 2017년 이후 값은 공단 안내·보도와, 4.14는 사용자가 준 논문 표와 대조함',
    url: 'https://todayenergy.kr/news/articleView.html?idxno=120877',
    covers: '과거 태양광 보정계수(2013. 7. ~ 2022. 8.)',
  },
  pastRule: {
    label: '신·재생에너지 설비의 지원 등에 관한 규정 [별표 2] 연혁(제2013-11호 ~ 제2016-127호)',
    url: 'https://www.law.go.kr/행정규칙/재생에너지설비의지원등에관한규정',
    covers: '2017년 3월까지 쓰던 용도별 보정계수',
  },
  pastSeoul: {
    label: '서울시 녹색건축물 설계기준 2017. 9. 28. 개정판(공동주택 230 kWh/㎡·yr 도입)',
    url: 'http://www.chungyeon.co.kr/wp-content/uploads/2018/01/19_R5_170928_%EC%84%9C%EC%9A%B8%EC%8B%9C-%EB%85%B9%EC%83%89%EA%B1%B4%EC%B6%95%EC%84%A4%EA%B3%84%EA%B8%B0%EC%A4%80%EC%8B%9C%ED%96%89-2017.09.28.pdf',
    covers: '과거 공동주택 단위 에너지사용량과 2016~2022년 의무비율',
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
/** 태양광 고정식 보정계수의 변천. from일부터 적용. 단위 에너지생산량 1,358은 전 기간 같다. */
export const PV_FACTORS = [
  { from: '2013-07-01', factor: 4.14 }, { from: '2017-04-01', factor: 1.56 }, { from: '2022-08-17', factor: PV_FACTOR },
];
/** 이날부터 용도별 보정계수를 쓰지 않는다. */
export const USE_FACTOR_END = '2017-04-01';
/** 이날부터 서울시 기준이 공동주택에 230을 쓴다. 그 전(2016년판)은 숙박시설 값을 썼다. */
export const APARTMENT_230_FROM = '2017-09-28';

/** oldFactor는 2017년 3월까지 쓰던 용도별 보정계수. */
export interface UseOption { key: string; label: string; kwh: number; oldFactor?: number }
/** 용도별 단위 에너지사용량(kWh/㎡·yr). 첫 줄만 서울시 기준(제2조제1항 주3)이고, 나머지는 고시 별표 2 그대로다. */
export const USES: UseOption[] = [
  { key: 'apartment', label: '공동주택(서울시 기준)', kwh: 230 },
  { key: 'correction', label: '교정 및 군사시설', kwh: 392.07, oldFactor: 1.64 },
  { key: 'broadcast', label: '방송통신시설', kwh: 490.18, oldFactor: 1.31 },
  { key: 'office_public', label: '업무시설(공공용)', kwh: 371.66, oldFactor: 1.73 },
  { key: 'culture', label: '문화 및 집회시설', kwh: 412.03, oldFactor: 1.56 },
  { key: 'religion', label: '종교시설', kwh: 257.49, oldFactor: 2.5 },
  { key: 'medical', label: '의료시설', kwh: 643.52, oldFactor: 1 },
  { key: 'education', label: '교육연구시설', kwh: 231.33, oldFactor: 2.78 },
  { key: 'senior_child', label: '노유자시설', kwh: 175.58, oldFactor: 3.67 },
  { key: 'training', label: '수련시설', kwh: 231.33, oldFactor: 2.78 },
  { key: 'sports', label: '운동시설', kwh: 235.42, oldFactor: 2.73 },
  { key: 'cemetery', label: '묘지관련시설', kwh: 234.99, oldFactor: 2.74 },
  { key: 'tourism', label: '관광휴게시설', kwh: 437.08, oldFactor: 1.47 },
  { key: 'funeral', label: '장례식장', kwh: 234.99, oldFactor: 2.74 },
  { key: 'retail', label: '판매 및 영업시설', kwh: 408.45, oldFactor: 1.58 },
  { key: 'transport', label: '운수시설', kwh: 374.47, oldFactor: 1.72 },
  { key: 'office_commercial', label: '업무시설(상업용)', kwh: 374.47, oldFactor: 1.72 },
  { key: 'lodging', label: '숙박시설', kwh: 526.55, oldFactor: 1.22 },
  { key: 'amusement', label: '위락시설', kwh: 400.33, oldFactor: 1.61 },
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

/**
 * 서울시 민간 공동주택(신축 등)의 연도별 신재생에너지 의무설치 비율. 등급은 동별 세대수의 합계로 나눈다.
 * 30세대 미만([라])은 다른 기준을 쓰므로 넣지 않았다. 고시 표에 있는 2023~2027년만 있다.
 */
export const SEOUL_APARTMENT_RATES: Array<{ label: string; rates: Record<number, number> }> = [
  { label: '1,000세대 이상', rates: { 2023: 0.1, 2024: 0.105, 2025: 0.11, 2026: 0.115, 2027: 0.12 } },
  { label: '300~1,000세대 미만', rates: { 2023: 0.095, 2024: 0.1, 2025: 0.105, 2026: 0.11, 2027: 0.115 } },
  { label: '30~300세대 미만', rates: { 2023: 0.09, 2024: 0.095, 2025: 0.1, 2026: 0.105, 2027: 0.11 } },
];

/** 2016~2022년 서울시 민간 주거 의무비율. 가장 큰 규모 단지의 값이고, 작은 단지는 0.5~1.0%p 낮다. */
export const SEOUL_PAST_RATES: Record<number, number> = { 2016: 0.03, 2017: 0.04, 2018: 0.05, 2019: 0.06, 2020: 0.07, 2021: 0.08, 2022: 0.09 };

/** 서울시 녹색건축물 설계기준 2013년판 시행일. 이날부터 2016년판 전까지 민간 주거 신재생 비율은 1%(연면적 3천㎡ 이상). */
export const SEOUL_ONE_PCT_FROM = '2013-04-01';
/** 2016년판 시행일. 이날부터 연도별 표를 쓴다. */
export const SEOUL_YEARLY_FROM = '2016-03-01';

/** rate가 null이면 그 날짜의 의무비율을 확인하지 못했거나 의무가 없다는 뜻이다. */
export interface RequiredRate { rate: number | null; label: string }

/**
 * 기준일(인가 신청일 등)에 서울시 민간 공동주택이 채워야 했던 신재생 설치비율.
 * 2016~2022년은 가장 큰 규모 단지의 값이고, 2023년부터는 세대수 등급의 값이다(세대수를 모르면 가장 큰 등급).
 */
export function requiredRateAt(date: string | null, regionKey: string | null, households: number | null): RequiredRate {
  if (date === null) return { rate: null, label: '날짜 없음' };
  if (regionKey !== '서울') return { rate: null, label: regionKey === null ? '지역 미확인' : '서울 밖(의무비율 미확인 또는 자율)' };
  if (date < SEOUL_ONE_PCT_FROM) return { rate: null, label: '비율 미확인(2013년 4월 전)' };
  if (date < SEOUL_YEARLY_FROM) return { rate: 0.01, label: '1% (연면적 3천㎡ 이상)' };
  const year = Number(date.slice(0, 4));
  const past = SEOUL_PAST_RATES[year];
  if (past !== undefined) return { rate: past, label: `${Math.round(past * 1000) / 10}%` };
  const group = households === null || households >= 1000 ? 0 : households >= 300 ? 1 : 2;
  const now = SEOUL_APARTMENT_RATES[group].rates[year];
  if (now === undefined) return { rate: null, label: '비율 미확인' };
  return { rate: now, label: `${Math.round(now * 1000) / 10}% (${SEOUL_APARTMENT_RATES[group].label}${households === null ? ', 세대수 모름' : ''})` };
}

export const ENERGY_NOTES = [
  '참고 계산입니다. 공공기관 설치의무화 제도는 공공기관 등이 신축·증축·개축하는 연면적 1,000㎡ 이상 건축물이 대상이고 주거용은 제외됩니다. 민간 아파트 단지의 의무 충족 여부를 판정하지 않습니다.',
  '태양광만 센 비율입니다. 지열·연료전지 등 다른 설비의 생산량은 들어 있지 않습니다.',
  '태양광 자동 판정의 오차(오인식·누락)가 용량과 비율에 그대로 들어갑니다.',
];

/** 공동주택을 골랐을 때만 붙이는 안내. */
export const APARTMENT_NOTE =
  '공동주택의 단위 에너지사용량 230 kWh/㎡·yr는 서울시 녹색건축물 설계기준(제2025-7호) 값입니다. 2024년 1월 1일 이후 인허가를 신청한 사업부터 적용되는 값이므로, 그 전에 인허가를 신청한 단지나 서울 밖의 단지에는 참고로만 보세요. 같은 대지의 상가 등 비주거 부분은 따로 계산하는 기준이므로, 연면적에는 주거 부분만 넣는 것이 맞습니다.';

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
  /** 사업시행인가 신청일 등 계수를 고를 기준일(YYYY-MM-DD). null이면 현행 계수. 정하면 year도 이 날의 연도가 된다. */
  baseDate: string | null;
}

export interface EnergyFigure {
  areaM2: number;
  capacityKw: number;
  /** 단위 에너지생산량만 곱한 연간 발전량(보정 전, kWh/yr). */
  rawKwh: number;
  /** 원별 보정계수까지 곱한 신재생에너지 생산량(kWh/yr). 기준일의 보정계수를 모르면 null. */
  productionKwh: number | null;
  /** 설치비율. 연면적·지역 등이 없으면 null. */
  ratio: number | null;
}
/** rate가 null이면 그 연도의 값이 고시 표에 없다는 뜻이다. */
export interface CompareRate { label: string; rate: number | null; note: string }
export interface EnergyView {
  inputs: EnergyInputs;
  wattPerM2: number;
  /** 기준일에 맞는 태양광 보정계수. 자료가 없는 기간이면 null. */
  pvFactor: number | null;
  unitUseKwh: number | null;
  /** 용도별 보정계수. 2017년 4월부터는 1. */
  useFactor: number;
  regionFactor: number | null;
  /** 예상 에너지사용량(kWh/yr). */
  demandKwh: number | null;
  /** 고른 연도의 의무비율(비교용). 서울 공동주택이면 서울시 기준, 아니면 공공기관 기준. */
  compare: CompareRate[];
  array: EnergyFigure;
  module: EnergyFigure;
  notes: string[];
}

const REGION_WORDS: Array<[RegExp, string]> = [
  [/(^|[\s(])서울/, '서울'], [/(^|[\s(])인천/, '인천'], [/(^|[\s(])경기/, '경기'], [/(^|[\s(])대전/, '대전'],
  [/(^|[\s(])(충청북도|충북)/, '충북'], [/(^|[\s(])(전라북도|전북)/, '전북'], [/(^|[\s(])(충청남도|충남|세종(?!대?로))/, '충남·세종'],
  [/(^|[\s(])광주(광역시|\s)/, '광주'], [/(^|[\s(])대구/, '대구'], [/(^|[\s(])부산/, '부산'], [/(^|[\s(])(경상남도|경남)/, '경남'],
  [/(^|[\s(])울산/, '울산'], [/(^|[\s(])(경상북도|경북)/, '경북'], [/(^|[\s(])(전라남도|전남)/, '전남'], [/(^|[\s(])제주/, '제주'],
];

const SEOUL_GU =
  /(^|[\s(])(종로|용산|성동|광진|동대문|중랑|성북|강북|도봉|노원|은평|서대문|마포|양천|구로|금천|영등포|동작|관악|서초|강남|송파|강동)구(?=\s|$|\))/;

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
  if (best) return best.key;
  // '성북구 …'처럼 시 이름 없이 적은 주소. 다른 시에도 있는 중구·강서구는 고르지 않는다.
  return SEOUL_GU.test(address) ? '서울' : null;
}

/** 2020년 전의 비율은 확인하지 않아 null. */
export function dutyRateOf(year: number): number | null {
  let rate: number | null = null;
  for (const d of DUTY_RATES) if (year >= d.from) rate = d.rate;
  return rate;
}

export function compareRates(inputs: Pick<EnergyInputs, 'useKey' | 'regionKey' | 'year'>): CompareRate[] {
  const { year } = inputs;
  if (inputs.useKey !== 'apartment' || inputs.regionKey !== '서울') {
    return [{ label: `공공기관 의무비율 ${year}년`, rate: dutyRateOf(year), note: '주거용·민간 건축물은 대상이 아님' }];
  }
  if (SEOUL_PAST_RATES[year] !== undefined) {
    return [{ label: `서울시 민간 공동주택 의무비율 ${year}년`, rate: SEOUL_PAST_RATES[year], note: '가장 큰 규모 단지 기준. 작은 단지는 0.5~1.0%p 낮음' }];
  }
  if (SEOUL_APARTMENT_RATES[0].rates[year] === undefined) {
    return [{ label: `서울시 민간 공동주택 의무비율 ${year}년`, rate: null, note: '확인된 값은 2016~2027년' }];
  }
  return SEOUL_APARTMENT_RATES.map((g) => ({
    label: `서울시 민간 공동주택 의무비율 ${year}년, ${g.label}`, rate: g.rates[year], note: '태양광 외 설비와 대체 비율까지 합쳐 채우는 값',
  }));
}

function seoulYear(now: Date): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(now));
}

export function defaultInputs(address: string, now = new Date()): EnergyInputs {
  return {
    moduleW: 640, moduleLongMm: 2465, moduleShortMm: 1134, fillPct: 95, tiltDeg: 0,
    useKey: 'apartment', customKwh: null, regionKey: regionFromAddress(address),
    floorAreaM2: null, floorSource: null, year: seoulYear(now), baseDate: null,
  };
}

// 기준일이 생기기 전에 저장한 값에는 baseDate가 없다.
const dateOf = (i: EnergyInputs): string | null => i.baseDate ?? null;
const apartment230 = (i: EnergyInputs): boolean => (dateOf(i) ?? '9999') >= APARTMENT_230_FROM;

/** 기준일에 맞는 계수를 고른다. 날짜는 YYYY-MM-DD라 글자 순서가 곧 날짜 순서다. */
export function coefficients(inputs: EnergyInputs): Pick<EnergyView, 'pvFactor' | 'unitUseKwh' | 'useFactor'> {
  const date = dateOf(inputs);
  let pvFactor: number | null = date === null ? PV_FACTOR : null;
  if (date !== null) for (const p of PV_FACTORS) if (date >= p.from) pvFactor = p.factor;
  if (inputs.useKey === CUSTOM_USE) return { pvFactor, unitUseKwh: inputs.customKwh, useFactor: 1 };
  const key = inputs.useKey === 'apartment' && !apartment230(inputs) ? 'lodging' : inputs.useKey;
  const use = USES.find((u) => u.key === key);
  return { pvFactor, unitUseKwh: use?.kwh ?? null, useFactor: date !== null && date < USE_FACTOR_END ? (use?.oldFactor ?? 1) : 1 };
}

function periodNotes(inputs: EnergyInputs): string[] {
  const date = dateOf(inputs);
  if (date === null) return [];
  const notes = [`기준일 ${date}에 쓰이던 계수로 계산했습니다. 서울시 기준은 허가나 건축위원회 심의를 신청한 날로 판단하므로, 개정일 앞뒤의 단지는 실제 적용 기준을 서류로 확인하세요.`];
  if (date < PV_FACTORS[0].from) notes.push('2013년 7월 1일 전의 태양광 보정계수는 자료가 없어 설치비율을 계산하지 않습니다.');
  if (inputs.useKey === 'apartment' && !apartment230(inputs)) {
    notes.push('2017년 9월 28일 전의 서울시 기준(2016년판)은 공동주택에 숙박시설 값 526.55 kWh/㎡·yr를 썼습니다. 2016년 3월 전에도 같았는지는 확인하지 못했습니다.');
  }
  if (inputs.useKey === CUSTOM_USE && date < USE_FACTOR_END) notes.push('직접 넣은 단위 에너지사용량에는 용도별 보정계수를 곱하지 않습니다.');
  return notes;
}

/** 실제로 있는 날짜인지 본다. */
export function validDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v < '2000-01-01' || v > '2100-12-31') return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function computeEnergy(inputs: EnergyInputs, areas: { arrayAreaM2: number; moduleAreaM2: number }): EnergyView {
  const moduleM2 = (inputs.moduleLongMm * inputs.moduleShortMm) / 1e6;
  const wattPerM2 = inputs.moduleW / moduleM2;
  const slope = 1 / Math.cos((inputs.tiltDeg * Math.PI) / 180);
  const { pvFactor, unitUseKwh, useFactor } = coefficients(inputs);
  const regionFactor = REGIONS.find((r) => r.key === inputs.regionKey)?.factor ?? null;
  const demandKwh = inputs.floorAreaM2 !== null && unitUseKwh !== null && regionFactor !== null
    ? inputs.floorAreaM2 * unitUseKwh * useFactor * regionFactor
    : null;
  const figure = (areaM2: number, fill: number): EnergyFigure => {
    const capacityKw = (areaM2 * fill * slope * wattPerM2) / 1000;
    const rawKwh = capacityKw * PV_YIELD;
    const productionKwh = pvFactor === null ? null : rawKwh * pvFactor;
    return { areaM2, capacityKw, rawKwh, productionKwh, ratio: demandKwh && productionKwh !== null ? productionKwh / demandKwh : null };
  };
  return {
    inputs, wattPerM2, pvFactor, unitUseKwh, useFactor, regionFactor, demandKwh, compare: compareRates(inputs),
    array: figure(areas.arrayAreaM2, inputs.fillPct / 100),
    // 모듈 픽셀은 이미 모듈만 센 면적이므로 틈을 빼지 않는다.
    module: figure(areas.moduleAreaM2, 1),
    notes: [...periodNotes(inputs), ...(inputs.useKey === 'apartment' && apartment230(inputs) ? [APARTMENT_NOTE] : []), ...ENERGY_NOTES],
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
    within(b.year, 2000, 2100) && Number.isInteger(b.year) &&
    (b.baseDate === undefined || b.baseDate === null || validDate(b.baseDate));
  if (!ok) return null;
  return {
    moduleW: b.moduleW as number, moduleLongMm: b.moduleLongMm as number, moduleShortMm: b.moduleShortMm as number,
    fillPct: b.fillPct as number, tiltDeg: b.tiltDeg as number,
    useKey: b.useKey as string, customKwh: b.customKwh as number | null,
    regionKey: b.regionKey as string | null,
    floorAreaM2: b.floorAreaM2 as number | null,
    floorSource: b.floorAreaM2 === null ? null : (b.floorSource as EnergyInputs['floorSource']),
    year: typeof b.baseDate === 'string' ? Number(b.baseDate.slice(0, 4)) : (b.year as number),
    baseDate: (b.baseDate as string | null | undefined) ?? null,
  };
}
