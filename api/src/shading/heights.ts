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
