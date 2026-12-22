import type { AnalysisView, Building } from './types';

// api/src/batches/batches.types.ts를 옮긴 것. 서버 타입이 바뀌면 함께 바꾼다.
export type BatchStatus = 'pending' | 'done' | 'failed';
export interface BatchItem {
  name: string;
  address: string;
  lat: number | null;
  lon: number | null;
  coordPrecise: boolean;
  listedAreaM2: number | null;
  completionDate: string | null;
  households: number | null;
  status: BatchStatus;
  analysisId?: string;
  ratioArray?: number | null;
  ratioModule?: number | null;
  denominatorM2?: number;
  arrayAreaM2?: number;
  regAreaM2?: number | null;
  regMainCount?: number;
  regError?: string;
  /** 대표 분모: 목록 건축면적 → 대장 → 윤곽 면적 순. */
  refDenomM2?: number;
  refSource?: 'list' | 'registry' | 'outline';
  /** 어레이 면적 ÷ 대표 분모 */
  ratioRef?: number | null;
  buildingCount?: number;
  flags?: string[];
  error?: string;
  reviewed?: boolean;
}
export interface Batch { id: string; name: string; createdAt: string; items: BatchItem[] }
export interface BatchSummary { id: string; name: string; createdAt: string; total: number; done: number; failed: number }

/** 검토가 필요한 이유(서버 엑셀의 FLAG_LABELS와 같은 코드). */
export const FLAG_LABELS: Record<string, string> = {
  approx_coord: '좌표를 주소로 다시 찾음',
  area_mismatch: '건축면적이 목록과 크게 다름(다른 단지일 수 있음)',
  pre_completion: '영상이 준공 전으로 보임',
  not_visible: '영상에 안 보이는 동이 많음',
  low_ratio: '설치비율이 매우 낮음',
  no_buildings: '건물을 찾지 못함',
  outline_mismatch: '건물 윤곽 면적이 목록·대장 건축면적과 크게 다름(윤곽 데이터가 옛것일 수 있음)',
  reg_mismatch: '건축물대장 건축면적이 목록과 다름',
};

/** 따옴표("...", "" 이스케이프)를 지원하는 CSV 읽기. 빈 줄은 뺀다. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

const num = (v: string | undefined): number | null => {
  const t = (v ?? '').replace(/,/g, '').trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

export const CSV_NEEDS = ['주소'];

/**
 * 정비사업 목록 CSV를 단지 목록으로 바꾼다. 머리줄의 이름으로 열을 찾는다.
 * 단지명이 비면 구역·조합 이름을 쓰고, 주소가 빈 줄은 뺀다.
 */
export function itemsFromCsv(text: string): { items: BatchItem[]; skipped: number } {
  const rows = parseCsv(text);
  if (rows.length < 2) return { items: [], skipped: 0 };
  const head = rows[0].map((h) => h.trim());
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const iName = col('단지명'), iZone = col('구역·조합', '구역/조합', '구역'), iAddr = col('주소');
  const iLat = col('위도'), iLon = col('경도'), iPrec = col('좌표 정밀도');
  const iArea = col('건축면적(㎡)', '건축면적'), iDate = col('준공일'), iHh = col('세대수');
  if (iAddr < 0) return { items: [], skipped: rows.length - 1 };
  const items: BatchItem[] = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const at = (i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
    const address = at(iAddr);
    if (!address) { skipped++; continue; }
    const lat = num(at(iLat));
    const lon = num(at(iLon));
    items.push({
      name: at(iName) || at(iZone) || address,
      address,
      lat, lon,
      // '단지 좌표'만 믿는다. 법정동 중심 같은 근사 좌표는 주소로 다시 찾는다.
      coordPrecise: lat !== null && lon !== null && at(iPrec).startsWith('단지'),
      listedAreaM2: num(at(iArea)),
      completionDate: at(iDate) || null,
      households: num(at(iHh)),
      status: 'pending',
    });
  }
  return { items, skipped };
}

/** 최근 이 기간 안에 준공한 단지는 영상이 준공 전일 수 있다고 본다. */
const RECENT_DAYS = 730;

/** 대표 분모를 고른다: 목록 건축면적 → 대장 → 윤곽 면적. */
export function pickDenominator(item: Pick<BatchItem, 'listedAreaM2' | 'regAreaM2'>, outlineM2: number): { m2: number; source: 'list' | 'registry' | 'outline' } {
  if (item.listedAreaM2 && item.listedAreaM2 > 0) return { m2: item.listedAreaM2, source: 'list' };
  if (item.regAreaM2 && item.regAreaM2 > 0) return { m2: item.regAreaM2, source: 'registry' };
  return { m2: outlineM2, source: 'outline' };
}

/** 대장 건축면적과 이 비율 넘게 다르면 의심한다. */
const OUTLINE_TOL = 0.25;
const REG_LIST_TOL = 0.1;

export function computeFlags(item: BatchItem, view: Pick<AnalysisView, 'totals' | 'results' | 'imageCheck'>, today = new Date()): string[] {
  const flags: string[] = [];
  if (!item.coordPrecise) flags.push('approx_coord');
  const denom = view.totals.denominatorM2;
  const reg = item.regAreaM2;
  const ref = item.listedAreaM2 && item.listedAreaM2 > 0 ? item.listedAreaM2 : reg;
  if (ref && ref > 0 && Math.abs(denom / ref - 1) > OUTLINE_TOL) flags.push('outline_mismatch');
  if (reg && reg > 0 && item.listedAreaM2 && item.listedAreaM2 > 0 && Math.abs(reg / item.listedAreaM2 - 1) > REG_LIST_TOL) flags.push('reg_mismatch');
  const total = view.results.length;
  const notVisible = view.imageCheck?.notVisibleIds.length ?? 0;
  const manyHidden = total > 0 && notVisible / total >= 0.3;
  if (manyHidden) flags.push('not_visible');
  const ratio = view.totals.arrayAreaM2 / (pickDenominator(item, denom).m2 || 1);
  const low = !Number.isFinite(ratio) || ratio < 0.03;
  if (low) flags.push('low_ratio');
  const done = item.completionDate ? new Date(item.completionDate) : null;
  const recent = done !== null && !Number.isNaN(done.getTime()) && (today.getTime() - done.getTime()) / 86_400_000 < RECENT_DAYS;
  if (recent && (manyHidden || low)) flags.push('pre_completion');
  return flags;
}

export interface RunDeps {
  geocode: (q: string) => Promise<{ lon: number; lat: number }>;
  getBuildings: (lon: number, lat: number) => Promise<{ buildings: Building[]; defaultSelectedIds: string[] }>;
  createAnalysis: (address: string, buildings: Building[]) => Promise<AnalysisView>;
  /** 건축물대장(선택). 실패해도 분석은 계속한다. */
  registry?: (address: string, lon: number | null, lat: number | null) => Promise<{ archAreaM2: number; mainCount: number }>;
}

const NO_BUILDINGS = '이 위치에서 분석할 건물을 찾지 못했습니다.';
const UNKNOWN = '알 수 없는 오류';

/** 한 단지를 자동 분석한다(좌표 → 건물 → 기본 선택 → 분석). 실패해도 예외 대신 실패 결과를 돌려준다. */
export async function runOne(item: BatchItem, deps: RunDeps): Promise<BatchItem> {
  const base: BatchItem = { ...item };
  for (const k of ['analysisId', 'ratioArray', 'ratioModule', 'denominatorM2', 'arrayAreaM2', 'regAreaM2', 'regMainCount', 'regError', 'refDenomM2', 'refSource', 'ratioRef', 'buildingCount', 'flags', 'error'] as const) delete base[k];
  try {
    let lon = item.lon, lat = item.lat;
    if (!item.coordPrecise) {
      try {
        const hit = await deps.geocode(item.address);
        lon = hit.lon; lat = hit.lat;
      } catch (e) {
        if (lon === null || lat === null) throw e; // 주소로 못 찾으면 목록의 근사 좌표라도 쓴다
      }
    }
    if (deps.registry) {
      try {
        const r = await deps.registry(item.address, lon, lat);
        base.regAreaM2 = r.archAreaM2 > 0 ? r.archAreaM2 : null;
        base.regMainCount = r.mainCount;
      } catch (e) {
        base.regError = e instanceof Error && e.message ? e.message.slice(0, 200) : UNKNOWN;
      }
    }
    if (lon === null || lat === null) throw new Error(NO_BUILDINGS);
    const res = await deps.getBuildings(lon, lat);
    const chosen = res.buildings.filter((b) => res.defaultSelectedIds.includes(b.id));
    if (chosen.length === 0) {
      return { ...base, status: 'failed', flags: ['no_buildings'], error: NO_BUILDINGS };
    }
    const view = await deps.createAnalysis(`${item.name} (${item.address})`, chosen);
    return {
      ...base,
      status: 'done',
      analysisId: view.id,
      ratioArray: view.totals.ratioArray,
      ratioModule: view.totals.ratioModule,
      denominatorM2: view.totals.denominatorM2,
      arrayAreaM2: view.totals.arrayAreaM2,
      ...(() => {
        const d = pickDenominator(base, view.totals.denominatorM2);
        return { refDenomM2: d.m2, refSource: d.source, ratioRef: d.m2 > 0 ? view.totals.arrayAreaM2 / d.m2 : null };
      })(),
      buildingCount: view.results.filter((r) => r.included).length,
      flags: computeFlags(base, view),
    };
  } catch (e) {
    return { ...base, status: 'failed', error: e instanceof Error && e.message ? e.message.slice(0, 300) : UNKNOWN };
  }
}

/**
 * 사람이 분석 화면에서 고친 결과(찾을 범위·직접 그리기·지우기)를 목록에 다시 적는다.
 * 검토 표시는 그대로 두고 면적과 비율만 새로 계산한다.
 */
export function refreshFromView(item: BatchItem, view: Pick<AnalysisView, 'totals' | 'results'>): BatchItem {
  const d = pickDenominator(item, view.totals.denominatorM2);
  return {
    ...item,
    ratioArray: view.totals.ratioArray,
    ratioModule: view.totals.ratioModule,
    denominatorM2: view.totals.denominatorM2,
    arrayAreaM2: view.totals.arrayAreaM2,
    refDenomM2: d.m2,
    refSource: d.source,
    ratioRef: d.m2 > 0 ? view.totals.arrayAreaM2 / d.m2 : null,
    buildingCount: view.results.filter((r) => r.included).length,
  };
}
