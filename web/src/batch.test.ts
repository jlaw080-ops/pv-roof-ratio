import { describe, expect, it } from 'vitest';
import { computeFlags, dateOf, itemsFromCsv, mergePermitCsv, pickDenominator, refreshFromView, parseCsv, runOne, type BatchItem, type RunDeps } from './batch';
import type { AnalysisView, Building } from './types';

const CSV = `\uFEFF시도,시군구,단지명,구역·조합,유형,준공일,세대수,동수,주소,위도,경도,좌표 정밀도,건축면적(㎡),준공일 기준
서울,송파구,잠실래미안아이파크,잠실진주아파트주택재건축정비사업조합,재건축,2025-12-30,"2,678",23,서울특별시 송파구 올림픽로 393,37.518403,127.111347,단지 좌표(원자료),"20,923",사용승인일(K-apt)
경기,의왕시,,오전나구역,재개발,2026-09-30,733,,경기도 의왕시 오전동 32-5,37.361027,126.982625,근사: 법정동 중심(OSM),,준공일(경기도 통계)
경기,남양주시,,도곡2,재개발,2026-07-03,908,,경기도 남양주시 와부읍 도곡리 981-5,,,미확보,,준공일(경기도 통계)
인천,서구,,빈주소,재건축,,,,,,,미확보,,
`;

describe('parseCsv', () => {
  it('따옴표 안의 쉼표·줄바꿈과 "" 를 다룬다', () => {
    expect(parseCsv('a,"b,c","d""e"\r\n"x\ny",2\n')).toEqual([['a', 'b,c', 'd"e'], ['x\ny', '2']]);
  });
});

describe('itemsFromCsv', () => {
  it('머리줄 이름으로 열을 찾아 단지 목록을 만든다', () => {
    const { items, skipped } = itemsFromCsv(CSV);
    expect(skipped).toBe(1);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({
      name: '잠실래미안아이파크', address: '서울특별시 송파구 올림픽로 393', lat: 37.518403, lon: 127.111347,
      coordPrecise: true, listedAreaM2: 20923, households: 2678, completionDate: '2025-12-30', status: 'pending',
    });
    expect(items[1]).toMatchObject({ name: '오전나구역', coordPrecise: false, listedAreaM2: null });
    expect(items[2]).toMatchObject({ lat: null, lon: null, coordPrecise: false });
  });
});

const view = (over: Partial<AnalysisView['totals']> = {}, notVisible = 0, n = 10): Pick<AnalysisView, 'totals' | 'results' | 'imageCheck'> & { id: string } => ({
  id: 'v1',
  totals: { denominatorM2: 20000, moduleAreaM2: 0, arrayAreaM2: 4000, manualAreaM2: 0, erasedAreaM2: 0, ratioModule: 0.15, ratioArray: 0.2, ...over },
  results: Array.from({ length: n }, (_, i) => ({ id: `b${i}`, included: true })) as AnalysisView['results'],
  imageCheck: { notVisibleIds: Array.from({ length: notVisible }, (_, i) => `b${i}`), uncertainIds: [] },
});
const item: BatchItem = {
  name: '가', address: '주소', lat: 37.5, lon: 127.1, coordPrecise: true, listedAreaM2: 20923,
  completionDate: '2025-12-30', households: 1, status: 'pending',
};
const TODAY = new Date('2026-12-21');

describe('computeFlags', () => {
  it('정상 단지는 표시가 없다', () => {
    expect(computeFlags(item, view(), TODAY)).toEqual([]);
  });
  it('건축면적이 30% 넘게 다르면 다른 단지일 수 있다고 표시', () => {
    expect(computeFlags(item, view({ denominatorM2: 5000 }), TODAY)).toContain('outline_mismatch');
  });
  it('최근 준공인데 안 보이는 동이 많거나 비율이 매우 낮으면 준공 전 영상으로 본다', () => {
    expect(computeFlags(item, view({}, 4), TODAY)).toEqual(['not_visible', 'pre_completion']);
    expect(computeFlags(item, view({ ratioArray: 0.01, arrayAreaM2: 200 }), TODAY)).toEqual(['low_ratio', 'pre_completion']);
    expect(computeFlags({ ...item, completionDate: '2021-12-30' }, view({ ratioArray: 0.01, arrayAreaM2: 200 }), TODAY)).toEqual(['low_ratio']);
  });
});

describe('runOne', () => {
  const b = (id: string): Building => ({ id, name: id, pnu: null, ring: [[0, 0], [1, 0], [1, 1]], officialAreaM2: 100, source: 'vworld', approvalDate: null });
  const deps = (over: Partial<RunDeps> = {}): RunDeps & { calls: string[] } => {
    const calls: string[] = [];
    return {
      calls,
      geocode: async (q) => { calls.push(`geo:${q}`); return { lon: 1, lat: 2 }; },
      getBuildings: async (lon, lat) => { calls.push(`bld:${lon},${lat}`); return { buildings: [b('x'), b('y')], defaultSelectedIds: ['x'] }; },
      createAnalysis: async (addr, bs) => { calls.push(`run:${addr}:${bs.map((z) => z.id).join()}`); return view() as AnalysisView; },
      ...over,
    };
  };

  it('정밀 좌표는 그대로, 기본 선택한 동만 분석해 결과를 적는다', async () => {
    const d = deps();
    const out = await runOne(item, d);
    expect(d.calls).toEqual(['bld:127.1,37.5', 'run:가 (주소):x']);
    expect(out).toMatchObject({ status: 'done', analysisId: 'v1', ratioArray: 0.2, buildingCount: 10, flags: [] });
  });

  it('근사 좌표는 주소로 다시 찾고, 못 찾으면 근사 좌표라도 쓴다', async () => {
    const d = deps();
    await runOne({ ...item, coordPrecise: false }, d);
    expect(d.calls[0]).toBe('geo:주소');
    expect(d.calls[1]).toBe('bld:1,2');
    const d2 = deps({ geocode: async () => { throw new Error('못 찾음'); } });
    const out = await runOne({ ...item, coordPrecise: false }, d2);
    expect(out.status).toBe('done');
  });

  it('건물이 없거나 오류가 나면 실패로 적는다(예외를 던지지 않는다)', async () => {
    const none = await runOne(item, deps({ getBuildings: async () => ({ buildings: [], defaultSelectedIds: [] }) }));
    expect(none).toMatchObject({ status: 'failed', flags: ['no_buildings'] });
    const err = await runOne({ ...item, coordPrecise: false, lat: null, lon: null }, deps({ geocode: async () => { throw new Error('주소를 찾지 못했습니다.'); } }));
    expect(err).toMatchObject({ status: 'failed', error: '주소를 찾지 못했습니다.' });
  });
});

describe('pickDenominator', () => {
  it('prefers the listed area, then the registry, then the outline', () => {
    expect(pickDenominator({ listedAreaM2: 1000, regAreaM2: 900 }, 800)).toEqual({ m2: 1000, source: 'list' });
    expect(pickDenominator({ listedAreaM2: null, regAreaM2: 900 }, 800)).toEqual({ m2: 900, source: 'registry' });
    expect(pickDenominator({ listedAreaM2: null }, 800)).toEqual({ m2: 800, source: 'outline' });
  });
});

describe('refreshFromView', () => {
  it('recomputes the representative ratio from the edited analysis', () => {
    const it0 = { listedAreaM2: 10000, reviewed: false } as BatchItem;
    const v = { totals: { denominatorM2: 8000, moduleAreaM2: 0, arrayAreaM2: 1500, manualAreaM2: 0, erasedAreaM2: 0, ratioModule: 0.1, ratioArray: 0.19 }, results: [] };
    expect(refreshFromView(it0, v)).toMatchObject({ arrayAreaM2: 1500, refDenomM2: 10000, refSource: 'list', ratioRef: 0.15 });
  });
});

describe('인가일·연면적 열', () => {
  const HEAD = '단지명,주소,최초 사업시행인가일,착공 전 마지막 변경인가 신청일,"연면적(㎡, 주차장 제외)"';
  it('날짜 글자를 YYYY-MM-DD로 바꾼다', () => {
    expect(dateOf('2021.8.10')).toBe('2021-08-10');
    expect(dateOf('2021-08-10 00:00:00')).toBe('2021-08-10');
    expect(dateOf('2021-13-10')).toBeNull();
    expect(dateOf('미확인')).toBeNull();
  });
  it('목록 CSV에서 인가일과 연면적을 읽고, 변경 없음이면 최초 인가일을 쓴다', () => {
    const { items } = itemsFromCsv(`${HEAD}\n가,서울 송파구 1,2016-04-28,2021-08-10,"692,316.6"\n나,서울 관악구 2,2017-10-26,변경 없음,\n다,서울 강남구 3,,,`);
    expect(items[0]).toMatchObject({ firstPermitDate: '2016-04-28', changePermitDate: '2021-08-10', floorAreaM2: 692316.6, floorSource: 'list' });
    expect(items[1]).toMatchObject({ firstPermitDate: '2017-10-26', changePermitDate: '2017-10-26' });
    expect(items[1].floorAreaM2).toBeUndefined();
    expect(items[2].firstPermitDate).toBeUndefined();
  });
  it('이미 만든 목록에 이름이나 주소로 찾아 덧붙인다', () => {
    const base: BatchItem[] = [
      { ...item, name: '반포 르엘 아파트', address: '서울 서초구 1', status: 'done', arrayAreaM2: 100 },
      { ...item, name: '흑석자이', address: '서울 동작구 2' },
    ];
    const r = mergePermitCsv(base, `${HEAD}\n반포르엘,,2005-12-19,2018-01-19,\n다른 이름,서울 동작구 2,2015-06-12,2019-04-29,193738.66\n없는 단지,어딘가,2015-01-01,,\n빈 줄 단지,서울 서초구 1,,,`);
    expect(r.changed).toEqual([0, 1]);
    expect(r.unmatched).toEqual(['없는 단지']);
    expect(r.items[0]).toMatchObject({ firstPermitDate: '2005-12-19', changePermitDate: '2018-01-19', status: 'done', arrayAreaM2: 100 });
    expect(r.items[1]).toMatchObject({ floorAreaM2: 193738.66, floorSource: 'list' });
    expect(base[0].firstPermitDate).toBeUndefined();
  });
  it('일괄 분석 때 대장 연면적을 채우되 목록값은 그대로 둔다', async () => {
    const deps: RunDeps = {
      geocode: async () => ({ lon: 127.1, lat: 37.5 }),
      getBuildings: async () => ({ buildings: [{ id: 'b0' } as Building], defaultSelectedIds: ['b0'] }),
      createAnalysis: async () => view() as unknown as AnalysisView,
      registry: async () => ({ archAreaM2: 20000, mainCount: 10, floor: { totalM2: 300000, parkingM2: 100000, farM2: 0 } }),
    };
    expect(await runOne(item, deps)).toMatchObject({ floorAreaM2: 200000, floorSource: 'registry' });
    expect(await runOne({ ...item, floorAreaM2: 5, floorSource: 'list' }, deps)).toMatchObject({ floorAreaM2: 5, floorSource: 'list' });
  });
});
