import { randomUUID } from 'node:crypto';
import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import { BlobNotFoundError, del as blobDel, get as blobGet, put as blobPut } from '@vercel/blob';
import type { GeoImage, LonLat, Pt } from '../geo/tile-math.js';
import type { EnergyInputs } from '../energy/energy.js';
import type { Totals } from '../pv/analyze.js';
import type { DetectResult } from '../types.js';
import type { AdjustState, AnalysisSummary, AnalysisView, Building, BuildingResult, ImageCheck } from '../types.js';

export const ANALYSES_REPOSITORY = Symbol('ANALYSES_REPOSITORY');

export interface AnalysisRow {
  id: string;
  createdAt: string;
  address: string;
  buildings: Building[];
  geo: GeoImage;
  state: AdjustState;
  // 예전 기록에는 manualAreaM2·erasedAreaM2가 없다(읽을 때 0으로 채운다).
  result: Pick<AnalysisView, 'params'> & {
    results: Array<Omit<BuildingResult, 'manualAreaM2' | 'erasedAreaM2'> & { manualAreaM2?: number; erasedAreaM2?: number }>;
    totals: Omit<Totals, 'manualAreaM2' | 'erasedAreaM2' | 'detectAreaM2'> & { manualAreaM2?: number; erasedAreaM2?: number; detectAreaM2?: number };
    autoOffsets?: Record<string, Pt>;
    imageCheck?: ImageCheck;
    pvOutlines?: Record<string, LonLat[][]>;
  /** 사람이 지정한 '태양광 찾을 범위'별 결과(state.manualArrays 순번 기준). */
  detectResults?: DetectResult[];
  };
  imagePath: string;
}

export interface AnalysesRepository {
  /** 영상(JPEG)과 판정 마스크(PNG)를 함께 저장한다. */
  create(row: Omit<AnalysisRow, 'id' | 'createdAt' | 'imagePath'>, jpeg: Buffer, maskPng: Buffer): Promise<AnalysisRow>;
  get(id: string): Promise<AnalysisRow | null>;
  /** 최신순 */
  list(): Promise<AnalysisSummary[]>;
  update(id: string, state: AdjustState, result: AnalysisRow['result'], maskPng: Buffer): Promise<void>;
  /** 용량·설치비율 가정값만 바꾼다. */
  updateEnergy(id: string, energy: EnergyInputs): Promise<void>;
  /** 음영 분석용으로 사람이 고친 건물 높이만 바꾼다. */
  updateShadingHeights(id: string, heights: Record<string, number>): Promise<void>;
  /** 없으면 ImageNotFoundError */
  getImage(imagePath: string): Promise<Buffer>;
  /** 없으면 ImageNotFoundError */
  getMask(id: string): Promise<Buffer>;
  /** 기록과 저장한 영상·마스크를 지운다. 없는 기록이면 false. */
  delete(id: string): Promise<boolean>;
}

export class ImageNotFoundError extends Error {}

const imagePathFor = (id: string) => `imagery/${id}.jpg`;
export const maskPathFor = (id: string) => `imagery/${id}-mask.png`;

/** 표 analyses는 Neon, 영상은 Vercel Blob 비공개 저장(경로 imagery/<id>.jpg). */
export class NeonBlobAnalysesRepository implements AnalysesRepository {
  private readonly sql: NeonQueryFunction<false, false>;

  constructor(
    databaseUrl: string,
    private readonly blobToken: string | undefined,
  ) {
    this.sql = neon(databaseUrl);
  }

  async create(
    row: Omit<AnalysisRow, 'id' | 'createdAt' | 'imagePath'>,
    jpeg: Buffer,
    maskPng: Buffer,
  ): Promise<AnalysisRow> {
    const id = randomUUID();
    const imagePath = imagePathFor(id);
    const maskPath = maskPathFor(id);
    const written: string[] = [];
    try {
      await this.putBlob(imagePath, jpeg, 'image/jpeg');
      written.push(imagePath);
      await this.putBlob(maskPath, maskPng, 'image/png');
      written.push(maskPath);
      const rows = await this.sql`
        insert into analyses (id, address, buildings, geo, state, result, image_path)
        values (${id}, ${row.address}, ${JSON.stringify(row.buildings)}::jsonb, ${JSON.stringify(row.geo)}::jsonb,
                ${JSON.stringify(row.state)}::jsonb, ${JSON.stringify(row.result)}::jsonb, ${imagePath})
        returning created_at`;
      return { ...row, id, createdAt: toIso(rows[0]!.created_at), imagePath };
    } catch (e) {
      // 기록 저장에 실패하면 이미 올린 파일을 지워 고아 파일을 남기지 않는다.
      if (written.length > 0) await blobDel(written, { token: this.blobToken }).catch(() => undefined);
      throw e;
    }
  }

  private async putBlob(path: string, body: Buffer, contentType: string): Promise<void> {
    await blobPut(path, body, {
      access: 'private',
      token: this.blobToken,
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
    });
  }

  async get(id: string): Promise<AnalysisRow | null> {
    const rows = await this.sql`
      select id, created_at, address, buildings, geo, state, result, image_path
      from analyses where id = ${id}`;
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id as string,
      createdAt: toIso(r.created_at),
      address: r.address as string,
      buildings: r.buildings as Building[],
      geo: r.geo as GeoImage,
      state: r.state as AdjustState,
      result: r.result as AnalysisRow['result'],
      imagePath: r.image_path as string,
    };
  }

  async list(): Promise<AnalysisSummary[]> {
    const rows = await this.sql`
      select id, created_at, address, (result->'totals'->>'ratioArray')::float8 as ratio_array
      from analyses order by created_at desc`;
    return rows.map((r) => ({
      id: r.id as string,
      createdAt: toIso(r.created_at),
      address: r.address as string,
      ratioArray: r.ratio_array === null ? null : Number(r.ratio_array),
    }));
  }

  async update(id: string, state: AdjustState, result: AnalysisRow['result'], maskPng: Buffer): Promise<void> {
    await this.putBlob(maskPathFor(id), maskPng, 'image/png');
    await this.sql`
      update analyses set
        -- 다시 계산하는 사이에 저장된 용량 가정값(energy)과 음영 분석의 높이(shadingHeights)를 덮어쓰지 않는다.
        state = ${JSON.stringify(state)}::jsonb
          || case when state->'energy' is null then '{}'::jsonb else jsonb_build_object('energy', state->'energy') end
          || case when state->'shadingHeights' is null then '{}'::jsonb else jsonb_build_object('shadingHeights', state->'shadingHeights') end,
        result = ${JSON.stringify(result)}::jsonb
      where id = ${id}`;
  }

  async updateEnergy(id: string, energy: EnergyInputs): Promise<void> {
    await this.sql`
      update analyses set state = jsonb_set(state, '{energy}', ${JSON.stringify(energy)}::jsonb) where id = ${id}`;
  }

  async updateShadingHeights(id: string, heights: Record<string, number>): Promise<void> {
    await this.sql`
      update analyses set state = jsonb_set(state, '{shadingHeights}', ${JSON.stringify(heights)}::jsonb) where id = ${id}`;
  }

  getImage(imagePath: string): Promise<Buffer> {
    return this.getBlob(imagePath);
  }

  async delete(id: string): Promise<boolean> {
    const rows = await this.sql`delete from analyses where id = ${id} returning image_path`;
    if (rows.length === 0) return false;
    // 기록이 지워졌으면 파일 삭제가 실패해도 성공으로 본다(남은 파일은 화면에서 닿을 수 없다).
    await blobDel([rows[0]!.image_path as string, maskPathFor(id)], { token: this.blobToken }).catch(() => undefined);
    return true;
  }

  getMask(id: string): Promise<Buffer> {
    return this.getBlob(maskPathFor(id));
  }

  private async getBlob(path: string): Promise<Buffer> {
    let res: Awaited<ReturnType<typeof blobGet>>;
    try {
      res = await blobGet(path, { access: 'private', token: this.blobToken, useCache: false });
    } catch (e) {
      if (e instanceof BlobNotFoundError) throw new ImageNotFoundError(path);
      throw e;
    }
    if (!res || res.statusCode !== 200) throw new ImageNotFoundError(path);
    return Buffer.from(await new Response(res.stream).arrayBuffer());
  }
}

function toIso(v: unknown): string {
  return (v instanceof Date ? v : new Date(String(v))).toISOString();
}

/** 테스트용 메모리 저장소. */
export class InMemoryAnalysesRepository implements AnalysesRepository {
  private readonly rows: AnalysisRow[] = [];
  /** 경로 → 파일 (영상과 마스크). 테스트가 지워 볼 수 있게 공개. */
  readonly files = new Map<string, Buffer>();

  async create(
    row: Omit<AnalysisRow, 'id' | 'createdAt' | 'imagePath'>,
    jpeg: Buffer,
    maskPng: Buffer,
  ): Promise<AnalysisRow> {
    const id = randomUUID();
    const full: AnalysisRow = {
      ...structuredClone(row),
      id,
      createdAt: new Date().toISOString(),
      imagePath: imagePathFor(id),
    };
    this.rows.push(full);
    this.files.set(full.imagePath, Buffer.from(jpeg));
    this.files.set(maskPathFor(id), Buffer.from(maskPng));
    return structuredClone(full);
  }

  async get(id: string): Promise<AnalysisRow | null> {
    const r = this.rows.find((x) => x.id === id);
    return r ? structuredClone(r) : null;
  }

  async delete(id: string): Promise<boolean> {
    const at = this.rows.findIndex((x) => x.id === id);
    if (at < 0) return false;
    const [r] = this.rows.splice(at, 1);
    this.files.delete(r!.imagePath);
    this.files.delete(maskPathFor(id));
    return true;
  }

  async list(): Promise<AnalysisSummary[]> {
    return [...this.rows].reverse().map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      address: r.address,
      ratioArray: r.result.totals.ratioArray,
    }));
  }

  async update(id: string, state: AdjustState, result: AnalysisRow['result'], maskPng: Buffer): Promise<void> {
    const r = this.rows.find((x) => x.id === id);
    if (!r) return;
    this.files.set(maskPathFor(id), Buffer.from(maskPng));
    const energy = r.state.energy;
    const shadingHeights = r.state.shadingHeights;
    r.state = { ...structuredClone(state), ...(energy ? { energy } : {}), ...(shadingHeights ? { shadingHeights } : {}) };
    r.result = structuredClone(result);
  }

  async updateEnergy(id: string, energy: EnergyInputs): Promise<void> {
    const r = this.rows.find((x) => x.id === id);
    if (r) r.state.energy = structuredClone(energy);
  }

  async updateShadingHeights(id: string, heights: Record<string, number>): Promise<void> {
    const r = this.rows.find((x) => x.id === id);
    if (r) r.state.shadingHeights = structuredClone(heights);
  }

  async getImage(imagePath: string): Promise<Buffer> {
    return this.read(imagePath);
  }

  async getMask(id: string): Promise<Buffer> {
    return this.read(maskPathFor(id));
  }

  private read(path: string): Buffer {
    const f = this.files.get(path);
    if (!f) throw new ImageNotFoundError(path);
    return Buffer.from(f);
  }
}
