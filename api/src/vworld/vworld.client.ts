import area from '@turf/area';
import intersect from '@turf/intersect';
import { featureCollection, polygon as turfPolygon } from '@turf/helpers';
import type { Bbox, LonLat } from '../geo/tile-math.js';
import type { Building } from '../types.js';
import {
  FIELD,
  PARCEL_FIELD,
  buildingsUrl,
  currentBuildingsUrl,
  parcelAtUrl,
  geocodeUrl,
  tileUrl,
} from './vworld.constants.js';

export class TileFetchError extends Error {}

const TIMEOUT_MS = 10000;
const TILE_ATTEMPTS = 3;
const MAX_PAGES = 10;

type Props = Record<string, unknown>;

function str(v: unknown): string {
  return typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
}

/** MultiPolygon/Polygon 좌표에서 바깥 링들을 모은다(구멍은 무시). */
function outerRings(geometry: unknown): LonLat[][] {
  if (!geometry || typeof geometry !== 'object') return [];
  const g = geometry as { type?: string; coordinates?: unknown };
  const parts =
    g.type === 'MultiPolygon'
      ? (g.coordinates as unknown[])
      : g.type === 'Polygon'
        ? [g.coordinates]
        : [];
  const rings: LonLat[][] = [];
  for (const part of parts ?? []) {
    const outer = Array.isArray(part) ? part[0] : null;
    if (Array.isArray(outer) && outer.length > 0) rings.push(outer as LonLat[]);
  }
  return rings;
}

function distinctCount(ring: LonLat[]): number {
  return new Set(ring.map((p) => `${p[0]},${p[1]}`)).size;
}

/** 면적(㎡). 꼭짓점이 3개 미만이면 0. */
function safeArea(ring: LonLat[]): number {
  if (distinctCount(ring) < 3) return 0;
  const closed = closeRing(ring);
  try {
    return area(turfPolygon([closed]));
  } catch {
    return 0;
  }
}

function closeRing(ring: LonLat[]): LonLat[] {
  const f = ring[0]!;
  const l = ring[ring.length - 1]!;
  return f[0] === l[0] && f[1] === l[1] ? ring : [...ring, f];
}

export function toBuilding(feature: unknown, index: number): Building | null {
  if (!feature || typeof feature !== 'object') return null;
  const f = feature as { id?: unknown; properties?: Props; geometry?: unknown };
  let ring: LonLat[] | null = null;
  let best = -1;
  for (const r of outerRings(f.geometry)) {
    const a = safeArea(r);
    if (a > best) {
      best = a;
      ring = r;
    }
  }
  if (!ring) return null;
  const props = f.properties ?? {};
  const bld = str(props[FIELD.name]);
  const dong = str(props[FIELD.dong]);
  const nameParts = [bld, dong && dong !== bld ? dong : ''].filter(Boolean);
  const official = Number(str(props[FIELD.buildingAreaM2]));
  const date = str(props['useapr_day']);
  const height = Number(str(props['height']));
  const floors = Number(str(props['grnd_flr']));
  // 준공 전 윤곽은 층수가 1, 사용승인일이 빈 채로 들어온다(docs/api-notes.md). 그런 층수는 쓰지 않는다.
  const floorsOk = Number.isFinite(floors) && floors >= 1 && !(floors <= 1 && !date);
  return {
    id: str(f.id) || `vworld-${index}`,
    name: nameParts.length ? nameParts.join(' ') : `건물 ${index + 1}`,
    pnu: null,
    ring,
    officialAreaM2: Number.isFinite(official) && official > 0 ? official : null,
    source: 'vworld',
    approvalDate: date || null,
    heightM: Number.isFinite(height) && height > 0 ? height : null,
    floors: floorsOk ? floors : null,
  };
}

function pointInRing(pt: LonLat, ring: LonLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function vertexMean(ring: LonLat[]): LonLat {
  const f = ring[0]!;
  const l = ring[ring.length - 1]!;
  const pts = ring.length > 1 && f[0] === l[0] && f[1] === l[1] ? ring.slice(0, -1) : ring;
  return [
    pts.reduce((s, p) => s + p[0], 0) / pts.length,
    pts.reduce((s, p) => s + p[1], 0) / pts.length,
  ];
}

function overlapM2(a: LonLat[], b: LonLat[]): number {
  try {
    const r = intersect(
      featureCollection([turfPolygon([closeRing(a)]), turfPolygon([closeRing(b)])]),
    );
    return r ? area(r) : 0;
  } catch {
    return 0;
  }
}

/**
 * 도로명주소 건물(최신) 윤곽마다 가장 잘 맞는(겹침 비율 IoU가 가장 큰) 건물정보 윤곽 하나만 '현존'으로 본다.
 * 어느 최신 윤곽에도 짝이 되지 못한(IoU < 0.3) 윤곽에 likelyDemolished를 붙인다.
 * 새 단지 동과 조금 겹치는 옛 건물은 새 동 윤곽에 밀려 철거 추정이 된다.
 * 최신 윤곽을 하나도 못 받았으면(레이어 오류·빈 지역) 아무것도 표시하지 않는다.
 */
export function markDemolished(buildings: Building[], current: LonLat[][], minIou = 0.3): Building[] {
  if (current.length === 0) return buildings;
  const bBoxes = buildings.map((b) => bboxOfRings([b.ring])!);
  const bAreas = buildings.map((b) => safeArea(b.ring));
  const alive = new Set<number>();
  for (const r of current) {
    const x = bboxOfRings([r])!;
    const rArea = safeArea(r);
    let best = -1, bestIou = minIou;
    buildings.forEach((_, k) => {
      const bb = bBoxes[k]!;
      if (x.maxLon < bb.minLon || x.minLon > bb.maxLon || x.maxLat < bb.minLat || x.minLat > bb.maxLat) return;
      const inter = overlapM2(buildings[k]!.ring, r);
      if (inter <= 0) return;
      const iou = inter / (bAreas[k]! + rArea - inter);
      if (iou > bestIou) { bestIou = iou; best = k; }
    });
    if (best >= 0) alive.add(best);
  }
  return buildings.map((b, k) => (alive.has(k) ? b : { ...b, likelyDemolished: true }));
}

/** 사용승인일 비교용: 빈 값은 가장 최근. */
const dateKey = (d: string | null) => d ?? '99999999';

export function pickDefaultSelection(buildings: Building[], parcelRings: LonLat[][]): string[] {
  if (parcelRings.length === 0) return [];
  let alive = buildings.filter(
    (x) => x.ring.length > 0 && parcelRings.some((r) => pointInRing(vertexMean(x.ring), r)),
  );
  const areas = new Map(alive.map((x) => [x.id, safeArea(x.ring)]));
  const valid = (x: Building) => (areas.get(x.id) ?? 0) > 0;

  // 겹침 계산은 한 번만
  const ov = new Map<string, number>();
  const key = (a: Building, b: Building) => `${a.id}\u0000${b.id}`;
  const overlap = (a: Building, b: Building) => {
    const k = key(a, b);
    let v = ov.get(k);
    if (v === undefined) {
      v = overlapM2(a.ring, b.ring);
      ov.set(k, v);
    }
    return v;
  };
  const isDup = (a: Building, b: Building) => {
    const o = overlap(a, b);
    return o >= 0.8 * areas.get(a.id)! && o >= 0.8 * areas.get(b.id)!;
  };

  // 1) 중복 기록
  const removed = new Set<string>();
  for (let i = 0; i < alive.length; i++) {
    for (let j = i + 1; j < alive.length; j++) {
      const a = alive[i]!;
      const b = alive[j]!;
      if (removed.has(a.id) || removed.has(b.id) || !valid(a) || !valid(b)) continue;
      if (!isDup(a, b)) continue;
      const aHas = a.officialAreaM2 !== null;
      const bHas = b.officialAreaM2 !== null;
      let loser: Building;
      if (aHas !== bHas) loser = aHas ? b : a;
      else loser = dateKey(a.approvalDate) >= dateKey(b.approvalDate) ? b : a;
      removed.add(loser.id);
    }
  }
  alive = alive.filter((x) => !removed.has(x.id));

  // 2) 재건축 전 옛 건물
  let cutoff: string | null = null;
  for (let i = 0; i < alive.length; i++) {
    for (let j = i + 1; j < alive.length; j++) {
      const a = alive[i]!;
      const b = alive[j]!;
      if (!valid(a) || !valid(b)) continue;
      if (dateKey(a.approvalDate) === dateKey(b.approvalDate)) continue;
      const o = overlap(a, b);
      if (o < 0.1 * areas.get(a.id)! && o < 0.1 * areas.get(b.id)!) continue;
      if (isDup(a, b)) continue;
      const earlier = dateKey(a.approvalDate) < dateKey(b.approvalDate) ? a : b;
      const d = earlier.approvalDate;
      if (d && (cutoff === null || d > cutoff)) cutoff = d;
    }
  }
  if (cutoff !== null) {
    alive = alive.filter((x) => !(x.approvalDate && x.approvalDate <= cutoff));
  }
  return alive.map((x) => x.id);
}

/** 두 범위를 모두 덮는 범위. */
export function bboxUnion(a: Bbox, b: Bbox): Bbox {
  return {
    minLon: Math.min(a.minLon, b.minLon),
    minLat: Math.min(a.minLat, b.minLat),
    maxLon: Math.max(a.maxLon, b.maxLon),
    maxLat: Math.max(a.maxLat, b.maxLat),
  };
}

/** 두 범위의 겹치는 부분(겹치지 않으면 a). */
export function bboxIntersect(a: Bbox, b: Bbox): Bbox {
  const r = {
    minLon: Math.max(a.minLon, b.minLon),
    minLat: Math.max(a.minLat, b.minLat),
    maxLon: Math.min(a.maxLon, b.maxLon),
    maxLat: Math.min(a.maxLat, b.maxLat),
  };
  return r.minLon < r.maxLon && r.minLat < r.maxLat ? r : a;
}

/** 도형들을 덮는 범위에 marginM만큼 여유를 둔다. 도형이 없으면 null. */
export function bboxOfRings(rings: LonLat[][], marginM = 0): Bbox | null {
  const pts = rings.flat();
  if (pts.length === 0) return null;
  const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const dLat = marginM / 111320;
  const dLon = marginM / (111320 * Math.cos((lat0 * Math.PI) / 180));
  return {
    minLon: Math.min(...pts.map((p) => p[0])) - dLon,
    minLat: Math.min(...pts.map((p) => p[1])) - dLat,
    maxLon: Math.max(...pts.map((p) => p[0])) + dLon,
    maxLat: Math.max(...pts.map((p) => p[1])) + dLat,
  };
}

export function bboxAround(p: LonLat, radiusM: number): Bbox {
  const dLat = radiusM / 111320;
  const dLon = radiusM / (111320 * Math.cos((p[1] * Math.PI) / 180));
  return { minLon: p[0] - dLon, minLat: p[1] - dLat, maxLon: p[0] + dLon, maxLat: p[1] + dLat };
}

interface VworldBody {
  response?: {
    status?: string;
    page?: { total?: string };
    result?: { featureCollection?: { features?: unknown[] } };
  };
}

export class VworldClient {
  constructor(
    private readonly key: string,
    private readonly domain: string,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly tileTimeoutMs: number = TIMEOUT_MS,
  ) {}

  /** URL에 키가 들어 있으므로 오류 메시지에 URL을 싣지 않는다. */
  private async getJson(url: string): Promise<VworldBody['response']> {
    let res: Response;
    try {
      res = await this.fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new Error('VWorld request failed');
    }
    if (!res.ok) throw new Error(`VWorld HTTP ${res.status}`);
    const body = (await res.json()) as VworldBody;
    const status = body.response?.status;
    if (status !== 'OK' && status !== 'NOT_FOUND') throw new Error(`VWorld status ${status}`);
    return body.response;
  }

  async getBuildings(b: Bbox): Promise<Building[]> {
    const features = await this.allFeatures((p) => buildingsUrl(b, this.key, this.domain, p));
    return features.map(toBuilding).filter((x): x is Building => x !== null);
  }

  /** 도로명주소 건물 윤곽(외곽 고리들). */
  async getCurrentRings(b: Bbox): Promise<LonLat[][]> {
    const features = await this.allFeatures((p) => currentBuildingsUrl(b, this.key, this.domain, p));
    return features.flatMap((f) => outerRings((f as { geometry?: unknown } | null)?.geometry));
  }

  private async allFeatures(url: (page: number) => string): Promise<unknown[]> {
    const first = await this.getJson(url(1));
    const features: unknown[] = [];
    if (first?.status === 'OK') {
      features.push(...(first.result?.featureCollection?.features ?? []));
      const pages = Math.min(Number(first.page?.total ?? 1) || 1, MAX_PAGES);
      for (let p = 2; p <= pages; p++) {
        const next = await this.getJson(url(p));
        features.push(...(next?.result?.featureCollection?.features ?? []));
      }
    }
    return features;
  }

  /** 주소 → 좌표. 도로명으로 먼저, 없으면 지번으로 찾는다. 카카오 한도와 무관한 대체 경로. */
  async geocode(address: string): Promise<LonLat | null> {
    for (const type of ['road', 'parcel'] as const) {
      const r = await this.getJson(geocodeUrl(address, type, this.key, this.domain)).catch(() => null);
      const pt = (r as { result?: { point?: { x?: string; y?: string } } } | null)?.result?.point;
      const lon = Number(pt?.x), lat = Number(pt?.y);
      if (r?.status === 'OK' && Number.isFinite(lon) && Number.isFinite(lat)) return [lon, lat];
    }
    return null;
  }

  async getParcelAt(p: LonLat): Promise<{ pnu: string; rings: LonLat[][] } | null> {
    const r = await this.getJson(parcelAtUrl(p, this.key, this.domain));
    const f = r?.status === 'OK' ? r.result?.featureCollection?.features?.[0] : undefined;
    if (!f) return null;
    const feat = f as { properties?: Props; geometry?: unknown };
    const rings = outerRings(feat.geometry);
    if (rings.length === 0) return null;
    return { pnu: str(feat.properties?.[PARCEL_FIELD.pnu]), rings };
  }

  /** signal: 호출 측의 전체 기한. 끝나면 재시도하지 않고 바로 실패한다. */
  async getTile(z: number, x: number, y: number, signal?: AbortSignal): Promise<Buffer> {
    for (let attempt = 1; attempt <= TILE_ATTEMPTS; attempt++) {
      if (signal?.aborted) break;
      try {
        const perTry = AbortSignal.timeout(this.tileTimeoutMs);
        const res = await this.fetchFn(tileUrl(z, x, y, this.key), {
          signal: signal ? AbortSignal.any([signal, perTry]) : perTry,
        });
        const type = res.headers.get('content-type') ?? '';
        if (res.ok && type.startsWith('image/')) {
          return Buffer.from(await res.arrayBuffer());
        }
        await res.body?.cancel().catch(() => {});
      } catch {
        // 재시도
      }
    }
    throw new TileFetchError(`VWorld tile ${z}/${x}/${y} failed after ${TILE_ATTEMPTS} attempts`);
  }
}
