/** 건물 높이를 어디서 얻었는지 가려 정한다. 추정한 값은 화면에서 구분해 보여 준다. */
import type { TitleRow } from '../registry/registry.client.js';

/** 층수만 알 때 곱하는 층고(m). 아파트 층고 2.8~3.0 m에 맞춘 가정값이다. */
export const FLOOR_M = 3;

export type HeightSource =
  | 'manual' // 사람이 넣은 값
  | 'registry' // 건축물대장 높이
  | 'registry-floors' // 건축물대장 층수 × 층고
  | 'vworld' // 브이월드 건물 속성의 높이
  | 'vworld-floors' // 브이월드 층수 × 층고
  | 'estimated' // 같은 단지에서 높이를 아는 동들의 가운데값
  | 'unknown';

export interface Height { heightM: number | null; source: HeightSource; floors: number | null }

/** "래미안 101동", "제101동", "101" → "101". 동 번호를 못 읽으면 null. */
export function dongKey(name: string): string | null {
  const t = name.replace(/\s+/g, '');
  // '건물 204'는 이름 없는 윤곽에 앱이 붙인 순번이라 동 번호가 아니다(204동과 짝지으면 안 된다).
  if (/^건물\d+$/.test(t)) return null;
  const m = /(\d+[A-Za-z]?)동?$/.exec(t) ?? /(?:^|[^A-Za-z])([A-Za-z])동$/.exec(t);
  return m ? m[1]!.toUpperCase() : null;
}

/** 동 번호별 표제부. 같은 번호가 여럿이면 건축면적이 큰 쪽을 쓴다. 높이도 층수도 없는 행은 뺀다. */
export function titlesByDong(titles: TitleRow[]): Map<string, TitleRow> {
  const out = new Map<string, TitleRow>();
  for (const t of titles) {
    if (!(t.heightM > 0) && !(t.floors > 0)) continue;
    const k = dongKey(t.dongNm);
    if (!k) continue;
    const cur = out.get(k);
    if (!cur || t.archAreaM2 > cur.archAreaM2) out.set(k, t);
  }
  return out;
}

/** 상가·어린이집처럼 아파트 동보다 훨씬 낮을 수 있는 건물의 이름인가. 단지 가운데값으로 추정하지 않는다. */
export function isAuxiliary(name: string): boolean {
  return /상가|판매|근린|근생|어린이집|유치원|경로당|관리|경비|커뮤니티|주민|공동시설|주차|기계실|전기실|문화시설|학교|교회/.test(name);
}

/**
 * 높이를 모르는 동에 쓸 단지 가운데값(m). 아는 동이 너무 적으면(3개 미만이거나 전체의 3분의 1 미만)
 * 한두 동의 높이를 단지 전체에 씌우게 되므로 null.
 * registry: 짝을 못 지은 대장 표제부. 동 이름이 없는 윤곽뿐이라도 대장에 동별 높이가 있으면 그 가운데값을 쓴다.
 */
export function fallbackHeight(known: number[], total: number, registry: TitleRow[]): number | null {
  if (known.length >= 3 && known.length * 3 >= total) return median(known);
  const dongs = registry
    .filter((t) => !isAuxiliary(t.dongNm) && dongKey(t.dongNm) !== null)
    .map((t) => (t.heightM > 0 ? t.heightM : t.floors * FLOOR_M))
    .filter((h) => h >= 5 * FLOOR_M);
  return dongs.length >= 3 ? median(dongs) : null;
}

export function resolveHeight(
  manual: number | undefined,
  title: TitleRow | undefined,
  vworld: { heightM?: number | null; floors?: number | null } | undefined,
): Height {
  const floors = title && title.floors > 0 ? title.floors : vworld?.floors ?? null;
  if (typeof manual === 'number' && manual > 0) return { heightM: manual, source: 'manual', floors };
  if (title && title.heightM > 0) return { heightM: title.heightM, source: 'registry', floors };
  if (title && title.floors > 0) return { heightM: title.floors * FLOOR_M, source: 'registry-floors', floors };
  if (vworld?.heightM && vworld.heightM > 0) return { heightM: vworld.heightM, source: 'vworld', floors };
  if (vworld?.floors && vworld.floors > 0) return { heightM: vworld.floors * FLOOR_M, source: 'vworld-floors', floors };
  return { heightM: null, source: 'unknown', floors };
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
