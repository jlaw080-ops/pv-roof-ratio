import { describe, expect, it } from 'vitest';
import { computeFlags, itemsFromCsv, pickDenominator, refreshFromView, parseCsv, runOne, type BatchItem, type RunDeps } from './batch';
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
