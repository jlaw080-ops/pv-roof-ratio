import { randomUUID } from 'node:crypto';
import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import type { Batch, BatchItem, BatchSummary } from './batches.types.js';

export const BATCHES_REPOSITORY = Symbol('BATCHES_REPOSITORY');

export interface BatchesRepository {
  create(name: string, items: BatchItem[]): Promise<Batch>;
  get(id: string): Promise<Batch | null>;
  /** 최신순 */
  list(): Promise<BatchSummary[]>;
  /** 없는 목록이나 범위 밖 번호면 false */
  updateItem(id: string, index: number, item: BatchItem): Promise<boolean>;
  /** 목록만 지운다(각 단지의 분석 기록은 남는다). 없으면 false. */
  delete(id: string): Promise<boolean>;
}

const toIso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));

function summarize(id: string, name: string, createdAt: string, items: BatchItem[]): BatchSummary {
  return {
    id, name, createdAt,
    total: items.length,
    done: items.filter((x) => x.status === 'done').length,
    failed: items.filter((x) => x.status === 'failed').length,
  };
}

/** 표 batches는 처음 쓸 때 만든다(따로 마이그레이션을 돌리지 않아도 되게). */
export class NeonBatchesRepository implements BatchesRepository {
  private readonly sql: NeonQueryFunction<false, false>;
  private ready: Promise<void> | null = null;

  constructor(databaseUrl: string) {
    this.sql = neon(databaseUrl);
  }

  private ensure(): Promise<void> {
    this.ready ??= this.sql`
      create table if not exists batches (
        id uuid primary key,
        name text not null,
        created_at timestamptz not null default now(),
        items jsonb not null
      )`.then(() => undefined).catch((e: unknown) => {
        this.ready = null;
        throw e;
      });
    return this.ready;
  }

  async create(name: string, items: BatchItem[]): Promise<Batch> {
    await this.ensure();
    const id = randomUUID();
    const rows = await this.sql`
      insert into batches (id, name, items) values (${id}, ${name}, ${JSON.stringify(items)}::jsonb)
      returning created_at`;
    return { id, name, createdAt: toIso(rows[0]!.created_at), items };
  }

  async get(id: string): Promise<Batch | null> {
    await this.ensure();
    const rows = await this.sql`select id, name, created_at, items from batches where id = ${id}`;
    const r = rows[0];
    if (!r) return null;
    return { id: r.id as string, name: r.name as string, createdAt: toIso(r.created_at), items: r.items as BatchItem[] };
  }

  async list(): Promise<BatchSummary[]> {
    await this.ensure();
    const rows = await this.sql`select id, name, created_at, items from batches order by created_at desc limit 100`;
    return rows.map((r) => summarize(r.id as string, r.name as string, toIso(r.created_at), r.items as BatchItem[]));
  }

  async delete(id: string): Promise<boolean> {
    await this.ensure();
    const rows = await this.sql`delete from batches where id = ${id} returning id`;
    return rows.length > 0;
  }

  async updateItem(id: string, index: number, item: BatchItem): Promise<boolean> {
    await this.ensure();
    const rows = await this.sql`
      update batches set items = jsonb_set(items, ${`{${index}}`}::text[], ${JSON.stringify(item)}::jsonb)
      where id = ${id} and ${index} < jsonb_array_length(items)
      returning id`;
    return rows.length > 0;
  }
}

export class InMemoryBatchesRepository implements BatchesRepository {
  private readonly rows = new Map<string, Batch>();
  private seq = 0;

  async create(name: string, items: BatchItem[]): Promise<Batch> {
    const id = randomUUID();
    // 목록 순서를 시험할 수 있도록 만든 순서대로 시각을 늘린다.
    const createdAt = new Date(Date.UTC(2026, 0, 1) + this.seq++ * 1000).toISOString();
    const b: Batch = { id, name, createdAt, items: structuredClone(items) };
    this.rows.set(id, b);
    return structuredClone(b);
  }

  async delete(id: string): Promise<boolean> {
    return this.rows.delete(id);
  }

  async get(id: string): Promise<Batch | null> {
    const b = this.rows.get(id);
    return b ? structuredClone(b) : null;
  }

  async list(): Promise<BatchSummary[]> {
    return [...this.rows.values()]
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .map((b) => summarize(b.id, b.name, b.createdAt, b.items));
  }

  async updateItem(id: string, index: number, item: BatchItem): Promise<boolean> {
    const b = this.rows.get(id);
    if (!b || index < 0 || index >= b.items.length) return false;
    b.items[index] = structuredClone(item);
    return true;
  }
}
