import {
  BadGatewayException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import sharp from 'sharp';
import { pointInRing, ringAreaM2, ringCentroid } from '../geo/polygon.js';
import { globalPxToLonLat, lonLatToImagePx, type GeoImage, type LonLat, type Pt } from '../geo/tile-math.js';
import {
  ANALYSIS_ZOOM,
  ImageTooLargeError,
  StitchService,
  bboxOfBuildings,
} from '../imagery/stitch.service.js';
import { computeEnergy, defaultInputs, type EnergyInputs, type EnergyView } from '../energy/energy.js';
import { DISCLAIMER, NOTICE } from '../notices.js';
import { autoAlign } from '../pv/align.js';
import { analyzeBuildings, type AnalyzeItem } from '../pv/analyze.js';
import { paramsFromSensitivity, type RgbImage } from '../pv/classify.js';
import { ownerOutlines } from '../pv/vectorize.js';
import type { AdjustState, AnalysisSummary, AnalysisView, Building, BuildingResult, ImageCheck, ManualArray } from '../types.js';
import { TileFetchError } from '../vworld/vworld.client.js';
import {
  ANALYSES_REPOSITORY,
  ImageNotFoundError,
  type AnalysesRepository,
  type AnalysisRow,
} from './analyses.repository.js';

/**
 * 옥상 윤곽 바깥 이 거리(m)까지도 태양광을 찾는다. 고층 옥상은 영상에서 바닥 윤곽보다 밀려 보이고
 * 자동 맞춤이 빗나가기도 해서, 윤곽만 보면 가장자리 어레이가 빠졌다(수색로 300: 3m·5m에서 어레이 +50%,
 * 3m와 5m 차이는 2%). 분모와 옥상 면적은 그대로 윤곽 기준.
 */
export const PV_SEARCH_MARGIN_M = 4;

export const NOT_FOUND_MESSAGE = '분석 기록을 찾지 못했습니다.';
const TOO_LARGE_MESSAGE = '단지가 너무 넓어 한 번에 분석할 수 없습니다. 건물 선택을 줄여 다시 시도해 주세요.';
const TILE_FAIL_MESSAGE = '브이월드 영상을 받지 못했습니다. 잠시 후 다시 시도해 주세요.';
const BBOX_MARGIN_M = 20;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DEFAULT_STATE: AdjustState = { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] };

interface Computed {
  result: AnalysisRow['result'];
  maskPng: Buffer;
}

/** [0,0]인 동은 빼서 저장한다. */
function nonZero(offsets: Record<string, Pt>): Record<string, Pt> {
  return Object.fromEntries(Object.entries(offsets).filter(([, [x, y]]) => x !== 0 || y !== 0));
}

const toDataUrl = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`;

/** 분모: 건축면적이 0보다 큰 숫자면 그 값, 아니면 윤곽 도형 면적. */
function denominator(b: Building): { denominatorM2: number; denominatorSource: 'official' | 'footprint' } {
  if (typeof b.officialAreaM2 === 'number' && Number.isFinite(b.officialAreaM2) && b.officialAreaM2 > 0) {
    return { denominatorM2: b.officialAreaM2, denominatorSource: 'official' };
  }
  let area = 0;
  try {
    area = ringAreaM2(b.ring);
  } catch {
    area = 0; // 꼭짓점이 3개 미만인 윤곽: 분모 0 → 계산 불가로 합계에서 빠짐
  }
  return { denominatorM2: Number.isFinite(area) ? area : 0, denominatorSource: 'footprint' };
}

function ringPxOf(b: Building, geo: GeoImage, state: AdjustState): Pt[] {
  const [gx, gy] = state.globalOffset;
  const [ox, oy] = state.offsets[b.id] ?? [0, 0];
  return b.ring.map((p) => {
    const [x, y] = lonLatToImagePx(p, geo);
    return [x + gx + ox, y + gy + oy];
  });
}

/**
 * 동별 어레이 테두리를 경위도로 바꾼다. 영상의 어레이는 기울어진 옥상 위에 있으므로,
 * 그 동의 윤곽 이동만큼 되돌려 바닥 윤곽 자리에 놓는다(카카오 참고 지도에 겹쳐 보기용).
 */
export function arrayOutlinesLonLat(
  arrayOwner: Int32Array, items: Array<{ id: string }>, geo: GeoImage, state: AdjustState,
): Record<string, LonLat[][]> {
  const out: Record<string, LonLat[][]> = {};
  const round = (v: number) => Math.round(v * 1e7) / 1e7;
  for (const [owner, rings] of ownerOutlines(arrayOwner, geo.width, geo.height, 1.5)) {
    const id = items[owner - 1].id;
    const [ox, oy] = state.offsets[id] ?? [0, 0];
    const dx = state.globalOffset[0] + ox;
    const dy = state.globalOffset[1] + oy;
    out[id] = rings.map((ring) => ring.map(([x, y]) => {
      const [lon, lat] = globalPxToLonLat([geo.originX + x - dx, geo.originY + y - dy], geo.zoom);
      return [round(lon), round(lat)] as LonLat;
    }));
  }
  return out;
}

/** 직접 그린 도형마다, 넓이 중심이 바닥 윤곽 안에 드는 동을 찾는다(없으면 null). */
export function assignManualArrays(manual: ManualArray[], buildings: Building[], geo: GeoImage): Array<string | null> {
  const footprints = buildings.map((b) => ({ id: b.id, px: b.ring.map((p) => lonLatToImagePx(p, geo)) }));
  return manual.map((m) => {
    if (m.kind === 'detect') return null; // 찾을 범위는 동에 붙이지 않는다
    // 붙일 동을 정해 두었으면(윤곽 밖 4m 여유에서 찾은 오인식 등) 그 동에 붙인다.
    if (m.owner && footprints.some((f) => f.id === m.owner)) return m.owner;
    const c = ringCentroid(m.ring.map((p) => lonLatToImagePx(p, geo)));
    return footprints.find((f) => pointInRing(c, f.px))?.id ?? null;
  });
}

/** 모듈은 진한 빨강, 어레이는 연한 빨강, 직접 그려 더한 곳은 파랑, 지워서 뺀 곳은 회색으로 칠한다. */
async function encodeMask(
  moduleMask: Uint8Array, arrayMask: Uint8Array, manualMask: Uint8Array, erasedMask: Uint8Array, w: number, h: number,
): Promise<Buffer> {
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    if (moduleMask[i] || arrayMask[i]) {
      rgba[4 * i] = 255;
      rgba[4 * i + 3] = moduleMask[i] ? 200 : 90;
    } else if (manualMask[i]) {
      rgba[4 * i + 1] = 120;
      rgba[4 * i + 2] = 255;
      rgba[4 * i + 3] = 130;
    } else if (erasedMask[i]) {
      rgba[4 * i] = 40;
      rgba[4 * i + 1] = 40;
      rgba[4 * i + 2] = 40;
      rgba[4 * i + 3] = 110;
    }
  }
  return sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

async function decodeJpeg(jpeg: Buffer): Promise<RgbImage> {
  const { data, info } = await sharp(jpeg)
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

@Injectable()
export class AnalysesService {
  constructor(
    private readonly stitch: StitchService,
    @Inject(ANALYSES_REPOSITORY) private readonly repo: AnalysesRepository,
  ) {}

  async create(address: string, buildings: Building[]): Promise<AnalysisView> {
    let jpeg: Buffer;
    let geo: GeoImage;
    try {
      const stitched = await this.stitch.stitch(bboxOfBuildings(buildings, BBOX_MARGIN_M), ANALYSIS_ZOOM);
      jpeg = stitched.jpeg;
      geo = stitched.geo;
    } catch (e) {
      if (e instanceof ImageTooLargeError) throw new UnprocessableEntityException(TOO_LARGE_MESSAGE);
      if (e instanceof TileFetchError) throw new BadGatewayException(TILE_FAIL_MESSAGE);
      throw e;
    }
    // 다시 계산할 때와 같은 결과가 나오도록, 저장하는 JPEG를 풀어 그 픽셀로 계산한다.
    const image = await decodeJpeg(jpeg);
    // 영상의 건물 기울어짐 때문에 바닥 윤곽이 옥상에서 밀려 있으므로, 처음 윤곽 위치를 자동으로 맞춘다.
    // 같은 과정에서, 윤곽 자리에 건물 테두리가 보이지 않는 동(건물 데이터와 영상의 시점 차이 등)을 찾아
    // 처음부터 제외하고 표시한다. 사용자가 다시 포함할 수 있다.
    const aligned = autoAlign(
      image,
      buildings.map((b) => ({ id: b.id, ringPx: ringPxOf(b, geo, DEFAULT_STATE) })),
    );
    const imageCheck: ImageCheck = { notVisibleIds: aligned.notVisibleIds, uncertainIds: aligned.uncertainIds };
    const state: AdjustState = {
      ...DEFAULT_STATE,
      offsets: nonZero(aligned.offsets),
      excludedIds: [...aligned.notVisibleIds],
    };
    const computed = await this.compute(image, geo, buildings, state);
    const result = { ...computed.result, autoOffsets: state.offsets, imageCheck };
    const row = await this.repo.create({ address, buildings, geo, state, result }, jpeg, computed.maskPng);
    return this.view(row, computed.maskPng);
  }

  async run(id: string, state: AdjustState): Promise<AnalysisView> {
    const row = await this.load(id);
    const image = await decodeJpeg(await this.stored(() => this.repo.getImage(row.imagePath)));
    const computed = await this.compute(image, row.geo, row.buildings, state);
    const result = { ...computed.result, autoOffsets: row.result.autoOffsets ?? {}, imageCheck: row.result.imageCheck };
    await this.repo.update(id, state, result, computed.maskPng);
    // 계산하는 동안 바뀌었을 수 있으므로 용량 가정값은 지금 저장된 것을 쓴다.
    const energy = (await this.load(id)).state.energy;
    return this.view({ ...row, state: { ...state, ...(energy ? { energy } : {}) }, result }, computed.maskPng);
  }

  /** 용량·설치비율 가정값을 저장한다. 면적 판정은 다시 하지 않는다. */
  async setEnergy(id: string, energy: EnergyInputs): Promise<EnergyView> {
    const row = await this.load(id);
    await this.repo.updateEnergy(id, energy);
    return computeEnergy(energy, row.result.totals);
  }

  /** 저장된 결과와 마스크로 보여 준다. 영상을 풀거나 다시 계산하지 않는다. */
  async get(id: string): Promise<AnalysisView> {
    const row = await this.load(id);
    const maskPng = await this.stored(() => this.repo.getMask(id));
    return this.view(row, maskPng);
  }

  list(): Promise<AnalysisSummary[]> {
    return this.repo.list();
  }

  async image(id: string): Promise<Buffer> {
    const row = await this.load(id);
    return this.stored(() => this.repo.getImage(row.imagePath));
  }

  /** 기록은 있는데 저장 파일이 없으면 404로 안내한다. */
  private async stored(read: () => Promise<Buffer>): Promise<Buffer> {
    try {
      return await read();
    } catch (e) {
      if (e instanceof ImageNotFoundError) throw new NotFoundException(NOT_FOUND_MESSAGE);
      throw e;
    }
  }

  /** 기록과 저장 파일을 지운다. */
  async remove(id: string): Promise<void> {
    const ok = UUID_RE.test(id) && (await this.repo.delete(id));
    if (!ok) throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  private async load(id: string): Promise<AnalysisRow> {
    const row = UUID_RE.test(id) ? await this.repo.get(id) : null;
    if (!row) throw new NotFoundException(NOT_FOUND_MESSAGE);
    return row;
  }

  private async compute(image: RgbImage, geo: GeoImage, buildings: Building[], state: AdjustState): Promise<Computed> {
    const params = paramsFromSensitivity(state.sensitivity);
    const excluded = new Set(state.excludedIds);
    const buildingsPx = buildings.map((b) => ({ ...b, ringPx: ringPxOf(b, geo, state) }));
    const denoms = new Map(buildings.map((b) => [b.id, denominator(b)]));

    // 직접 그린 어레이는 바닥 윤곽 자리(카카오 지도 기준)에 있으므로, 그 동의 윤곽 이동만큼 옮겨 옥상 위에 놓는다.
    const manual = state.manualArrays ?? [];
    // 제외한 동에는 붙이지 않는다: 그 자리 도형은 찾을 범위가 있으면 범위에서 쓴다.
    const assigned = assignManualArrays(manual, buildings.filter((b) => !excluded.has(b.id)), geo);
    const manualPxOf = (id: string, kind: 'add' | 'erase'): Pt[][] => {
      const [ox, oy] = state.offsets[id] ?? [0, 0];
      const dx = state.globalOffset[0] + ox;
      const dy = state.globalOffset[1] + oy;
      return manual
        .filter((m, i) => assigned[i] === id && (m.kind ?? 'add') === kind)
        .map((m) => m.ring.map((p) => {
          const [x, y] = lonLatToImagePx(p, geo);
          return [x + dx, y + dy] as Pt;
        }));
    };
    const items: AnalyzeItem[] = buildingsPx
      .filter((b) => !excluded.has(b.id))
      .map((b) => {
        // 자동 맞춤이 엉뚱한 쪽으로 옮겼을 때를 대비해 옮기기 전 자리에서도 태양광을 찾는다.
        const moved = state.offsets[b.id];
        const base = moved && (moved[0] !== 0 || moved[1] !== 0)
          ? [ringPxOf(b, geo, { ...state, offsets: {} })]
          : [];
        return {
          id: b.id, ringPx: b.ringPx, searchRingsPx: base, denominatorM2: denoms.get(b.id)!.denominatorM2,
          manualPx: manualPxOf(b.id, 'add'), erasePx: manualPxOf(b.id, 'erase'),
        };
      });
    // 찾을 범위: 카카오 지도(바닥 기준)에 그렸으므로 전체 이동만 반영해 영상 위에 놓는다.
    // 어느 동에도 붙지 않은 더하기·지우기 도형은 범위 안에서 쓴다.
    const [gx, gy] = state.globalOffset;
    const toPx = (m: ManualArray): Pt[] => m.ring.map((p) => {
      const [x, y] = lonLatToImagePx(p, geo);
      return [x + gx, y + gy] as Pt;
    });
    const loose = (kind: 'add' | 'erase') => manual.filter((m, i) => assigned[i] === null && (m.kind ?? 'add') === kind).map(toPx);
    manual.forEach((m, i) => {
      if (m.kind !== 'detect') return;
      items.push({ id: `detect:${i}`, ringPx: toPx(m), denominatorM2: 0, detect: true, manualPx: loose('add'), erasePx: loose('erase') });
    });
    const { metrics, totals, moduleMask, arrayMask, manualMask, erasedMask, arrayOwner } = analyzeBuildings(image, items, geo.mPerPx, params, state.autoOff === true, PV_SEARCH_MARGIN_M);
    const byId = new Map(metrics.map((m) => [m.id, m]));
    const detectResults = metrics
      .filter((m) => m.id.startsWith('detect:'))
      .map((m) => ({ index: Number(m.id.slice(7)), areaM2: m.roofAreaM2, moduleAreaM2: m.moduleAreaM2, arrayAreaM2: m.arrayAreaM2 }));

    const results: BuildingResult[] = buildings.map((b) => {
      const d = denoms.get(b.id)!;
      const m = excluded.has(b.id) ? undefined : byId.get(b.id);
      if (!m) {
        return {
          id: b.id, name: b.name, ...d, included: false,
          roofAreaM2: 0, moduleAreaM2: 0, arrayAreaM2: 0, manualAreaM2: 0, erasedAreaM2: 0,
          ratioModule: null, ratioArray: null, shadowShare: null, lowConfidence: false,
        };
      }
      return { ...m, name: b.name, ...d, included: true };
    });

    const maskPng = await encodeMask(moduleMask, arrayMask, manualMask, erasedMask, image.width, image.height);
    const pvOutlines = arrayOutlinesLonLat(arrayOwner, items, geo, state);
    return { result: { params, results, totals, pvOutlines, detectResults }, maskPng };
  }

  private view(row: AnalysisRow, maskPng: Buffer): AnalysisView {
    return {
      id: row.id,
      createdAt: row.createdAt,
      address: row.address,
      geo: row.geo,
      imageUrl: `/api/analyses/${row.id}/image`,
      maskPng: toDataUrl(maskPng),
      params: row.result.params,
      state: row.state,
      buildings: row.buildings.map((b) => ({ ...b, ringPx: ringPxOf(b, row.geo, row.state) })),
      // 예전 기록에는 직접 그린 면적이 없으므로 0으로 채운다.
      results: row.result.results.map((r) => ({ ...r, manualAreaM2: r.manualAreaM2 ?? 0, erasedAreaM2: r.erasedAreaM2 ?? 0 })),
      totals: { ...row.result.totals, manualAreaM2: row.result.totals.manualAreaM2 ?? 0, erasedAreaM2: row.result.totals.erasedAreaM2 ?? 0, detectAreaM2: row.result.totals.detectAreaM2 ?? 0 },
      detectResults: row.result.detectResults ?? [],
      autoOffsets: row.result.autoOffsets ?? {},
      imageCheck: row.result.imageCheck ?? { notVisibleIds: [], uncertainIds: [] },
      pvOutlines: row.result.pvOutlines ?? {},
      manualAssignedIds: assignManualArrays(row.state.manualArrays ?? [], row.buildings.filter((b) => !row.state.excludedIds.includes(b.id)), row.geo),
      energy: computeEnergy(row.state.energy ?? defaultInputs(row.address), row.result.totals),
      notice: NOTICE,
      disclaimer: DISCLAIMER,
    };
  }
}
