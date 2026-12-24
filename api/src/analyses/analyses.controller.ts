import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  StreamableFile,
} from '@nestjs/common';
import type { LonLat } from '../geo/tile-math.js';
import { parseInputs, type EnergyView } from '../energy/energy.js';
import { buildWorkbook } from '../export/xlsx.js';
import type { AdjustState, AnalysisSummary, AnalysisView, Building } from '../types.js';
import { AnalysesService } from './analyses.service.js';

const ADDRESS_MESSAGE = '주소를 입력해 주세요.';
const EMPTY_BUILDINGS_MESSAGE = '분석할 건물을 한 개 이상 선택해 주세요.';
const BAD_BUILDING_MESSAGE = '건물 정보가 올바르지 않습니다.';
const BAD_STATE_MESSAGE = '설정 값이 올바르지 않습니다.';

const BAD_ENERGY_MESSAGE = '용량·설치비율 가정값이 올바르지 않습니다.';

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPair = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);

function isBuilding(v: unknown): v is Building {
  return (
    isObj(v) &&
    typeof v.id === 'string' &&
    v.id !== '' &&
    typeof v.name === 'string' &&
    Array.isArray(v.ring) &&
    v.ring.length > 0 &&
    v.ring.every(isPair) &&
    (v.officialAreaM2 === null || isNum(v.officialAreaM2))
  );
}

function parseCreate(body: unknown): { address: string; buildings: Building[] } {
  const b = isObj(body) ? body : {};
  if (typeof b.address !== 'string' || b.address.trim() === '') {
    throw new BadRequestException(ADDRESS_MESSAGE);
  }
  if (!Array.isArray(b.buildings) || b.buildings.length === 0) {
    throw new BadRequestException(EMPTY_BUILDINGS_MESSAGE);
  }
  if (!b.buildings.every(isBuilding)) throw new BadRequestException(BAD_BUILDING_MESSAGE);
  const ids = new Set(b.buildings.map((x) => x.id));
  if (ids.size !== b.buildings.length) throw new BadRequestException(BAD_BUILDING_MESSAGE); // 동 id 중복
  return { address: b.address, buildings: b.buildings };
}

function parseState(body: unknown): AdjustState {
  const ok =
    isObj(body) &&
    isNum(body.sensitivity) &&
    isPair(body.globalOffset) &&
    isObj(body.offsets) &&
    Object.values(body.offsets).every(isPair) &&
    Array.isArray(body.excludedIds) &&
    body.excludedIds.every((x) => typeof x === 'string') &&
    (body.manualArrays === undefined || isManualArrays(body.manualArrays)) &&
    (body.autoOff === undefined || typeof body.autoOff === 'boolean') &&
    (body.kakaoOffsets === undefined ||
      (isObj(body.kakaoOffsets) && Object.values(body.kakaoOffsets).every((v) => isPair(v) && Math.abs(v[0]) < 0.01 && Math.abs(v[1]) < 0.01)));
  if (!ok) throw new BadRequestException(BAD_STATE_MESSAGE);
  const s = body as unknown as AdjustState;
  return {
    sensitivity: s.sensitivity,
    globalOffset: [s.globalOffset[0], s.globalOffset[1]],
    offsets: Object.fromEntries(Object.entries(s.offsets).map(([k, [x, y]]) => [k, [x, y]])),
    excludedIds: [...s.excludedIds],
    ...(s.manualArrays?.length
      ? {
        manualArrays: s.manualArrays.map((m) => ({
          ring: m.ring.map(([x, y]) => [x, y] as [number, number]),
          ...(m.kind === 'erase' || m.kind === 'detect' ? { kind: m.kind } : {}),
          ...(m.owner && m.kind !== 'detect' ? { owner: m.owner } : {}),
        })),
      }
      : {}),
    ...(s.autoOff ? { autoOff: true } : {}),
    ...(s.kakaoOffsets && Object.keys(s.kakaoOffsets).length > 0
      ? { kakaoOffsets: Object.fromEntries(Object.entries(s.kakaoOffsets).map(([k, [x, y]]) => [k, [x, y] as LonLat])) }
      : {}),
  };
}

const MAX_MANUAL_ARRAYS = 300;
const MAX_MANUAL_POINTS = 500;

function isManualArrays(v: unknown): boolean {
  return (
    Array.isArray(v) &&
    v.length <= MAX_MANUAL_ARRAYS &&
    v.every((m) =>
      isObj(m) &&
      (m.kind === undefined || m.kind === 'add' || m.kind === 'erase' || m.kind === 'detect') &&
      (m.owner === undefined || (typeof m.owner === 'string' && m.owner.length <= 200)) &&
      Array.isArray(m.ring) &&
      m.ring.length >= 3 &&
      m.ring.length <= MAX_MANUAL_POINTS &&
      m.ring.every((p) => isPair(p) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90))
  );
}

@Controller('analyses')
export class AnalysesController {
  constructor(private readonly service: AnalysesService) {}

  @Post()
  @HttpCode(201)
  create(@Body() body: unknown): Promise<AnalysisView> {
    const { address, buildings } = parseCreate(body);
    return this.service.create(address, buildings);
  }

  @Post(':id/run')
  @HttpCode(200)
  run(@Param('id') id: string, @Body() body: unknown): Promise<AnalysisView> {
    return this.service.run(id, parseState(body));
  }

  @Put(':id/energy')
  setEnergy(@Param('id') id: string, @Body() body: unknown): Promise<EnergyView> {
    const inputs = parseInputs(body);
    if (!inputs) throw new BadRequestException(BAD_ENERGY_MESSAGE);
    return this.service.setEnergy(id, inputs);
  }

  @Get()
  list(): Promise<AnalysisSummary[]> {
    return this.service.list();
  }

  @Get(':id/image')
  async image(@Param('id') id: string): Promise<StreamableFile> {
    const jpeg = await this.service.image(id);
    return new StreamableFile(jpeg, { type: 'image/jpeg', length: jpeg.length });
  }

  /** 진단용: 같은 영상과 판정 마스크를 base64 글자로 준다(바이너리를 못 받는 도구용). */
  @Get(':id/image.b64')
  async imageB64(@Param('id') id: string): Promise<{ jpeg: string; mask: string }> {
    const [jpeg, view] = await Promise.all([this.service.image(id), this.service.get(id)]);
    return { jpeg: jpeg.toString('base64'), mask: view.maskPng.replace(/^data:image\/png;base64,/, '') };
  }

  @Get(':id/export.xlsx')
  async exportXlsx(@Param('id') id: string): Promise<StreamableFile> {
    const view = await this.service.get(id);
    const buf = await buildWorkbook(view);
    return new StreamableFile(buf, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="pv-ratio-${id.slice(0, 8)}.xlsx"`,
      length: buf.length,
    });
  }

  @Get(':id')
  get(@Param('id') id: string): Promise<AnalysisView> {
    return this.service.get(id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string): Promise<void> {
    await this.service.remove(id);
  }
}
