import { describe, expect, it, vi } from 'vitest';
import type { AnalysesService } from '../analyses/analyses.service.js';
import type { AnalysisRow } from '../analyses/analyses.repository.js';
import type { RegistryLookup } from '../registry/registry.controller.js';
import type { TitleRow } from '../registry/registry.client.js';
import type { Building, LonLat } from '../types.js';
import type { VworldClient } from '../vworld/vworld.client.js';
import { parseHeights } from './shading.controller.js';
import { ShadingService } from './shading.service.js';

const LAT = 37.5, LON = 127;
const KX = 111320 * Math.cos((LAT * Math.PI) / 180), KY = 110574;
/** 평면 미터 사각형을 경위도 윤곽으로 만든다. */
const box = (x0: number, y0: number, x1: number, y1: number): LonLat[] =>
  ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as Array<[number, number]>).map(([x, y]) => [LON + x / KX, LAT + y / KY]);
const bld = (id: string, name: string, ring: LonLat[], extra: Partial<Building> = {}): Building => ({
  id, name, pnu: null, ring, officialAreaM2: null, source: 'vworld', approvalDate: null, ...extra,
});
const title = (dongNm: string, heightM: number, floors: number): TitleRow => ({
  dongNm, bldNm: '', archAreaM2: 400, floor: { totalM2: 0, parkingM2: 0, farM2: 0 }, purpose: '', useAprDay: '', kind: '주건축물', heightM, floors,
});

function setup(opts: { titles?: TitleRow[]; neighbors?: Building[]; state?: Partial<AnalysisRow['state']>; vworldFails?: boolean; neighborTitles?: TitleRow[] } = {}) {
  const buildings = [bld('a', '101동', box(-10, -10, 10, 10)), bld('b', '102동', box(-10, 30, 10, 50))];
  const row = {
    id: 'x', createdAt: '', address: '서울 어딘가', buildings, imagePath: '',
    geo: { zoom: 19, originX: 0, originY: 0, width: 10, height: 10, mPerPx: 0.24 },
    state: { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [], ...opts.state },
    result: { params: {}, results: [], totals: {}, pvOutlines: { a: [box(-8, -8, 8, -4)] } },
  } as unknown as AnalysisRow;
  const saved: Array<Record<string, number>> = [];
  const analyses = {
    row: async () => row,
    setShadingHeights: async (_: string, h: Record<string, number>) => { saved.push(h); row.state.shadingHeights = h; },
  } as unknown as AnalysesService;
  const vworld = {
    getBuildings: vi.fn(async () => {
      if (opts.vworldFails) throw new Error('x');
      return [...buildings, ...(opts.neighbors ?? [])];
    }),
    getCurrentRings: async () => [],
  } as unknown as VworldClient;
  const titlesAt = vi.fn(async () => ({ rings: [box(-100, -200, 100, -30)], titles: opts.neighborTitles ?? [] }));
  const lookup = {
    enabled: true,
    find: async () => ({ titles: opts.titles ?? [] }),
    titlesAt,
  } as unknown as RegistryLookup;
  return { service: new ShadingService(analyses, vworld, lookup), saved, titlesAt };
}

describe('ShadingService', () => {
  it('대장 높이로 단지 안 동끼리의 음영을 계산하고 패널 자리를 따로 낸다', async () => {
    // 남쪽 101동(90 m)이 북쪽 102동(30 m) 옥상을 가린다.
    const { service } = setup({ titles: [title('101동', 90, 30), title('제102동', 30, 10)] });
    const v = await service.get('x');
    expect(v.registry).toBe('ok');
    const a = v.results.find((r) => r.id === 'a')!;
    const b = v.results.find((r) => r.id === 'b')!;
    expect(a).toMatchObject({ heightM: 90, heightSource: 'registry', roofLoss: 0 });
    expect(a.panelAreaM2).toBeCloseTo(64, 0);
    expect(a.panelLoss).toBe(0);
    expect(b.heightM).toBe(30);
    expect(b.roofLoss!).toBeGreaterThan(0.1);
    expect(b.panelLoss).toBeNull();
    expect(a.panels).toHaveLength(1);
    expect(b.panels).toEqual([]);
    expect(b.cells[0]).toHaveLength(6);
    expect(v.totals.roofAreaM2).toBeCloseTo(800, 0);
    expect(v.totals.goodAreaM2 + v.totals.fairAreaM2 + v.totals.poorAreaM2).toBeCloseTo(800, 0);
    expect(v.totals.panelLoss).toBe(0);
    expect(v.days).toHaveLength(3);
    expect(v.notes.some((n) => n.includes('옥탑'))).toBe(true);
  });

  it('높이를 못 찾은 동은 아는 동의 가운데값으로 추정하고 표시한다', async () => {
    const { service } = setup({ titles: [title('101동', 60, 20), title('103동', 60, 20), title('104동', 60, 20)] });
    const v = await service.get('x');
    expect(v.results.find((r) => r.id === 'b')).toMatchObject({ heightM: 60, heightSource: 'estimated' });
    expect(v.counts.estimated).toBe(1);
    expect(v.notes.some((n) => n.includes('추정'))).toBe(true);
  });

  it('한 동 높이만 알면 나머지를 추정하지 않는다', async () => {
    const { service } = setup({ titles: [title('101동', 60, 20)] });
    const v = await service.get('x');
    expect(v.results.map((r) => r.id)).toEqual(['a']);
    expect(v.counts).toMatchObject({ estimated: 0, skipped: 1 });
  });

  it('높이를 하나도 모르면 계산하지 않고 알린다', async () => {
    const { service } = setup();
    const v = await service.get('x');
    expect(v.results).toHaveLength(0);
    expect(v.counts.skipped).toBe(2);
    expect(v.registry).toBe('none');
  });

  it('주변 건물은 브이월드 높이·층수로 그림자를 만들고, 단지 동과 겹치는 기록은 뺀다', async () => {
    const tower = bld('n1', '옆 건물', box(-10, -50, 10, -30), { heightM: null, floors: 40 });
    const dup = bld('n2', '옛 건물', box(-8, -8, 8, 8), { heightM: 200 });
    const gone = bld('n3', '철거', box(-10, -90, 10, -70), { heightM: 300, likelyDemolished: true });
    const { service } = setup({ titles: [title('101동', 30, 10), title('102동', 30, 10)], neighbors: [tower, dup, gone] });
    const v = await service.get('x');
    expect(v.buildings.filter((x) => x.role === 'neighbor').map((x) => x.id)).toEqual(['n1']);
    expect(v.buildings.find((x) => x.id === 'n1')).toMatchObject({ heightM: 120, heightSource: 'vworld-floors' });
    expect(v.results.find((r) => r.id === 'a')!.roofLoss!).toBeGreaterThan(0.1);
  });

  it('높이를 모르는 큰 주변 건물은 그 필지의 대장으로 채운다', async () => {
    const tower = bld('n1', '201동', box(-10, -60, 10, -40));
    const small = bld('n2', '창고', box(40, -45, 45, -40));
    const { service, titlesAt } = setup({ titles: [title('101동', 30, 10), title('102동', 30, 10)], neighbors: [tower, small], neighborTitles: [title('201동', 100, 33)] });
    const v = await service.get('x');
    expect(titlesAt).toHaveBeenCalledTimes(1);
    expect(v.buildings.find((x) => x.id === 'n1')).toMatchObject({ heightM: 100, heightSource: 'registry' });
    expect(v.counts.unknownNeighbors).toBe(1);
  });

  it('사람이 넣은 높이가 가장 앞서고, 제외한 동은 그림자만 만든다', async () => {
    const { service, saved } = setup({ titles: [title('101동', 30, 10), title('102동', 30, 10)], state: { excludedIds: ['a'] } });
    const v = await service.setHeights('x', { a: 120 });
    expect(saved).toEqual([{ a: 120 }]);
    expect(v.buildings.find((x) => x.id === 'a')).toMatchObject({ role: 'excluded', heightM: 120, heightSource: 'manual' });
    expect(v.results.map((r) => r.id)).toEqual(['b']);
    expect(v.results[0]!.roofLoss!).toBeGreaterThan(0.1);
  });

  it('브이월드가 실패해도 단지 안 동끼리는 계산한다', async () => {
    const { service } = setup({ titles: [title('101동', 90, 30), title('102동', 30, 10)], vworldFails: true });
    const v = await service.get('x');
    expect(v.results).toHaveLength(2);
    expect(v.notes[0]).toContain('주변 건물을 받지 못해');
  });
});

describe('parseHeights', () => {
  it('1~700 m 숫자만 받는다', () => {
    expect(parseHeights({ heights: { a: 88.26 } })).toEqual({ a: 88.3 });
    expect(parseHeights({ heights: {} })).toEqual({});
    for (const bad of [null, {}, { heights: [] }, { heights: { a: '90' } }, { heights: { a: 0 } }, { heights: { a: 900 } }]) {
      expect(() => parseHeights(bad)).toThrow();
    }
  });
});
