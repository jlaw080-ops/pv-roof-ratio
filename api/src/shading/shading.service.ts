import { Injectable } from '@nestjs/common';
import { assignManualArrays, AnalysesService } from '../analyses/analyses.service.js';
import { defaultInputs } from '../energy/energy.js';
import type { LonLat } from '../geo/tile-math.js';
import type { TitleRow } from '../registry/registry.client.js';
import { RegistryLookup } from '../registry/registry.controller.js';
import type { Building } from '../types.js';
import { VworldClient, bboxOfRings, markDemolished } from '../vworld/vworld.client.js';
import { FLOOR_M, dongKey, fallbackHeight, isAuxiliary, resolveHeight, titlesByDong, type HeightSource } from './heights.js';
import {
  FAIR_LOSS, GOOD_LOSS, MIN_ALT_DEG, REP_DAYS, REP_HOURS, computeShading, inRing, repSunUp, ringArea,
  type ShadeBuilding, type XY,
} from './shading.js';

/** 단지 둘레에서 주변 건물을 찾는 거리(m). 동지 낮(고도 약 15도 이상)에 100 m 높이 차의 그림자가 닿는 거리에 맞췄다. */
const NEIGHBOR_REACH_M = 300;
/** 높이를 모르는 큰 주변 건물의 대장을 따로 찾는 횟수 상한(필지 수). */
const MAX_NEIGHBOR_PARCELS = 5;
const NEIGHBOR_MIN_AREA_M2 = 150;
/** 화면 평면도에 그릴 주변 건물의 범위(단지 동 둘레, m). 계산에는 NEIGHBOR_REACH_M 안의 건물을 모두 쓴다. */
const NEIGHBOR_VIEW_M = 80;
/**
 * 연간 일사 가운데 직달 일사가 차지하는 몫(가정). 그림자는 직달 일사만 가린다고 보고
 * 발전 손실을 어림할 때 곱한다. 서울 실측에서 산란 일사가 절반 안팎인 점을 참고한 값이다.
 */
export const BEAM_SHARE = 0.55;

export type ShadeRole = 'receiver' | 'excluded' | 'neighbor';

export interface ShadingBuildingView {
  id: string; name: string; role: ShadeRole; ring: XY[];
  heightM: number | null; heightSource: HeightSource; floors: number | null;
}
export interface ShadingResultView {
  id: string; name: string; heightM: number; heightSource: HeightSource;
  roofAreaM2: number; roofLoss: number | null; winterShare: number | null;
  goodAreaM2: number; fairAreaM2: number; poorAreaM2: number;
  panelAreaM2: number; panelLoss: number | null;
  panelGoodM2: number; panelFairM2: number; panelPoorM2: number;
  /** 이 동 옥상의 어레이 테두리(평면 미터). 화면이 음영 구간 위에 겹쳐 그린다. */
  panels: XY[][];
  cellM: number;
  /** [x, y, 연간 음영률(천분율), 동지 비트, 춘분 비트, 하지 비트] */
  cells: number[][];
}
export interface ShadingView {
  origin: LonLat;
  tiltDeg: number;
  assumptions: { floorM: number; beamShare: number; goodLoss: number; fairLoss: number; minAltDeg: number; reachM: number };
  days: Array<{ key: string; label: string; sunUp: boolean[] }>;
  hours: number[];
  buildings: ShadingBuildingView[];
  results: ShadingResultView[];
  totals: {
    roofAreaM2: number; goodAreaM2: number; fairAreaM2: number; poorAreaM2: number;
    roofLoss: number | null; panelAreaM2: number; panelLoss: number | null;
    panelGoodM2: number; panelFairM2: number; panelPoorM2: number;
  };
  counts: { receivers: number; estimated: number; skipped: number; neighbors: number; unknownNeighbors: number };
  registry: 'ok' | 'none' | 'error' | 'off';
  notes: string[];
}

/** 격자와 도형을 비우고, 주변 건물은 목록에서 뺀 요약. 숫자와 높이 출처는 그대로다. */
export function summaryOf(v: ShadingView): ShadingView {
  return {
    ...v,
    buildings: v.buildings.filter((b) => b.role !== 'neighbor').map((b) => ({ ...b, ring: [] })),
    results: v.results.map((r) => ({ ...r, cells: [], panels: [] })),
  };
}

const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

function centroidOf(ring: LonLat[]): LonLat {
  return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
}
const inLonLat = (p: LonLat, ring: LonLat[]) => inRing(p[0], p[1], ring as XY[]);

@Injectable()
export class ShadingService {
  constructor(
    private readonly analyses: AnalysesService,
    private readonly vworld: VworldClient,
    private readonly lookup: RegistryLookup,
  ) {}

  async setHeights(id: string, heights: Record<string, number>): Promise<ShadingView> {
    await this.analyses.setShadingHeights(id, heights);
    return this.get(id);
  }

  async get(id: string): Promise<ShadingView> {
    const row = await this.analyses.row(id);
    const manual = row.state.shadingHeights ?? {};
    const notes: string[] = [];
    const complex = row.buildings.filter((b) => b.ring.length >= 3);
    const notVisible = new Set(row.result.imageCheck?.notVisibleIds ?? []);
    const excluded = new Set(row.state.excludedIds);
    const allPts = complex.flatMap((b) => b.ring);
    const origin: LonLat = allPts.length ? centroidOf(allPts) : [126.978, 37.5665];

    // 대장 조회는 브이월드 조회와 동시에 시작한다(결과는 2)에서 쓴다).
    const registryLookup = this.lookup.enabled
      ? this.lookup.find(row.address.trim(), origin[0], origin[1]).then((v) => ({ v }), () => null)
      : null;

    // 1) 주변 건물(브이월드). 못 받으면 단지 안 동끼리만 계산한다.
    let fetched: Building[] = [];
    const box = bboxOfRings(complex.map((b) => b.ring), NEIGHBOR_REACH_M);
    if (box) {
      try {
        const [all, current] = await Promise.all([
          this.vworld.getBuildings(box),
          this.vworld.getCurrentRings(box).catch(() => [] as LonLat[][]),
        ]);
        fetched = markDemolished(all, current);
      } catch {
        notes.push('브이월드에서 주변 건물을 받지 못해 단지 안 동끼리의 그림자만 계산했습니다.');
      }
    }
    const fetchedById = new Map(fetched.map((b) => [b.id, b]));

    // 2) 단지의 건축물대장(동별 높이·층수)
    let registry: ShadingView['registry'] = 'off';
    let titles = new Map<string, TitleRow>();
    if (registryLookup) {
      const found = await registryLookup;
      titles = titlesByDong(found?.v?.titles ?? []);
      registry = !found ? 'error' : titles.size > 0 ? 'ok' : 'none';
    }
    if (registry === 'error') notes.push('건축물대장 서비스가 응답하지 않아 대장 높이를 쓰지 못했습니다. 잠시 뒤 [다시 계산]을 눌러 주세요.');
    else if (registry !== 'ok') notes.push('건축물대장에서 동별 높이를 찾지 못했습니다. 높이를 직접 넣으면 결과가 정확해집니다.');

    // 3) 단지 안 동의 높이
    const views: ShadingBuildingView[] = [];
    const complexH = complex.map((b) => {
      const key = dongKey(b.name);
      const src = fetchedById.get(b.id) ?? b;
      return resolveHeight(manual[b.id], key ? titles.get(key) : undefined, src);
    });
    const mainIdx = complex.map((_, i) => i).filter((i) => !isAuxiliary(complex[i]!.name));
    const known = mainIdx.filter((i) => complexH[i]!.heightM !== null).map((i) => complexH[i]!.heightM!);
    const fallback = fallbackHeight(known, mainIdx.length, [...titles.values()]);
    const fromFloors = mainIdx.filter((i) => complexH[i]!.source === 'vworld-floors').map((i) => complexH[i]!.floors);
    if (fromFloors.length >= 3 && fromFloors.length === mainIdx.length && new Set(fromFloors).size === 1) {
      notes.push(`브이월드에 모든 동이 ${fromFloors[0]}층으로 똑같이 적혀 있습니다. 실제 층수가 동마다 다르면 단지 안 동끼리의 음영이 빠지니 높이를 확인해 주세요.`);
    }
    let estimated = 0, skipped = 0;
    const toXY = this.projector(origin);
    const shade: ShadeBuilding[] = [];
    const manualArrays = row.state.manualArrays ?? [];
    const assigned = assignManualArrays(manualArrays, complex.filter((b) => !excluded.has(b.id)), row.geo);
    complex.forEach((b, i) => {
      if (notVisible.has(b.id) && excluded.has(b.id)) return; // 영상에 건물이 없던 윤곽은 아예 뺀다
      let h = complexH[i]!;
      const receiver = !excluded.has(b.id);
      if (h.heightM === null && fallback !== null && !isAuxiliary(b.name)) {
        h = { ...h, heightM: fallback, source: 'estimated' };
      }
      if (receiver && h.source === 'estimated') estimated++;
      if (receiver && h.heightM === null) skipped++;
      const ring = b.ring.map(toXY);
      const panels = receiver
        ? [
          ...(row.state.autoOff ? [] : row.result.pvOutlines?.[b.id] ?? []),
          ...manualArrays.filter((m, k) => assigned[k] === b.id && (m.kind ?? 'add') === 'add').map((m) => m.ring),
        ].map((r) => r.map(toXY))
        : [];
      views.push({ id: b.id, name: b.name, role: receiver ? 'receiver' : 'excluded', ring: ring.map(([x, y]) => [round(x), round(y)] as XY), heightM: h.heightM === null ? null : round(h.heightM), heightSource: h.source, floors: h.floors });
      shade.push({ id: b.id, ring, heightM: h.heightM, receiver, panels });
    });

    // 4) 주변 건물: 단지 동과 겹치는 기록(중복·재건축 전 건물)과 철거 추정 건물은 뺀다.
    const complexIds = new Set(complex.map((b) => b.id));
    const complexCentroids = complex.map((b) => centroidOf(b.ring));
    const neighbors = fetched.filter((b) => {
      if (complexIds.has(b.id) || b.likelyDemolished || b.ring.length < 3) return false;
      const c = centroidOf(b.ring);
      if (complex.some((x) => inLonLat(c, x.ring))) return false;
      return !complexCentroids.some((x) => inLonLat(x, b.ring));
    });
    const nH = neighbors.map((b) => resolveHeight(manual[b.id], undefined, b));
    const nXY = neighbors.map((b) => b.ring.map(toXY));
    await this.fillNeighborHeights(neighbors, nH, nXY, manual);
    let unknownNeighbors = 0;
    const cx = shade.flatMap((b) => b.ring.map((p) => p[0])), cy = shade.flatMap((b) => b.ring.map((p) => p[1]));
    const near = { minX: Math.min(...cx) - NEIGHBOR_VIEW_M, maxX: Math.max(...cx) + NEIGHBOR_VIEW_M, minY: Math.min(...cy) - NEIGHBOR_VIEW_M, maxY: Math.max(...cy) + NEIGHBOR_VIEW_M };
    neighbors.forEach((b, i) => {
      const h = nH[i]!;
      if (h.heightM === null) unknownNeighbors++;
      if (nXY[i]!.some(([x, y]) => x >= near.minX && x <= near.maxX && y >= near.minY && y <= near.maxY)) views.push({ id: b.id, name: b.name, role: 'neighbor', ring: nXY[i]!.map(([x, y]) => [round(x), round(y)] as XY), heightM: h.heightM === null ? null : round(h.heightM), heightSource: h.source, floors: h.floors });
      shade.push({ id: b.id, ring: nXY[i]!, heightM: h.heightM, receiver: false });
    });

    // 5) 계산
    const tiltDeg = (row.state.energy ?? defaultInputs(row.address)).tiltDeg;
    const shades = computeShading(shade, { lat: origin[1], lon: origin[0], tiltDeg });
    const panelsOf = new Map(shade.map((b) => [b.id, b.panels ?? []]));
    const nameOf = new Map(views.map((v) => [v.id, v]));
    const results: ShadingResultView[] = shades.map((s) => {
      const v = nameOf.get(s.id)!;
      return {
        id: s.id, name: v.name, heightM: v.heightM!, heightSource: v.heightSource,
        roofAreaM2: round(s.roofAreaM2), roofLoss: s.roofLoss === null ? null : round(s.roofLoss, 4), winterShare: s.winterShare === null ? null : round(s.winterShare, 4),
        goodAreaM2: round(s.goodAreaM2), fairAreaM2: round(s.fairAreaM2), poorAreaM2: round(s.poorAreaM2),
        panelAreaM2: round(s.panelAreaM2), panelLoss: s.panelLoss === null ? null : round(s.panelLoss, 4),
        panelGoodM2: round(s.panelGoodM2), panelFairM2: round(s.panelFairM2), panelPoorM2: round(s.panelPoorM2),
        panels: panelsOf.get(s.id)!.filter((r) => r.length >= 3).map((r) => r.map(([x, y]) => [round(x), round(y)] as XY)),
        cellM: s.cellM,
        cells: s.cells.map((c) => [c.x, c.y, Math.round(c.loss * 1000), c.masks[0]!, c.masks[1]!, c.masks[2]!]),
      };
    });
    const sum = (f: (r: ShadingResultView) => number) => results.reduce((t, r) => t + f(r), 0);
    const roofAreaM2 = sum((r) => r.roofAreaM2);
    const withPanels = results.filter((r) => r.panelLoss !== null && r.panelAreaM2 > 0);
    const panelAreaM2 = withPanels.reduce((t, r) => t + r.panelAreaM2, 0);

    if (estimated > 0) notes.push(`높이를 찾지 못한 ${estimated}개 동은 같은 단지 동들의 높이 가운데값으로 추정했습니다.`);
    if (skipped > 0) notes.push(`${skipped}개 동은 높이를 알 수 없어 계산하지 못했습니다. 높이를 넣어 주세요.`);
    if (unknownNeighbors > 0) notes.push(`주변 건물 ${unknownNeighbors}곳은 높이 자료가 없어 그림자를 만들지 않는 것으로 계산했습니다.`);
    notes.push('옥탑·난간·옥상 설비의 높이 자료가 없어 반영하지 못했습니다. 실제 음영은 이 결과보다 큽니다.');
    notes.push('건물을 윤곽 그대로 세운 기둥으로 보았고, 지형의 높낮이와 수목은 반영하지 않았습니다.');

    return {
      origin,
      tiltDeg,
      assumptions: { floorM: FLOOR_M, beamShare: BEAM_SHARE, goodLoss: GOOD_LOSS, fairLoss: FAIR_LOSS, minAltDeg: MIN_ALT_DEG, reachM: NEIGHBOR_REACH_M },
      days: REP_DAYS.map((d, i) => ({ key: d.key, label: d.label, sunUp: repSunUp(origin[1], origin[0])[i]! })),
      hours: REP_HOURS,
      buildings: views,
      results,
      totals: {
        roofAreaM2: round(roofAreaM2), goodAreaM2: round(sum((r) => r.goodAreaM2)), fairAreaM2: round(sum((r) => r.fairAreaM2)), poorAreaM2: round(sum((r) => r.poorAreaM2)),
        roofLoss: roofAreaM2 > 0 ? round(sum((r) => (r.roofLoss ?? 0) * r.roofAreaM2) / roofAreaM2, 4) : null,
        panelAreaM2: round(panelAreaM2),
        panelGoodM2: round(sum((r) => r.panelGoodM2)), panelFairM2: round(sum((r) => r.panelFairM2)), panelPoorM2: round(sum((r) => r.panelPoorM2)),
        panelLoss: panelAreaM2 > 0 ? round(withPanels.reduce((t, r) => t + r.panelLoss! * r.panelAreaM2, 0) / panelAreaM2, 4) : null,
      },
      counts: { receivers: results.length, estimated, skipped, neighbors: neighbors.length, unknownNeighbors },
      registry,
      notes,
    };
  }

  /** 단지 가운데를 원점으로 한 평면 미터 좌표로 바꾼다(수백 m 범위에서는 오차가 몇 cm다). */
  private projector(origin: LonLat): (p: LonLat) => XY {
    const kx = 111320 * Math.cos((origin[1] * Math.PI) / 180);
    const ky = 110574;
    return (p) => [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * ky];
  }

  /**
   * 높이를 모르는 큰 주변 건물은, 그 건물이 놓인 필지의 건축물대장을 몇 곳만 더 찾아 채운다.
   * 새로 지은 옆 단지는 브이월드에 층수가 비어 있는 일이 많아서다.
   */
  private async fillNeighborHeights(
    neighbors: Building[], heights: ReturnType<typeof resolveHeight>[], xy: XY[][], manual: Record<string, number>,
  ): Promise<void> {
    if (!this.lookup.enabled) return;
    const order = neighbors
      .map((_, i) => i)
      .filter((i) => heights[i]!.heightM === null && ringArea(xy[i]!) >= NEIGHBOR_MIN_AREA_M2)
      .sort((a, b) => ringArea(xy[b]!) - ringArea(xy[a]!));
    let lookups = 0;
    for (const i of order) {
      if (heights[i]!.heightM !== null) continue;
      if (lookups >= MAX_NEIGHBOR_PARCELS) break;
      lookups++;
      const found = await this.lookup.titlesAt(centroidOf(neighbors[i]!.ring)).catch(() => null);
      if (!found) continue;
      const byDong = titlesByDong(found.titles);
      const only = byDong.size === 1 ? [...byDong.values()][0] : undefined;
      for (const k of order) {
        if (heights[k]!.heightM !== null) continue;
        const c = centroidOf(neighbors[k]!.ring);
        if (!found.rings.some((r) => inLonLat(c, r))) continue;
        const key = dongKey(neighbors[k]!.name);
        const t = (key ? byDong.get(key) : undefined) ?? only;
        if (t) heights[k] = resolveHeight(manual[neighbors[k]!.id], t, neighbors[k]);
      }
    }
  }
}
