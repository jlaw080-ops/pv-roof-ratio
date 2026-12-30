/**
 * 옥상 음영 계산(순수 함수). 건물을 "윤곽을 높이만큼 세운 기둥"으로 보고,
 * 옥상의 격자점마다 해 쪽으로 선을 그어 더 높은 건물에 걸리는지 본다.
 * 좌표는 단지 가운데를 원점으로 한 평면 미터(x 동쪽, y 북쪽).
 */
import { clearSkyDni, dayOfYear, incidenceCos, sunPosition, type SunPos } from './sun.js';

export type XY = [number, number];

export interface ShadeBuilding {
  id: string;
  ring: XY[];
  /** 지붕 높이(m). null이면 그림자를 만들지 않는다. */
  heightM: number | null;
  /** 옥상 음영을 계산할 동인가(단지 안의 포함한 동). */
  receiver: boolean;
  /** 이 동 옥상의 태양광 어레이 테두리. */
  panels?: XY[][];
}

export interface ShadeOptions {
  lat: number;
  lon: number;
  /** 패널 경사(도, 정남향 가정). 0이면 수평면. */
  tiltDeg: number;
  /** 옥상 격자점 수 상한(넘으면 격자를 키운다). */
  maxRoofPoints?: number;
  maxPanelPoints?: number;
}

/** 대표일(동지·춘분·하지)과 그날 보여 줄 시각(시계 시각). */
export const REP_DAYS = [
  { key: 'winter', label: '동지(12월 21일)', month: 12, day: 21 },
  { key: 'equinox', label: '춘분(3월 21일)', month: 3, day: 21 },
  { key: 'summer', label: '하지(6월 21일)', month: 6, day: 21 },
] as const;
export const REP_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
/** 이보다 낮은 해는 계산하지 않는다(일사가 약하고 먼 지형·건물의 영향이 커서). */
export const MIN_ALT_DEG = 5;
/** 연간 음영률이 이 값 이하인 옥상을 '음영 적음', GOOD~FAIR 사이를 '주의'로 나눈다. */
export const GOOD_LOSS = 0.1;
export const FAIR_LOSS = 0.3;

export interface ShadeCell {
  x: number;
  y: number;
  /** 연간 직달 일사 가운데 그림자에 가려지는 몫(0~1). */
  loss: number;
  /** 대표일별 시각 비트(REP_HOURS 순서, 1이면 그 시각에 그림자). */
  masks: number[];
}

export interface BuildingShade {
  id: string;
  cellM: number;
  cells: ShadeCell[];
  roofAreaM2: number;
  /** 옥상 전체의 연간 직달 음영률(0~1). 격자점이 없으면 null. */
  roofLoss: number | null;
  /** 동지 9~15시에 그림자가 진 옥상 면적 비율(시각 평균). */
  winterShare: number | null;
  /** 연간 음영률 GOOD_LOSS 이하 / GOOD~FAIR / FAIR 초과인 옥상 면적(㎡). */
  goodAreaM2: number;
  fairAreaM2: number;
  poorAreaM2: number;
  panelAreaM2: number;
  /** 지금 패널 자리의 연간 직달 음영률. 패널이 없으면 null. */
  panelLoss: number | null;
  /** 패널 면적을 음영 구간(적음/주의/불리)으로 나눈 값(㎡). */
  panelGoodM2: number;
  panelFairM2: number;
  panelPoorM2: number;
}

export function ringArea(ring: XY[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  return Math.abs(a) / 2;
}

export function inRing(x: number, y: number, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0], yi = ring[i]![1], xj = ring[j]![0], yj = ring[j]![1];
    if (yi > y !== yj > y && x < xi + ((y - yi) * (xj - xi)) / (yj - yi)) inside = !inside;
  }
  return inside;
}

interface Box { minX: number; minY: number; maxX: number; maxY: number }
function boxOf(ring: XY[]): Box {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of ring) {
    if (x < b.minX) b.minX = x;
    if (x > b.maxX) b.maxX = x;
    if (y < b.minY) b.minY = y;
    if (y > b.maxY) b.maxY = y;
  }
  return b;
}

/** 선분 a→b가 다각형의 변과 만나는가. */
function segmentHitsRing(ax: number, ay: number, bx: number, by: number, ring: XY[]): boolean {
  const dx = bx - ax, dy = by - ay;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const cx = ring[j]![0], cy = ring[j]![1];
    const ex = ring[i]![0] - cx, ey = ring[i]![1] - cy;
    const den = dx * ey - dy * ex;
    if (den === 0) continue;
    const t = ((cx - ax) * ey - (cy - ay) * ex) / den;
    if (t < 0 || t > 1) continue;
    const u = ((cx - ax) * dy - (cy - ay) * dx) / den;
    if (u >= 0 && u <= 1) return true;
  }
  return false;
}

/** 격자 간격 cell로 다각형 안의 점들을 만든다(칸의 가운데). */
export function gridPoints(rings: XY[][], cell: number): XY[] {
  const out: XY[] = [];
  const seen = new Set<string>();
  for (const ring of rings) {
    if (ring.length < 3) continue;
    const b = boxOf(ring);
    const i0 = Math.floor(b.minX / cell), i1 = Math.ceil(b.maxX / cell);
    const j0 = Math.floor(b.minY / cell), j1 = Math.ceil(b.maxY / cell);
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const x = (i + 0.5) * cell, y = (j + 0.5) * cell;
        if (!inRing(x, y, ring)) continue;
        const k = `${i},${j}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push([x, y]);
      }
    }
  }
  return out;
}

interface Sample { sun: SunPos; ux: number; uy: number; tan: number; weight: number; rep: number; bit: number }

/** 연간 가중치용 표본(달마다 21일, 30분 간격)과 대표일의 시각 표본. */
export function sunSamples(lat: number, lon: number, tiltDeg: number): Sample[] {
  const out: Sample[] = [];
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const make = (doy: number, h: number, weightOf: (s: SunPos) => number, rep: number, bit: number) => {
    const sun = sunPosition(lat, lon, doy, h);
    if (sun.altDeg < MIN_ALT_DEG) return;
    const az = (sun.azDeg * Math.PI) / 180;
    out.push({ sun, ux: Math.sin(az), uy: Math.cos(az), tan: Math.tan((sun.altDeg * Math.PI) / 180), weight: weightOf(sun), rep, bit });
  };
  for (let m = 1; m <= 12; m++) {
    const doy = dayOfYear(m, 21);
    for (let h = 4.25; h < 21; h += 0.5) {
      make(doy, h, (s) => clearSkyDni(s.altDeg) * incidenceCos(s, tiltDeg) * 0.5 * days[m - 1]!, -1, 0);
    }
  }
  REP_DAYS.forEach((d, r) => REP_HOURS.forEach((h, bit) => make(dayOfYear(d.month, d.day), h, () => 0, r, bit)));
  return out.filter((s) => s.rep >= 0 || s.weight > 0);
}

/** 대표일 r의 bit번째 시각에 해가 떠 있는가(MIN_ALT_DEG 이상). 화면이 '해 없음'을 구분하는 데 쓴다. */
export function repSunUp(lat: number, lon: number): boolean[][] {
  return REP_DAYS.map((d) => REP_HOURS.map((h) => sunPosition(lat, lon, dayOfYear(d.month, d.day), h).altDeg >= MIN_ALT_DEG));
}

export function computeShading(buildings: ShadeBuilding[], opt: ShadeOptions): BuildingShade[] {
  const receivers = buildings.filter((b) => b.receiver && b.heightM !== null && b.ring.length >= 3);
  const casters = buildings.filter((b) => b.heightM !== null && b.heightM > 0 && b.ring.length >= 3).map((b) => ({ b, box: boxOf(b.ring) }));
  const samples = sunSamples(opt.lat, opt.lon, opt.tiltDeg);
  const totalWeight = samples.reduce((s, x) => s + x.weight, 0);

  const roofTotal = receivers.reduce((s, b) => s + ringArea(b.ring), 0);
  const panelTotal = receivers.reduce((s, b) => s + (b.panels ?? []).reduce((t, r) => t + ringArea(r), 0), 0);
  const roofCell = Math.max(1.5, Math.sqrt(roofTotal / (opt.maxRoofPoints ?? 6000)));
  const panelCell = Math.max(1, Math.sqrt(panelTotal / (opt.maxPanelPoints ?? 4000)));

  // 겨울 9~15시에 해당하는 비트
  const winterBits = REP_HOURS.map((h, i) => (h >= 9 && h <= 15 ? i : -1)).filter((i) => i >= 0);

  return receivers.map((r) => {
    const h = r.heightM!;
    const rBox = boxOf(r.ring);
    const roofPts = gridPoints([r.ring], roofCell);
    const panelRings = (r.panels ?? []).filter((p) => p.length >= 3);
    const panelPts = gridPoints(panelRings, panelCell);
    const pts = [...roofPts, ...panelPts];
    const n = pts.length;
    const lossW = new Float64Array(n);
    const masks = pts.map(() => [0, 0, 0]);
    const higher = casters.filter((c) => c.b.id !== r.id && c.b.heightM! > h + 0.5);
    const shaded = new Uint8Array(n);

    for (const s of samples) {
      shaded.fill(0);
      for (const c of higher) {
        // 이 높이 차로 그림자가 닿는 거리. 그림자는 해 반대쪽으로 뻗는다.
        const len = (c.b.heightM! - h) / s.tan;
        const sx = -s.ux * len, sy = -s.uy * len;
        const minX = Math.min(c.box.minX, c.box.minX + sx), maxX = Math.max(c.box.maxX, c.box.maxX + sx);
        const minY = Math.min(c.box.minY, c.box.minY + sy), maxY = Math.max(c.box.maxY, c.box.maxY + sy);
        if (maxX < rBox.minX || minX > rBox.maxX || maxY < rBox.minY || minY > rBox.maxY) continue;
        for (let i = 0; i < n; i++) {
          if (shaded[i]) continue;
          const px = pts[i]![0], py = pts[i]![1];
          if (px < minX || px > maxX || py < minY || py > maxY) continue;
          if (segmentHitsRing(px, py, px + s.ux * len, py + s.uy * len, c.b.ring) || inRing(px, py, c.b.ring)) shaded[i] = 1;
        }
      }
      for (let i = 0; i < n; i++) {
        if (!shaded[i]) continue;
        if (s.rep >= 0) masks[i]![s.rep]! |= 1 << s.bit;
        else lossW[i]! += s.weight;
      }
    }

    const lossOf = (i: number) => (totalWeight > 0 ? lossW[i]! / totalWeight : 0);
    const roofAreaM2 = ringArea(r.ring);
    const nr = roofPts.length;
    const perPt = nr > 0 ? roofAreaM2 / nr : 0;
    let sum = 0, good = 0, fair = 0, poor = 0, winter = 0;
    const cells: ShadeCell[] = [];
    for (let i = 0; i < nr; i++) {
      const l = lossOf(i);
      sum += l;
      if (l <= GOOD_LOSS) good++;
      else if (l <= FAIR_LOSS) fair++;
      else poor++;
      for (const b of winterBits) if (masks[i]![0]! & (1 << b)) winter++;
      cells.push({ x: Math.round(pts[i]![0] * 10) / 10, y: Math.round(pts[i]![1] * 10) / 10, loss: Math.round(l * 1000) / 1000, masks: masks[i]! });
    }
    let pSum = 0, pGood = 0, pFair = 0, pPoor = 0;
    for (let i = nr; i < n; i++) {
      const l = lossOf(i);
      pSum += l;
      if (l <= GOOD_LOSS) pGood++;
      else if (l <= FAIR_LOSS) pFair++;
      else pPoor++;
    }
    const np = n - nr;
    const panelAreaM2 = panelRings.reduce((t, p) => t + ringArea(p), 0);
    const perPanelPt = np > 0 ? panelAreaM2 / np : 0;
    return {
      id: r.id,
      cellM: Math.round(roofCell * 100) / 100,
      cells,
      roofAreaM2,
      roofLoss: nr > 0 ? sum / nr : null,
      winterShare: nr > 0 ? winter / (nr * winterBits.length) : null,
      goodAreaM2: good * perPt,
      fairAreaM2: fair * perPt,
      poorAreaM2: poor * perPt,
      panelAreaM2,
      panelLoss: np > 0 ? pSum / np : null,
      panelGoodM2: pGood * perPanelPt,
      panelFairM2: pFair * perPanelPt,
      panelPoorM2: pPoor * perPanelPt,
    };
  });
}
