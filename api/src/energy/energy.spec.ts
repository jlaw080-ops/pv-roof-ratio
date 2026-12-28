import { describe, expect, it } from 'vitest';
import { APARTMENT_NOTE, compareRates, computeEnergy, defaultInputs, dutyRateOf, parseInputs, regionFromAddress } from './energy.js';

const NOW = new Date('2026-12-24T00:00:00Z');
const base = defaultInputs('서울 종로구 숭인로8길 80', NOW);
// 계산을 손으로 확인하기 쉬운 모듈: 400W, 2㎡ → 200W/㎡
const easy = { ...base, moduleW: 400, moduleLongMm: 2000, moduleShortMm: 1000, fillPct: 90 };

describe('computeEnergy', () => {
  it('converts area to capacity, removing gaps only from the array outline', () => {
    const v = computeEnergy(easy, { arrayAreaM2: 1000, moduleAreaM2: 700 });
    expect(v.wattPerM2).toBeCloseTo(200, 6);
    expect(v.array.capacityKw).toBeCloseTo(180, 6);
    expect(v.module.capacityKw).toBeCloseTo(140, 6);
    expect(v.array.rawKwh).toBeCloseTo(180 * 1358, 3);
    expect(v.array.ratio).toBeNull(); // 연면적이 없으면 비율은 없다
    expect(v.demandKwh).toBeNull();
  });

  it('computes production over demand', () => {
    const v = computeEnergy({ ...easy, floorAreaM2: 10_000, floorSource: 'manual', regionKey: '경기', useKey: 'office_public' }, { arrayAreaM2: 1000, moduleAreaM2: 700 });
    expect(v.demandKwh).toBeCloseTo(10_000 * 371.66 * 0.99, 3);
    expect(v.array.ratio).toBeCloseTo((180 * 1358 * 0.95) / (10_000 * 371.66 * 0.99), 9);
    expect(v.compare).toMatchObject([{ rate: 0.36 }]);
    expect(v.notes).not.toContain(APARTMENT_NOTE);
    expect(computeEnergy(easy, { arrayAreaM2: 1, moduleAreaM2: 1 }).notes[0]).toBe(APARTMENT_NOTE);
  });

  it('uses the Seoul standard for apartments', () => {
    const v = computeEnergy({ ...easy, floorAreaM2: 10_000, floorSource: 'manual' }, { arrayAreaM2: 1000, moduleAreaM2: 700 });
    expect(v.demandKwh).toBeCloseTo(2_300_000, 3);
    expect(v.array.ratio).toBeCloseTo((180 * 1358 * 0.95) / 2_300_000, 9);
    expect(v.compare.map((c) => c.rate)).toEqual([0.115, 0.11, 0.105]);
  });

  it('uses the coefficients in force on the base date', () => {
    const at = (baseDate: string | null, useKey = 'apartment') => {
      const v = computeEnergy({ ...easy, floorAreaM2: 10_000, floorSource: 'manual', baseDate, useKey }, { arrayAreaM2: 1000, moduleAreaM2: 700 });
      return [v.pvFactor, v.unitUseKwh, v.useFactor];
    };
    expect(at('2013-06-30')).toEqual([null, 526.55, 1.22]);
    expect(at('2013-07-01')).toEqual([4.14, 526.55, 1.22]);
    expect(at('2017-03-31')).toEqual([4.14, 526.55, 1.22]);
    expect(at('2017-04-01')).toEqual([1.56, 526.55, 1]);
    expect(at('2017-09-27')).toEqual([1.56, 526.55, 1]);
    expect(at('2017-09-28')).toEqual([1.56, 230, 1]);
    expect(at('2022-08-16')).toEqual([1.56, 230, 1]);
    expect(at('2022-08-17')).toEqual([0.95, 230, 1]);
    expect(at(null)).toEqual([0.95, 230, 1]);
    expect(at('2015-01-01', 'medical')).toEqual([4.14, 643.52, 1]);
    const old = computeEnergy({ ...easy, floorAreaM2: 10_000, floorSource: 'manual', baseDate: '2015-01-01' }, { arrayAreaM2: 1000, moduleAreaM2: 700 });
    expect(old.array.ratio).toBeCloseTo((180 * 1358 * 4.14) / (10_000 * 526.55 * 1.22), 9);
    const unknown = computeEnergy({ ...easy, floorAreaM2: 10_000, floorSource: 'manual', baseDate: '2010-01-01' }, { arrayAreaM2: 1000, moduleAreaM2: 700 });
    expect([unknown.array.productionKwh, unknown.array.ratio]).toEqual([null, null]);
  });

  it('treats values saved before base dates existed as current', () => {
    const { baseDate: _, ...saved } = { ...easy, floorAreaM2: 10_000, floorSource: 'manual' as const };
    expect(computeEnergy(saved as typeof easy, { arrayAreaM2: 1000, moduleAreaM2: 700 }).pvFactor).toBe(0.95);
    expect(parseInputs(saved)).toMatchObject({ baseDate: null, year: 2026 });
    expect(parseInputs({ ...saved, baseDate: '2016-05-01' })).toMatchObject({ baseDate: '2016-05-01', year: 2016 });
    for (const baseDate of ['2016-02-30', '2016-5-1', '1999-01-01', 20160501]) expect(parseInputs({ ...saved, baseDate })).toBeNull();
  });

  it('corrects the projected area for tilt', () => {
    expect(computeEnergy({ ...easy, tiltDeg: 60 }, { arrayAreaM2: 1000, moduleAreaM2: 0 }).array.capacityKw).toBeCloseTo(360, 6);
  });

  it('needs a value for a custom use', () => {
    const c = { ...easy, floorAreaM2: 100, useKey: 'custom' };
    expect(computeEnergy(c, { arrayAreaM2: 1, moduleAreaM2: 1 }).demandKwh).toBeNull();
    expect(computeEnergy({ ...c, customKwh: 150 }, { arrayAreaM2: 1, moduleAreaM2: 1 }).demandKwh).toBeCloseTo(15_000, 6);
  });
});

describe('regionFromAddress', () => {
  it.each([
    ['서울 종로구 숭인로8길 80', '서울'], ['경기도 광주시 역동 1', '경기'], ['광주광역시 서구 1', '광주'], ['광주 북구 1', '광주'],
    ['세종특별자치시 한누리대로 1', '충남·세종'], ['전북특별자치도 전주시 1', '전북'], ['상계6구역 [SEO-00001]', '서울'],
    ['대구역센트럴자이 (대구 중구 태평로 1)', '대구'], ['래미안 (부산 해운대구 1)', '부산'],
    ['성북구 숭인로8길 80', '서울'], ['은평구 은평터널로 15', '서울'], ['중구 세종대로 1', null], ['강서구 1', null],
    ['강원특별자치도 춘천시 1', null], ['퇴계로 1', null],
  ])('%s → %s', (a, r) => expect(regionFromAddress(a)).toBe(r));
});

describe('dutyRateOf', () => {
  it('follows the year table', () => {
    expect([2021, 2025, 2026, 2027, 2028, 2035].map(dutyRateOf)).toEqual([0.3, 0.34, 0.36, 0.36, 0.38, 0.4]);
    expect(dutyRateOf(2019)).toBeNull();
  });
});

describe('compareRates', () => {
  it('gives the Seoul table only for Seoul apartments, and never guesses a missing year', () => {
    const seoul = { useKey: 'apartment', regionKey: '서울' };
    expect(compareRates({ ...seoul, year: 2024 }).map((c) => c.rate)).toEqual([0.105, 0.1, 0.095]);
    expect(compareRates({ ...seoul, year: 2015 }).map((c) => c.rate)).toEqual([null]);
    expect(compareRates({ ...seoul, year: 2028 }).map((c) => c.rate)).toEqual([null]);
    expect(compareRates({ ...seoul, regionKey: '경기', year: 2026 }).map((c) => c.rate)).toEqual([0.36]);
    expect(compareRates({ ...seoul, useKey: 'medical', year: 2026 }).map((c) => c.rate)).toEqual([0.36]);
  });
});

describe('parseInputs', () => {
  it('keeps known keys and rejects bad values', () => {
    expect(parseInputs({ ...base, extra: 1 })).toEqual(base);
    for (const bad of [{ moduleW: 0 }, { fillPct: 101 }, { tiltDeg: 90 }, { useKey: 'x' }, { regionKey: '달' }, { floorAreaM2: -1 }, { year: 2026.5 }, { moduleW: '640' }]) {
      expect(parseInputs({ ...base, ...bad })).toBeNull();
    }
    expect(parseInputs(null)).toBeNull();
  });
});
