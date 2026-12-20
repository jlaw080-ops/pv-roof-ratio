import { randomUUID } from 'node:crypto';
import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import { get as blobGet, put as blobPut } from '@vercel/blob';
import type { GeoImage } from '../geo/tile-math.js';
import type { AdjustState, AnalysisSummary, AnalysisView, Building } from '../types.js';

export const ANALYSES_REPOSITORY = Symbol('ANALYSES_REPOSITORY');

export interface AnalysisRow {
  id: string;
  createdAt: string;
  address: string;
  buildings: Building[];
  geo: GeoImage;
  state: AdjustState;
  result: Pick<AnalysisView, 'params' | 'results' | 'totals'>;
  imagePath: string;
}

export interface AnalysesRepository {
  create(row: Omit<AnalysisRow, 'id' | 'createdAt' | 'imagePath'>, jpeg: Buffer): Promise<AnalysisRow>;
  get(id: string): Promise<AnalysisRow | null>;
  /** 최신순 */
  list(): Promise<AnalysisSummary[]>;
  update(id: string, state: AdjustState, result: AnalysisRow['result']): Promise<void>;
  getImage(imagePath: string): Promise<Buffer>;
}

export class ImageNotFoundError extends Error {}

const imagePathFor = (id: string) => `imagery/${id}.jpg`;

/** 표 analyses는 Neon, 영상은 Vercel Blob 비공개 저장(경로 imagery/<id>.jpg). */
export class NeonBlobAnalysesRepository implements AnalysesRepository {
  private readonly sql: NeonQueryFunction<false, false>;

  constructor(
    databaseUrl: string,
    private readonly blobToken: string,
  ) {
    this.sql = neon(databaseUrl);
  }

  async create(row: Omit<AnalysisRow, 'id' | 'createdAt' | 'imagePath'>, jpeg: Buffer): Promise<AnalysisRow> {
    const id = randomUUID();
    const imagePath = imagePathFor(id);
    await blobPut(imagePath, jpeg, {
      access: 'private',
      token: this.blobToken,
      contentType: 'image/jpeg',
      addRandomSuffix: false,
    });
    const rows = await this.sql`
      insert into analyses (id, address, buildings, geo, state, result, image_path)
      values (${id}, ${row.address}, ${JSON.stringify(row.buildings)}::jsonb, ${JSON.stringify(row.geo)}::jsonb,
              ${JSON.stringify(row.state)}::jsonb, ${JSON.stringify(row.result)}::jsonb, ${imagePath})
      returning created_at`;
    return { ...row, id, createdAt: toIso(rows[0]!.created_at), imagePath };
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

  async update(id: string, state: AdjustState, result: AnalysisRow['result']): Promise<void> {
    await this.sql`
      update analyses set state = ${JSON.stringify(state)}::jsonb, result = ${JSON.stringify(result)}::jsonb
      where id = ${id}`;
  }

  async getImage(imagePath: string): Promise<Buffer> {
    const res = await blobGet(imagePath, { access: 'private', token: this.blobToken });
    if (!res || res.statusCode !== 200) throw new ImageNotFoundError(imagePath);
    return Buffer.from(await new Response(res.stream).arrayBuffer());
  }
}

function toIso(v: unknown): string {
  return (v instanceof Date ? v : new Date(String(v))).toISOString();
}

/** 테스트용 메모리 저장소. */
export class InMemoryAnalysesRepository implements AnalysesRepository {
  private readonly rows: AnalysisRow[] = [];
  private readonly images = new Map<string, Buffer>();

  async create(row: Omit<AnalysisRow, 'id' | 'createdAt' | 'imagePath'>, jpeg: Buffer): Promise<AnalysisRow> {
    const id = randomUUID();
    const full: AnalysisRow = {
      ...structuredClone(row),
      id,
      createdAt: new Date().toISOString(),
      imagePath: imagePathFor(id),
    };
    this.rows.push(full);
    this.images.set(full.imagePath, Buffer.from(jpeg));
    return structuredClone(full);
  }

  async get(id: string): Promise<AnalysisRow | null> {
    const r = this.rows.find((x) => x.id === id);
    return r ? structuredClone(r) : null;
  }

  async list(): Promise<AnalysisSummary[]> {
    return [...this.rows].reverse().map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      address: r.address,
      ratioArray: r.result.totals.ratioArray,
    }));
  }

  async update(id: string, state: AdjustState, result: AnalysisRow['result']): Promise<void> {
    const r = this.rows.find((x) => x.id === id);
    if (!r) return;
    r.state = structuredClone(state);
    r.result = structuredClone(result);
  }

  async getImage(imagePath: string): Promise<Buffer> {
    const img = this.images.get(imagePath);
    if (!img) throw new ImageNotFoundError(imagePath);
    return Buffer.from(img);
  }
}
