import { APARTMENT_230_FROM, PV_FACTORS, computeEnergy, defaultInputs, regionFromAddress, requiredRateAt } from '../energy/energy.js';
import type { Batch, BatchItem } from './batches.types.js';

/** 한 기준 시점(최초 인가 또는 변경인가)에서 본 값. */
export interface BasisView {
  date: string | null;
  /** 그 날의 의무비율. 모르면 null. */
  requiredRate: number | null;
  requiredLabel: string;
  /** 그 날의 계수로 계산한 태양광만의 설치비율. */
  pvRatio: number | null;
  /** 태양광 비율 ÷ 의무비율. 의무비율 가운데 태양광이 채운 몫. */
  share: number | null;
  /** 2017-09-28 전: 공동주택 분모에 숙박시설 값을 쓴 기간이라 가정이 들어 있다. */
  assumed: boolean;
}

export interface AnalysisRow {
  /** 목록 안의 순서(0부터). */
  index: number;
  name: string;
  address: string;
  region: string | null;
  households: number | null;
  analysisId: string | null;
  reviewed: boolean;
  arrayAreaM2: number | null;
  /** 건축면적(대표 분모: 목록 → 대장 → 윤곽)과 그 출처. */
  buildingAreaM2: number | null;
  buildingAreaSource: 'list' | 'registry' | 'outline' | null;
  /** 어레이 면적 ÷ 건축면적. */
  roofRatio: number | null;
  capacityKw: number | null;
  floorAreaM2: number | null;
  floorSource: 'list' | 'registry' | null;
  first: BasisView;
  change: BasisView;
  /** 비교하지 못한 이유 등 확인할 점. */
  notes: string[];
}

export interface BasisSummary {
  /** 의무비율과 태양광 비율이 모두 있는 단지 수. */
  compared: number;
  /** 그 가운데 태양광만으로 의무비율 이상인 단지 수. */
  over: number;
  medianPvRatio: number | null;
  medianRequiredRate: number | null;
  medianShare: number | null;
}

export interface BatchAnalysis {
  id: string;
  name: string;
  total: number;
  /** 분석이 끝나 어레이 면적이 있는 단지 수. */
  measured: number;
  rows: AnalysisRow[];
  summary: { first: BasisSummary; change: BasisSummary };
  notes: string[];
}

export const ANALYSIS_NOTES = [
  '태양광만 센 비율입니다. 지열·연료전지 등 다른 신재생 설비는 들어 있지 않으므로 의무 충족 여부를 판정하지 않습니다. 의무비율 가운데 태양광이 채운 몫으로 보세요.',
  '태양광 비율은 인가일에 쓰이던 계수로 계산했습니다. 서울시 기준은 허가나 심의를 신청한 날로 판단하고 예외도 있어, 기준이 바뀌는 날 앞뒤의 단지는 서류로 확인해야 합니다.',
  '2017년 9월 28일 전의 공동주택 분모는 숙박시설 값(526.55 kWh/㎡·yr, 2017년 3월까지는 보정계수 1.22)을 쓴 가정값입니다.',
  '2013년 7월 1일 전에 인가된 단지는 태양광 보정계수 자료가 없어 비율을 계산하지 않습니다.',
  '서울 의무비율은 2013년 4월~2016년 2월 1%, 2016~2022년은 가장 큰 규모 단지의 연도별 값, 2023년부터는 세대수 등급의 값입니다. 서울 밖은 비교하지 않습니다.',
  '용량은 기본 가정(모듈 640W, 점유율 95%)으로 환산했습니다. 분석 화면에서 단지별로 바꾼 가정값은 반영하지 않습니다.',
];

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function basis(item: BatchItem, date: string | null, region: string | null): BasisView {
  const req = requiredRateAt(date, region, item.households);
  let pvRatio: number | null = null;
  if (date !== null && item.status === 'done' && item.arrayAreaM2 !== undefined && item.floorAreaM2) {
    const inputs = { ...defaultInputs(item.address), regionKey: region, baseDate: date, year: Number(date.slice(0, 4)), floorAreaM2: item.floorAreaM2, floorSource: 'manual' as const };
    pvRatio = computeEnergy(inputs, { arrayAreaM2: item.arrayAreaM2, moduleAreaM2: 0 }).array.ratio;
  }
  return {
    date, requiredRate: req.rate, requiredLabel: req.label, pvRatio,
    share: pvRatio !== null && req.rate ? pvRatio / req.rate : null,
    assumed: date !== null && date < APARTMENT_230_FROM,
  };
}

function summarize(views: BasisView[]): BasisSummary {
  const c = views.filter((v) => v.share !== null && v.pvRatio !== null && v.requiredRate !== null);
  return {
    compared: c.length,
    over: c.filter((v) => v.pvRatio! >= v.requiredRate!).length,
    medianPvRatio: median(c.map((v) => v.pvRatio!)),
    medianRequiredRate: median(c.map((v) => v.requiredRate!)),
    medianShare: median(c.map((v) => v.share!)),
  };
}

export function analyzeBatch(b: Batch): BatchAnalysis {
  const rows = b.items.map((it, index): AnalysisRow => {
    const region = regionFromAddress(it.address);
    const measured = it.status === 'done' && it.arrayAreaM2 !== undefined;
    const first = basis(it, it.firstPermitDate ?? null, region);
    const change = basis(it, it.changePermitDate ?? null, region);
    const notes: string[] = [];
    if (!measured) notes.push(it.status === 'failed' ? '분석 실패' : '분석 전');
    if (!it.firstPermitDate && !it.changePermitDate) notes.push('인가일 없음');
    if (measured && !it.floorAreaM2) notes.push('연면적 없음');
    if (region === null) notes.push('지역 미확인');
    for (const d of [it.firstPermitDate, it.changePermitDate]) {
      if (d && d < PV_FACTORS[0].from && !notes.includes('2013년 7월 전 인가(계수 없음)')) notes.push('2013년 7월 전 인가(계수 없음)');
    }
    if (it.firstPermitDate && it.firstPermitDate === it.changePermitDate) notes.push('변경인가 없음(최초와 같음)');
    if (measured && !it.reviewed) notes.push('사람 확인 전');
    return {
      index, name: it.name, address: it.address, region, households: it.households,
      analysisId: it.analysisId ?? null, reviewed: it.reviewed === true,
      arrayAreaM2: measured ? it.arrayAreaM2! : null,
      buildingAreaM2: measured ? (it.refDenomM2 ?? null) : null,
      buildingAreaSource: measured ? (it.refSource ?? null) : null,
      roofRatio: measured && it.refDenomM2 ? it.arrayAreaM2! / it.refDenomM2 : null,
      capacityKw: measured ? computeEnergy(defaultInputs(it.address), { arrayAreaM2: it.arrayAreaM2!, moduleAreaM2: 0 }).array.capacityKw : null,
      floorAreaM2: it.floorAreaM2 ?? null, floorSource: it.floorAreaM2 ? (it.floorSource ?? null) : null,
      first, change, notes,
    };
  });
  return {
    id: b.id, name: b.name, total: rows.length, measured: rows.filter((r) => r.arrayAreaM2 !== null).length, rows,
    summary: { first: summarize(rows.map((r) => r.first)), change: summarize(rows.map((r) => r.change)) },
    notes: ANALYSIS_NOTES,
  };
}
