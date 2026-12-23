import type { LonLat } from '../geo/tile-math.js';

/** 정비구역 한 곳(화면에 필요한 값만). */
export interface District {
  id: string;
  name: string;
  gu: string;
  bizType: string;
  stage: string;
  owner: string;
  areaM2: number | null;
  lotAddress: string;
  householdsPlanned: number | null;
  planFloorsAbove: number | null;
  planFarPct: number | null;
  contractors: string;
  /** 대표 좌표(구역 가운데). 없으면 null. */
  center: LonLat | null;
  /** 바깥 테두리들(MultiPolygon이면 여러 개). 구멍은 뺀다. */
  rings: LonLat[][];
}

const DEFAULT_URL = 'https://api.github.com/repos/Enerbuild2026/jeongbi-district-db/contents/data/districts.geojson';
/** 정비구역 DB는 매일 갱신되므로 6시간마다 다시 받는다. */
const TTL_MS = 6 * 60 * 60 * 1000;

const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function parseDistricts(geo: unknown): District[] {
  const feats = (geo as { features?: unknown[] })?.features;
  if (!Array.isArray(feats)) throw new Error('정비구역 파일 형식이 올바르지 않습니다.');
  const out: District[] = [];
  for (const f of feats as Array<{ properties?: Record<string, unknown>; geometry?: { type: string; coordinates: unknown } | null }>) {
    const p = f.properties ?? {};
    const id = str(p.district_id);
    if (!id) continue;
    const g = f.geometry;
    let rings: LonLat[][] = [];
    if (g?.type === 'Polygon') rings = [(g.coordinates as LonLat[][])[0]!];
    else if (g?.type === 'MultiPolygon') rings = (g.coordinates as LonLat[][][]).map((poly) => poly[0]!);
    rings = rings.filter((r) => Array.isArray(r) && r.length >= 3).map((r) => r.map(([x, y]) => [x, y] as LonLat));
    const lat = numOrNull(p.lat), lng = numOrNull(p.lng);
    out.push({
      id,
      name: str(p.name),
      gu: str(p.gu),
      bizType: str(p.biz_type),
      stage: str(p.stage),
      owner: str(p.owner),
      areaM2: numOrNull(p.area_sqm),
      lotAddress: str(p.lot_address),
      householdsPlanned: numOrNull(p.plan_households) ?? numOrNull(p.households_planned),
      planFloorsAbove: numOrNull(p.plan_floors_above),
      planFarPct: numOrNull(p.plan_far_pct),
      contractors: str(p.contractors).split('|').filter(Boolean).join(', '),
      center: lat !== null && lng !== null ? [lng, lat] : rings.length ? ringMean(rings[0]!) : null,
      rings,
    });
  }
  return out;
}

function ringMean(r: LonLat[]): LonLat {
  let x = 0, y = 0;
  for (const p of r) { x += p[0]; y += p[1]; }
  return [x / r.length, y / r.length];
}

/** 이름·다른 이름·구에서 찾는다. 띄어쓰기는 무시한다. */
export function searchDistricts(all: District[], q: string, limit = 30): District[] {
  const key = q.replace(/\s+/g, '');
  if (!key) return [];
  const hit = (d: District) => `${d.gu}${d.name}${d.lotAddress}`.replace(/\s+/g, '');
  return all
    .filter((d) => hit(d).includes(key))
    .sort((a, b) => Number(b.name.replace(/\s+/g, '').includes(key)) - Number(a.name.replace(/\s+/g, '').includes(key)) || a.name.localeCompare(b.name, 'ko'))
    .slice(0, limit);
}

export class DistrictsUnavailableError extends Error {}

/**
 * 비공개 정비구역 DB(GitHub)에서 경계 파일을 받아 메모리에 둔다.
 * 토큰은 서버 환경 변수로만 받고, 로그·응답에 내보내지 않는다. 파일은 저장소에 복사하지 않는다(이용 조건).
 */
export class DistrictsStore {
  private cache: { at: number; list: District[] } | null = null;
  private pending: Promise<District[]> | null = null;

  constructor(
    private readonly token: string | undefined,
    private readonly url: string = DEFAULT_URL,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  get enabled(): boolean {
    return !!this.token;
  }

  async all(): Promise<District[]> {
    if (!this.token) throw new DistrictsUnavailableError('정비구역 DB 연결 토큰(JEONGBI_GITHUB_TOKEN)이 설정되지 않았습니다.');
    if (this.cache && Date.now() - this.cache.at < TTL_MS) return this.cache.list;
    this.pending ??= this.load().finally(() => { this.pending = null; });
    try {
      return await this.pending;
    } catch (e) {
      if (this.cache) return this.cache.list; // 받지 못하면 지난 판을 그대로 쓴다.
      throw e;
    }
  }

  async get(id: string): Promise<District | null> {
    return (await this.all()).find((d) => d.id === id) ?? null;
  }

  private async load(): Promise<District[]> {
    const res = await this.fetchFn(this.url, {
      headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/vnd.github.raw', 'User-Agent': 'pv-roof-ratio' },
    });
    if (!res.ok) throw new DistrictsUnavailableError(`정비구역 DB를 받지 못했습니다(HTTP ${res.status}).`);
    const list = parseDistricts(await res.json());
    this.cache = { at: Date.now(), list };
    return list;
  }
}
