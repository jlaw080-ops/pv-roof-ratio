import { describe, expect, it } from 'vitest';
import { requiredRateAt } from '../energy/energy.js';
import { analyzeBatch } from './batches.analysis.js';
import type { Batch, BatchItem } from './batches.types.js';

const item = (over: Partial<BatchItem>): BatchItem => ({
  name: '단지', address: '서울 송파구 올림픽로 1', lat: 37.5, lon: 127.1, coordPrecise: true,
  listedAreaM2: 10000, completionDate: '2024-01-01', households: 1200, status: 'done',
  arrayAreaM2: 1000, refDenomM2: 10000, refSource: 'list', floorAreaM2: 100000, floorSource: 'registry', reviewed: true, ...over,
});
const batch = (items: BatchItem[]): Batch => ({ id: 'b', name: '목록', createdAt: '2026-01-01T00:00:00Z', items });

describe('requiredRateAt', () => {
  it('서울의 시기별 의무비율을 고른다', () => {
    expect(requiredRateAt('2013-03-31', '서울', 1000).rate).toBeNull();
    expect(requiredRateAt('2013-04-01', '서울', 1000).rate).toBe(0.01);
    expect(requiredRateAt('2016-02-29', '서울', 1000).rate).toBe(0.01);
    expect(requiredRateAt('2016-03-01', '서울', 1000).rate).toBe(0.03);
    expect(requiredRateAt('2021-05-04', '서울', 1000).rate).toBe(0.08);
    expect(requiredRateAt('2024-04-17', '서울', 535).rate).toBe(0.1);
    expect(requiredRateAt('2024-04-17', '서울', null).rate).toBe(0.105);
  });
  it('서울 밖이나 날짜가 없으면 비교하지 않는다', () => {
    expect(requiredRateAt('2020-01-01', '경기', 1000).rate).toBeNull();
    expect(requiredRateAt(null, '서울', 1000).rate).toBeNull();
  });
});

describe('analyzeBatch', () => {
  it('인가일의 계수로 태양광 비율과 채운 몫을 계산한다', () => {
    // 1000㎡ × 95% × 640W ÷ (2.465 × 1.134) = 217.5 kW, × 1358 × 1.56 ÷ (100000 × 230) = 2.00%
    const a = analyzeBatch(batch([item({ firstPermitDate: '2016-04-28', changePermitDate: '2021-08-10' })]));
    const r = a.rows[0];
    expect(r.capacityKw).toBeCloseTo(217.5, 0);
    expect(r).toMatchObject({ buildingAreaM2: 10000, buildingAreaSource: 'list', roofRatio: 0.1 });
    expect(r.change.pvRatio).toBeCloseTo(0.02004, 4);
    expect(r.change.requiredRate).toBe(0.08);
    expect(r.change.share).toBeCloseTo(0.2505, 3);
    expect(r.change.assumed).toBe(false);
    // 2016-04-28: 보정계수 4.14, 분모 526.55 × 1.22
    expect(r.first.pvRatio).toBeCloseTo((217.5 * 1358 * 4.14) / (100000 * 526.55 * 1.22), 3);
    expect(r.first.requiredRate).toBe(0.03);
    expect(r.first.assumed).toBe(true);
    expect(a.summary.change).toMatchObject({ compared: 1, over: 0 });
  });

  it('계산할 수 없는 단지는 이유를 적고 요약에서 뺀다', () => {
    const a = analyzeBatch(batch([
      item({ firstPermitDate: '2010-02-25', changePermitDate: '2020-11-13' }),
      item({ status: 'pending', arrayAreaM2: undefined, firstPermitDate: '2018-01-01', changePermitDate: '2018-01-01' }),
      item({ floorAreaM2: null, firstPermitDate: '2018-01-01', changePermitDate: '2019-01-01' }),
      item({ address: '경기 의정부시 용민로 1', firstPermitDate: '2018-01-01', changePermitDate: '2019-01-01' }),
      item({ arrayAreaM2: 5000, firstPermitDate: '2018-02-12', changePermitDate: '2018-02-12' }),
    ]));
    expect(a.rows[0].first.pvRatio).toBeNull();
    expect(a.rows[0].notes).toContain('2013년 7월 전 인가(계수 없음)');
    expect(a.rows[0].change.share).not.toBeNull();
    expect(a.rows[1].notes).toContain('분석 전');
    expect(a.rows[2].notes).toContain('연면적 없음');
    expect(a.rows[3].change.requiredRate).toBeNull();
    expect(a.rows[3].change.pvRatio).not.toBeNull();
    expect(a.rows[4].notes).toContain('변경인가 없음(최초와 같음)');
    expect(a.rows[4].change.pvRatio! >= 0.05).toBe(true);
    expect(a.measured).toBe(4);
    expect(a.summary.first).toMatchObject({ compared: 1, over: 1 });
    expect(a.summary.change).toMatchObject({ compared: 2, over: 1 });
    expect(a.summary.change.medianRequiredRate).toBeCloseTo(0.06, 5);
  });
});
