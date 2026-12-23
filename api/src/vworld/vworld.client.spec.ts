import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FIELD } from './vworld.constants.js';
import {
  TileFetchError,
  VworldClient,
  bboxAround,
  markDemolished,
  pickDefaultSelection,
  toBuilding,
} from './vworld.client.js';
import type { LonLat } from '../geo/tile-math.js';
import type { Building } from '../types.js';

const fx = (name: string) =>
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../../test/fixtures', name), 'utf8'));
const buildingsJson = fx('vworld-buildings.json');
const parcelJson = fx('vworld-parcel.json');
const fixtureFeatures = (): unknown[] => buildingsJson.response.result.featureCollection.features;

function feat(props: Record<string, string | number>, ring: LonLat[] | null, id?: string) {
  return {
    type: 'Feature',
    ...(id ? { id } : {}),
    properties: props,
    geometry: ring ? { type: 'MultiPolygon', coordinates: [[ring]] } : null,
  };
}
const sq = (lon: number, lat: number, h = 0.0002): LonLat[] => [
  [lon - h, lat - h],
  [lon + h, lat - h],
  [lon + h, lat + h],
  [lon - h, lat + h],
  [lon - h, lat - h],
];
const b = (id: string, pnu: string | null, lon: number, lat: number): Building => ({
  id,
  name: id,
  pnu,
  ring: sq(lon, lat),
  officialAreaM2: null,
  source: 'vworld',
  approvalDate: null,
});
const shift = (x: Building, k: number): Building => {
  const xs = x.ring.map((p) => p[0]);
  const w = Math.max(...xs) - Math.min(...xs);
  return { ...x, ring: x.ring.map(([lo, la]) => [lo + w * k, la] as LonLat) };
};
const fixtureParcelRings = (): LonLat[][] =>
  parcelJson.response.result.featureCollection.features.flatMap(
    (f: { geometry: { coordinates: LonLat[][][] } }) => f.geometry.coordinates.map((p) => p[0]),
  );
function inRing(pt: LonLat, ring: LonLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const insideParcel = (x: Building) => {
  const pts = x.ring.slice(0, -1);
  const c: LonLat = [
    pts.reduce((s, p) => s + p[0], 0) / pts.length,
    pts.reduce((s, p) => s + p[1], 0) / pts.length,
  ];
  return fixtureParcelRings().some((r) => inRing(c, r));
};

describe('toBuilding', () => {
  const ring = sq(127, 37.5);
  it('converts real fixture features', () => {
    const real = fixtureFeatures().map(toBuilding).filter(Boolean) as Building[];
    expect(real.length).toBeGreaterThan(0);
    for (const x of real) {
      expect(x.ring.length).toBeGreaterThanOrEqual(4);
      expect(x.officialAreaM2 === null || x.officialAreaM2 > 0).toBe(true);
      expect(x.pnu).toBeNull();
      expect(x.source).toBe('vworld');
    }
  });
  it('area, name, geometry rules', () => {
    expect(toBuilding(feat({ [FIELD.buildingAreaM2]: 0 }, ring), 0)!.officialAreaM2).toBeNull();
    expect(toBuilding(feat({ [FIELD.buildingAreaM2]: '' }, ring), 0)!.officialAreaM2).toBeNull();
    expect(toBuilding(feat({ [FIELD.buildingAreaM2]: '123.5' }, ring), 0)!.officialAreaM2).toBe(123.5);
    expect(toBuilding(feat({}, ring), 2)!.name).toBe('건물 3');
    expect(toBuilding(feat({}, null), 0)).toBeNull();
    expect(toBuilding(feat({ bld_nm: ' 가 ', dong_nm: '101동' }, ring), 0)!.name).toBe('가 101동');
    expect(toBuilding(feat({ bld_nm: '가', dong_nm: '가' }, ring), 0)!.name).toBe('가');
    expect(toBuilding(feat({ useapr_day: '' }, ring), 0)!.approvalDate).toBeNull();
    expect(toBuilding(feat({ useapr_day: '20190201' }, ring, 'X.1'), 0)).toMatchObject({
      id: 'X.1',
      approvalDate: '20190201',
    });
    expect(toBuilding(feat({}, ring), 4)!.id).toBe('vworld-4');
  });
  it('uses the largest outer ring', () => {
    const f = {
      properties: {},
      geometry: {
        type: 'MultiPolygon',
        coordinates: [[sq(127, 37.5, 0.0001)], [sq(127.01, 37.5, 0.0003)]],
      },
    };
    expect(toBuilding(f, 0)!.ring[0]).toEqual([127.01 - 0.0003, 37.5 - 0.0003]);
  });
});

describe('pickDefaultSelection', () => {
  const bs = [b('1', 'A', 127.0, 37.5), b('2', 'A', 127.001, 37.5), b('3', 'B', 127.01, 37.5)];
  const parcel: LonLat[][] = [
    [
      [126.9995, 37.4995],
      [127.0015, 37.4995],
      [127.0015, 37.5005],
      [126.9995, 37.5005],
    ],
  ];
  it('filters by parcel', () => {
    expect(pickDefaultSelection(bs, parcel)).toEqual(['1', '2']);
    expect(pickDefaultSelection([], parcel)).toEqual([]);
    expect(pickDefaultSelection(bs, [])).toEqual([]);
  });
  it('keeps one of duplicate records', () => {
    const dupA = { ...b('dupA', null, 127.0, 37.5), officialAreaM2: 300, approvalDate: '20190201' };
    const dupB = { ...b('dupB', null, 127.0, 37.5), officialAreaM2: null, approvalDate: null };
    expect(pickDefaultSelection([dupA, dupB], parcel)).toEqual(['dupA']);
    expect(pickDefaultSelection([dupB, dupA], parcel)).toEqual(['dupA']);
  });
  it('drops pre-rebuild buildings', () => {
    const neu = { ...b('new', null, 127.0, 37.5), approvalDate: null };
    const old = { ...shift(b('old', null, 127.0, 37.5), 0.5), approvalDate: '19800131' };
    const old2 = { ...b('old2', null, 127.0012, 37.5002), approvalDate: '19800131' };
    expect(pickDefaultSelection([neu, old, old2], parcel)).toEqual(['new']);
  });
  it('overlap with the same date is not a rebuild', () => {
    const a = { ...b('a', null, 127.0, 37.5), approvalDate: '19800131' };
    const c = { ...shift(b('c', null, 127.0, 37.5), 0.5), approvalDate: '19800131' };
    expect(pickDefaultSelection([a, c], parcel)).toEqual(['a', 'c']);
  });
  it('ignores degenerate rings', () => {
    const deg = { ...b('deg', null, 127.0, 37.5), ring: [[127, 37.5], [127, 37.5], [127, 37.5]] as LonLat[] };
    expect(() => pickDefaultSelection([deg, bs[0]!], parcel)).not.toThrow();
  });
  it('real fixture: new 101~123동 selected, old 진주아파트 not', () => {
    const real = fixtureFeatures().map(toBuilding).filter(Boolean) as Building[];
    const sel = new Set(pickDefaultSelection(real, fixtureParcelRings()));
    const news = real.filter((x) => /^1(0[1-9]|1\d|2[0-3])동$/.test(x.name) && insideParcel(x));
    expect(news.length).toBe(21);
    expect(news.every((x) => sel.has(x.id))).toBe(true);
    expect(real.some((x) => x.name.startsWith('진주아파트') && sel.has(x.id))).toBe(false);
  });
});

describe('bboxAround', () => {
  it('is ±r metres', () => {
    const bb = bboxAround([127, 37.5], 300);
    expect(bb.maxLat - bb.minLat).toBeCloseTo((600 / 111320), 8);
    expect(bb.maxLon - bb.minLon).toBeCloseTo(600 / (111320 * Math.cos((37.5 * Math.PI) / 180)), 8);
  });
});

const res = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, ...init });

describe('VworldClient', () => {
  it('getBuildings merges all pages and never logs the key', async () => {
    const page = (n: number, total: number, f: unknown[]) => ({
      response: {
        status: 'OK',
        page: { total: String(total), current: String(n) },
        result: { featureCollection: { features: f } },
      },
    });
    const r = sq(127, 37.5);
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(res(page(1, 2, [feat({}, r, 'a')])))
      .mockResolvedValueOnce(res(page(2, 2, [feat({}, r, 'b'), feat({}, null)])));
    const c = new VworldClient('KEY', 'dom', fetchFn as unknown as typeof fetch);
    const out = await c.getBuildings(bboxAround([127, 37.5], 100));
    expect(out.map((x) => x.id)).toEqual(['a', 'b']);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(String(fetchFn.mock.calls[1]![0])).toContain('page=2');
  });
  it('NOT_FOUND → []; other status → throws', async () => {
    const mk = (status: string) =>
      new VworldClient('K', 'd', vi.fn().mockResolvedValue(res({ response: { status } })) as unknown as typeof fetch);
    expect(await mk('NOT_FOUND').getBuildings(bboxAround([127, 37.5], 100))).toEqual([]);
    await expect(mk('ERROR').getBuildings(bboxAround([127, 37.5], 100))).rejects.toThrow();
  });
  it('getParcelAt parses the fixture; null when none', async () => {
    const c = new VworldClient('K', 'd', vi.fn().mockResolvedValue(res(parcelJson)) as unknown as typeof fetch);
    const p = await c.getParcelAt([127.11, 37.518]);
    expect(p!.pnu).toBe(parcelJson.response.result.featureCollection.features[0].properties.pnu);
    expect(p!.rings.length).toBeGreaterThan(0);
    const none = new VworldClient('K', 'd', vi.fn().mockResolvedValue(res({ response: { status: 'NOT_FOUND' } })) as unknown as typeof fetch);
    expect(await none.getParcelAt([0, 0])).toBeNull();
  });
  it('getTile retries twice then throws TileFetchError', async () => {
    const img = () => new Response(Buffer.from([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
    const ok = vi
      .fn()
      .mockResolvedValueOnce(new Response('x', { status: 500 }))
      .mockResolvedValueOnce(new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(img());
    const buf = await new VworldClient('K', 'd', ok as unknown as typeof fetch).getTile(19, 1, 2);
    expect([...buf]).toEqual([1, 2, 3]);
    const bad = vi.fn().mockResolvedValue(new Response('x', { status: 500 }));
    const c = new VworldClient('SECRETKEY', 'd', bad as unknown as typeof fetch);
    const err = await c.getTile(19, 1, 2).catch((e) => e);
    expect(err).toBeInstanceOf(TileFetchError);
    expect(String(err.message)).not.toContain('SECRETKEY');
    expect(bad).toHaveBeenCalledTimes(3);
  });
  it('getTile stops retrying once the caller signal aborts, without leaking the key', async () => {
    const hang = vi.fn(
      (_u: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        }),
    );
    const c = new VworldClient('SECRETKEY', 'd', hang as unknown as typeof fetch, 10_000);
    const t0 = Date.now();
    const err = await c.getTile(19, 1, 2, AbortSignal.timeout(30)).catch((e) => e);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(err).toBeInstanceOf(TileFetchError);
    expect(String(err.message)).not.toContain('SECRETKEY');
    expect(hang).toHaveBeenCalledTimes(1);
  });
  it('getTile per-try timeout is injectable', async () => {
    const hang = vi.fn(
      (_u: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        }),
    );
    const err = await new VworldClient('K', 'd', hang as unknown as typeof fetch, 10).getTile(19, 1, 2).catch((e) => e);
    expect(err).toBeInstanceOf(TileFetchError);
    expect(hang).toHaveBeenCalledTimes(3);
  });
});

describe('markDemolished', () => {
  const sq = (x: number, y: number, d = 0.0002): [number, number][] => [[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]];
  const bld = (id: string, ring: [number, number][]) => ({ id, name: id, pnu: null, ring, officialAreaM2: null, source: 'vworld' as const, approvalDate: null });

  it('최신 도로명주소 건물과 겹치지 않는 윤곽만 철거 추정으로 표시한다', () => {
    const live = bld('live', sq(127, 37.5));
    const gone = bld('gone', sq(127.001, 37.5));
    const out = markDemolished([live, gone], [sq(127.00005, 37.50005)]);
    expect(out.find((b) => b.id === 'live')!.likelyDemolished).toBeUndefined();
    expect(out.find((b) => b.id === 'gone')!.likelyDemolished).toBe(true);
  });

  it('새 동과 조금 겹치는 옛 건물은 새 동 윤곽에 밀려 철거 추정이 된다', () => {
    const neu = bld('new', sq(127, 37.5, 0.0004));
    const old = bld('old', sq(127.0003, 37.5003, 0.0002)); // 새 동 모서리에 걸친 옛 건물
    const out = markDemolished([neu, old], [sq(127, 37.5, 0.0004)]);
    expect(out[0]!.likelyDemolished).toBeUndefined();
    expect(out[1]!.likelyDemolished).toBe(true);
  });

  it('최신 윤곽을 하나도 못 받으면 아무것도 표시하지 않는다', () => {
    const out = markDemolished([bld('a', sq(127, 37.5))], []);
    expect(out[0]!.likelyDemolished).toBeUndefined();
  });
});
