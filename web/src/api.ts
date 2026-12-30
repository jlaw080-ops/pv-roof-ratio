import type { Batch, BatchItem, BatchSummary } from './batch';
import type { AdjustState, AnalysisSummary, AnalysisView, Building, EnergyInputs, EnergyView, LonLat } from './types';

const NETWORK_MESSAGE = '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.';
const BAD_RESPONSE_MESSAGE = '서버 응답을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.';

/** 서버가 돌려준 오류. message는 서버의 { message }를 그대로 담는다. 연결 실패는 status 0. */
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const BASE = String(import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

/** 서버 경로(/api/...)를 전체 주소로 바꾼다. 영상·엑셀 주소에도 쓴다. */
export function apiUrl(path: string): string {
  return BASE + path;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), init);
  } catch {
    throw new ApiError(NETWORK_MESSAGE, 0);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const message =
      typeof body === 'object' && body !== null && typeof (body as { message?: unknown }).message === 'string'
        ? (body as { message: string }).message
        : BAD_RESPONSE_MESSAGE;
    throw new ApiError(message, res.status);
  }
  if (body === null) throw new ApiError(BAD_RESPONSE_MESSAGE, res.status);
  return body as T;
}

/** 지우기. 성공은 204(본문 없음). */
async function del(path: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), { method: 'DELETE' });
  } catch {
    throw new ApiError(NETWORK_MESSAGE, 0);
  }
  if (res.ok) return;
  let message = BAD_RESPONSE_MESSAGE;
  try {
    const b = (await res.json()) as { message?: unknown };
    if (typeof b.message === 'string') message = b.message;
  } catch { /* 본문 없음 */ }
  throw new ApiError(message, res.status);
}

export function deleteAnalysis(id: string): Promise<void> {
  return del(`/api/analyses/${encodeURIComponent(id)}`);
}

export function deleteBatch(id: string): Promise<void> {
  return del(`/api/batches/${encodeURIComponent(id)}`);
}

function postJson<T>(path: string, data: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export function geocode(query: string): Promise<{ lon: number; lat: number; addressName: string }> {
  return request(`/api/geocode?query=${encodeURIComponent(query)}`);
}

export interface RegistryView { jibun: string; archAreaM2: number; mainCount: number; titlesSumM2: number; source: 'recap' | 'titles' | 'none'; floor?: { totalM2: number; parkingM2: number; farM2: number } | null }

export function getRegistry(address: string, lon: number | null, lat: number | null): Promise<RegistryView> {
  const q = new URLSearchParams({ address });
  if (lon !== null && lat !== null) { q.set('lon', String(lon)); q.set('lat', String(lat)); }
  return request(`/api/registry?${q}`);
}

export function getBuildings(lon: number, lat: number): Promise<{ buildings: Building[]; defaultSelectedIds: string[] }> {
  return request(`/api/buildings?lon=${encodeURIComponent(lon)}&lat=${encodeURIComponent(lat)}`);
}

export function createAnalysis(address: string, buildings: Building[]): Promise<AnalysisView> {
  return postJson('/api/analyses', { address, buildings });
}

export function runAnalysis(id: string, state: AdjustState): Promise<AnalysisView> {
  return postJson(`/api/analyses/${encodeURIComponent(id)}/run`, state);
}

export function getAnalysis(id: string): Promise<AnalysisView> {
  return request(`/api/analyses/${encodeURIComponent(id)}`);
}

/** 용량·설치비율 가정값 저장. 면적 판정은 다시 하지 않는다. */
export function saveEnergy(id: string, inputs: EnergyInputs): Promise<EnergyView> {
  return request(`/api/analyses/${encodeURIComponent(id)}/energy`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(inputs),
  });
}

/** api/src/shading/shading.service.ts를 옮긴 것. 좌표는 단지 가운데를 원점으로 한 평면 미터(x 동, y 북). */
export type HeightSource = 'manual' | 'registry' | 'registry-floors' | 'vworld' | 'vworld-floors' | 'estimated' | 'unknown';
export interface ShadingBuilding {
  id: string; name: string; role: 'receiver' | 'excluded' | 'neighbor'; ring: Array<[number, number]>;
  heightM: number | null; heightSource: HeightSource; floors: number | null;
}
export interface ShadingResult {
  id: string; name: string; heightM: number; heightSource: HeightSource;
  roofAreaM2: number; roofLoss: number | null; winterShare: number | null;
  goodAreaM2: number; fairAreaM2: number; poorAreaM2: number;
  panelAreaM2: number; panelLoss: number | null;
  panelGoodM2: number; panelFairM2: number; panelPoorM2: number;
  /** 어레이 테두리(평면 미터) */
  panels: Array<Array<[number, number]>>;
  cellM: number;
  /** [x, y, 연간 음영률(천분율), 동지 비트, 춘분 비트, 하지 비트] */
  cells: number[][];
}
export interface ShadingView {
  origin: LonLat; tiltDeg: number;
  assumptions: { floorM: number; beamShare: number; goodLoss: number; fairLoss: number; minAltDeg: number; reachM: number };
  days: Array<{ key: string; label: string; sunUp: boolean[] }>;
  hours: number[];
  buildings: ShadingBuilding[];
  results: ShadingResult[];
  totals: { roofAreaM2: number; goodAreaM2: number; fairAreaM2: number; poorAreaM2: number; roofLoss: number | null; panelAreaM2: number; panelLoss: number | null; panelGoodM2: number; panelFairM2: number; panelPoorM2: number };
  counts: { receivers: number; estimated: number; skipped: number; neighbors: number; unknownNeighbors: number };
  registry: 'ok' | 'none' | 'error' | 'off';
  notes: string[];
}
export function getShading(id: string): Promise<ShadingView> {
  return request(`/api/analyses/${encodeURIComponent(id)}/shading`);
}
/** 사람이 고친 건물 높이(m)를 저장하고 다시 계산한 결과를 받는다. */
export function saveShadingHeights(id: string, heights: Record<string, number>): Promise<ShadingView> {
  return request(`/api/analyses/${encodeURIComponent(id)}/shading/heights`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ heights }),
  });
}

export interface EnergyBasis {
  uses: Array<{ key: string; label: string; kwh: number }>;
  customUse: string;
  regions: Array<{ key: string; factor: number }>;
  pvYield: number;
  pvFactor: number;
  sources: Array<{ label: string; url: string; covers: string }>;
}
export function getEnergyBasis(): Promise<EnergyBasis> {
  return request('/api/energy/basis');
}

export function listAnalyses(): Promise<AnalysisSummary[]> {
  return request('/api/analyses');
}

export function xlsxUrl(id: string): string {
  return apiUrl(`/api/analyses/${encodeURIComponent(id)}/export.xlsx`);
}

export function createBatch(name: string, items: BatchItem[]): Promise<Batch> {
  return postJson('/api/batches', { name, items });
}

export function getBatch(id: string): Promise<Batch> {
  return request(`/api/batches/${encodeURIComponent(id)}`);
}

export function listBatches(): Promise<BatchSummary[]> {
  return request('/api/batches');
}

export function saveBatchItem(id: string, index: number, item: BatchItem): Promise<BatchItem> {
  return request(`/api/batches/${encodeURIComponent(id)}/items/${index}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(item),
  });
}

/** api/src/batches/batches.analysis.ts를 옮긴 것. */
export interface BasisView { date: string | null; requiredRate: number | null; requiredLabel: string; pvRatio: number | null; share: number | null; assumed: boolean }
export interface AnalysisRow {
  index: number; name: string; address: string; region: string | null; households: number | null;
  analysisId: string | null; reviewed: boolean; arrayAreaM2: number | null; capacityKw: number | null;
  floorAreaM2: number | null; floorSource: 'list' | 'registry' | null; first: BasisView; change: BasisView; notes: string[];
}
export interface BasisSummary { compared: number; over: number; medianPvRatio: number | null; medianRequiredRate: number | null; medianShare: number | null }
export interface BatchAnalysis {
  id: string; name: string; total: number; measured: number; rows: AnalysisRow[];
  summary: { first: BasisSummary; change: BasisSummary }; notes: string[];
}
export function getBatchAnalysis(id: string): Promise<BatchAnalysis> {
  return request(`/api/batches/${encodeURIComponent(id)}/analysis`);
}

export function batchXlsxUrl(id: string): string {
  return apiUrl(`/api/batches/${encodeURIComponent(id)}/export.xlsx`);
}

/** 정비구역(정비구역 DB). */
export interface DistrictSummary {
  id: string; name: string; gu: string; bizType: string; stage: string; owner: string;
  areaM2: number | null; lotAddress: string; householdsPlanned: number | null;
  planFloorsAbove: number | null; planFarPct: number | null; contractors: string;
  center: LonLat | null; hasBoundary?: boolean;
}
export interface District extends DistrictSummary { rings: LonLat[][] }

export function searchDistricts(q: string): Promise<DistrictSummary[]> {
  return request(`/api/districts/search?q=${encodeURIComponent(q)}`);
}
export function getDistrict(id: string): Promise<District> {
  return request(`/api/districts/${encodeURIComponent(id)}`);
}
export function getDistrictBuildings(id: string): Promise<{ district: District; buildings: Building[]; defaultSelectedIds: string[] }> {
  return request(`/api/districts/${encodeURIComponent(id)}/buildings`);
}
/** 분석 주소에 붙인 구역 id([SEO-00001])를 읽는다. */
export function districtIdOf(address: string): string | null {
  return /\[((?:SEO|GGI)-\d+)\]\s*$/.exec(address)?.[1] ?? null;
}
