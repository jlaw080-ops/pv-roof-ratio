import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
  StreamableFile,
} from '@nestjs/common';
import { BATCHES_REPOSITORY, type BatchesRepository } from './batches.repository.js';
import type { Batch, BatchItem, BatchSummary } from './batches.types.js';
import { validDate } from '../energy/energy.js';
import { analyzeBatch, type BatchAnalysis } from './batches.analysis.js';
import { buildBatchWorkbook } from './batches.xlsx.js';

const BAD_BATCH_MESSAGE = '목록 형식이 올바르지 않습니다.';
const BAD_ITEM_MESSAGE = '단지 결과 형식이 올바르지 않습니다.';
const NOT_FOUND_MESSAGE = '일괄 분석 목록을 찾을 수 없습니다.';
const MAX_ITEMS = 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumOrNull = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v));
const isStr = (v: unknown, max = 300): v is string => typeof v === 'string' && v.length <= max;
const optional = (v: unknown, ok: (x: unknown) => boolean) => v === undefined || ok(v);

/** 저장할 단지 정보만 골라 담는다(모르는 키는 버린다). */
function parseItem(v: unknown): BatchItem | null {
  if (!isObj(v)) return null;
  const ok =
    isStr(v.name) && isStr(v.address) &&
    isNumOrNull(v.lat) && isNumOrNull(v.lon) && typeof v.coordPrecise === 'boolean' &&
    isNumOrNull(v.listedAreaM2) && (v.completionDate === null || isStr(v.completionDate, 20)) &&
    isNumOrNull(v.households) &&
    (v.status === 'pending' || v.status === 'done' || v.status === 'failed') &&
    optional(v.analysisId, (x) => isStr(x) && UUID_RE.test(x)) &&
    optional(v.ratioArray, isNumOrNull) && optional(v.ratioModule, isNumOrNull) &&
    optional(v.denominatorM2, (x) => typeof x === 'number' && Number.isFinite(x)) &&
    optional(v.buildingCount, (x) => Number.isInteger(x)) &&
    optional(v.arrayAreaM2, (x) => typeof x === 'number' && Number.isFinite(x)) &&
    optional(v.regAreaM2, isNumOrNull) &&
    optional(v.regMainCount, (x) => Number.isInteger(x)) &&
    optional(v.regError, (x) => isStr(x, 300)) &&
    optional(v.refDenomM2, (x) => typeof x === 'number' && Number.isFinite(x)) &&
    optional(v.refSource, (x) => x === 'list' || x === 'registry' || x === 'outline') &&
    optional(v.ratioRef, isNumOrNull) &&
    optional(v.flags, (x) => Array.isArray(x) && x.length <= 20 && x.every((f) => isStr(f, 40))) &&
    optional(v.error, (x) => isStr(x, 500)) &&
    optional(v.reviewed, (x) => typeof x === 'boolean') &&
    optional(v.firstPermitDate, (x) => x === null || validDate(x)) &&
    optional(v.changePermitDate, (x) => x === null || validDate(x)) &&
    optional(v.floorAreaM2, (x) => x === null || (typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= 1e8)) &&
    optional(v.floorSource, (x) => x === 'list' || x === 'registry');
  if (!ok) return null;
  const item: BatchItem = {
    name: v.name as string, address: v.address as string,
    lat: v.lat as number | null, lon: v.lon as number | null, coordPrecise: v.coordPrecise as boolean,
    listedAreaM2: v.listedAreaM2 as number | null, completionDate: v.completionDate as string | null,
    households: v.households as number | null, status: v.status as BatchItem['status'],
  };
  for (const k of ['analysisId', 'ratioArray', 'ratioModule', 'denominatorM2', 'arrayAreaM2', 'regAreaM2', 'regMainCount', 'regError', 'refDenomM2', 'refSource', 'ratioRef', 'buildingCount', 'flags', 'error', 'reviewed', 'firstPermitDate', 'changePermitDate', 'floorAreaM2', 'floorSource'] as const) {
    if (v[k] !== undefined) (item as unknown as Record<string, unknown>)[k] = v[k];
  }
  return item;
}

@Controller('batches')
export class BatchesController {
  constructor(@Inject(BATCHES_REPOSITORY) private readonly repo: BatchesRepository) {}

  @Post()
  @HttpCode(201)
  create(@Body() body: unknown): Promise<Batch> {
    if (!isObj(body) || !isStr(body.name, 200) || body.name.trim() === '' || !Array.isArray(body.items)) {
      throw new BadRequestException(BAD_BATCH_MESSAGE);
    }
    if (body.items.length === 0 || body.items.length > MAX_ITEMS) throw new BadRequestException(BAD_BATCH_MESSAGE);
    const items = body.items.map(parseItem);
    if (items.some((x) => x === null)) throw new BadRequestException(BAD_BATCH_MESSAGE);
    return this.repo.create(body.name.trim(), items as BatchItem[]);
  }

  @Get()
  list(): Promise<BatchSummary[]> {
    return this.repo.list();
  }

  @Get(':id/export.xlsx')
  async exportXlsx(@Param('id') id: string): Promise<StreamableFile> {
    const batch = await this.load(id);
    const buf = await buildBatchWorkbook(batch);
    return new StreamableFile(buf, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="pv-batch-${id.slice(0, 8)}.xlsx"`,
      length: buf.length,
    });
  }

  /** 인가 시점의 의무비율과 태양광에 의한 비율을 단지별로 견준다. */
  @Get(':id/analysis')
  async analysis(@Param('id') id: string): Promise<BatchAnalysis> {
    return analyzeBatch(await this.load(id));
  }

  @Get(':id')
  get(@Param('id') id: string): Promise<Batch> {
    return this.load(id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string): Promise<void> {
    if (!UUID_RE.test(id) || !(await this.repo.delete(id))) throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  @Put(':id/items/:index')
  async updateItem(@Param('id') id: string, @Param('index') index: string, @Body() body: unknown): Promise<BatchItem> {
    const i = Number(index);
    const item = parseItem(body);
    if (!Number.isInteger(i) || i < 0 || !item) throw new BadRequestException(BAD_ITEM_MESSAGE);
    if (!UUID_RE.test(id) || !(await this.repo.updateItem(id, i, item))) throw new NotFoundException(NOT_FOUND_MESSAGE);
    return item;
  }

  private async load(id: string): Promise<Batch> {
    const b = UUID_RE.test(id) ? await this.repo.get(id) : null;
    if (!b) throw new NotFoundException(NOT_FOUND_MESSAGE);
    return b;
  }
}
