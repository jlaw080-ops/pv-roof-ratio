// 음영 분석 화면의 계산 없는 도우미(색, 글자, 고친 높이 모으기).
import type { HeightSource, ShadingBuilding } from './api';

/** 연간 음영률(0~1) → 색. 밝은 노랑(음영 없음)에서 짙은 남색(늘 그늘)으로 한 방향으로만 어두워진다. */
const STOPS: Array<[number, [number, number, number]]> = [
  [0, [255, 243, 176]],
  [0.1, [254, 196, 79]],
  [0.3, [236, 112, 20]],
  [0.6, [140, 45, 90]],
  [1, [40, 20, 80]],
];
export function lossColor(loss: number): string {
  const v = Math.max(0, Math.min(1, loss));
  for (let i = 1; i < STOPS.length; i++) {
    const [a, ca] = STOPS[i - 1]!;
    const [b, cb] = STOPS[i]!;
    if (v <= b) {
      const t = (v - a) / (b - a);
      const c = ca.map((x, k) => Math.round(x + (cb[k]! - x) * t));
      return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
    }
  }
  return 'rgb(40, 20, 80)';
}
export const SUNLIT_COLOR = 'rgb(255, 243, 176)';
export const SHADOW_COLOR = 'rgb(58, 46, 110)';
/** 음영 구간(적음/주의/불리)의 색과 이름. 경계값은 서버가 준 가정을 쓴다. */
export const ZONE_COLOR = { good: '#fff1a8', fair: '#f59e42', poor: '#7b2d5b' } as const;
export const PANEL_COLOR = '#1557d6';
export type Zone = keyof typeof ZONE_COLOR;
export function zoneOf(loss: number, goodLoss: number, fairLoss: number): Zone {
  return loss <= goodLoss ? 'good' : loss <= fairLoss ? 'fair' : 'poor';
}

export const LEGEND_STEPS = [0, 0.1, 0.3, 0.6, 1];

/** 대표일의 시각 비트에서 그 시각에 그림자가 졌는가. */
export function shadedAt(mask: number, hourIndex: number): boolean {
  return (mask & (1 << hourIndex)) !== 0;
}

export const SOURCE_LABEL: Record<HeightSource, string> = {
  manual: '직접 입력',
  registry: '대장 높이',
  'registry-floors': '대장 층수로 환산',
  vworld: '브이월드 높이',
  'vworld-floors': '브이월드 층수로 환산',
  estimated: '추정(단지 가운데값)',
  unknown: '자료 없음',
};
/** 실제 높이 자료가 아닌(층수 환산·추정·없음) 출처인가. 화면에서 눈에 띄게 표시한다. */
export function isRoughSource(s: HeightSource): boolean {
  return s !== 'manual' && s !== 'registry' && s !== 'vworld';
}

/** 지금 사람이 넣어 둔 높이들에 한 건을 더하거나(값), 지운다(null). */
export function withHeight(buildings: ShadingBuilding[], id: string, heightM: number | null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const b of buildings) if (b.heightSource === 'manual' && b.heightM !== null && b.id !== id) out[b.id] = b.heightM;
  if (heightM !== null) out[id] = heightM;
  return out;
}

/** 그림 범위: 계산한 동과 그 둘레 margin 미터. */
export function viewBoxOf(buildings: ShadingBuilding[], margin: number): { minX: number; minY: number; w: number; h: number } | null {
  const pts = buildings.filter((b) => b.role !== 'neighbor').flatMap((b) => b.ring);
  if (pts.length === 0) return null;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs) - margin, maxX = Math.max(...xs) + margin;
  const minY = Math.min(...ys) - margin, maxY = Math.max(...ys) + margin;
  return { minX, minY, w: maxX - minX, h: maxY - minY };
}
