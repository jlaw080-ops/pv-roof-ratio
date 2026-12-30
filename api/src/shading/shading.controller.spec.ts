import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ANALYSES_REPOSITORY, InMemoryAnalysesRepository } from '../analyses/analyses.repository.js';
import { configureApp } from '../app.setup.js';
import { ENV } from '../config/config.module.js';
import { RegistryLookup } from '../registry/registry.controller.js';
import { VworldClient } from '../vworld/vworld.client.js';
import { ShadingModule } from './shading.module.js';

const env = { VWORLD_KEY: 'v', VWORLD_DOMAIN: 'd', KAKAO_REST_KEY: 'k', DATABASE_URL: 'db', BLOB_READ_WRITE_TOKEN: 't', WEB_ORIGIN: 'http://localhost:5173' };

describe('ShadingController', () => {
  let app: INestApplication;
  let id: string;
  const repo = new InMemoryAnalysesRepository();

  beforeAll(async () => {
    const ring = (dy: number): Array<[number, number]> => [[127, 37.5 + dy], [127.0002, 37.5 + dy], [127.0002, 37.5002 + dy], [127, 37.5002 + dy]];
    const row = await repo.create({
      address: '서울 어딘가',
      buildings: [
        { id: 'a', name: '101동', pnu: null, ring: ring(0), officialAreaM2: null, source: 'vworld', approvalDate: null },
        { id: 'b', name: '102동', pnu: null, ring: ring(0.0004), officialAreaM2: null, source: 'vworld', approvalDate: null },
      ],
      geo: { zoom: 19, originX: 0, originY: 0, width: 10, height: 10, mPerPx: 0.24 },
      state: { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] },
      result: { params: {} as never, results: [], totals: {} as never },
    }, Buffer.from('j'), Buffer.from('m'));
    id = row.id;
    const moduleRef = await Test.createTestingModule({ imports: [ShadingModule] })
      .overrideProvider(ENV).useValue(env)
      .overrideProvider(ANALYSES_REPOSITORY).useValue(repo)
      .overrideProvider(VworldClient).useValue({ getBuildings: async () => [], getCurrentRings: async () => [] })
      .overrideProvider(RegistryLookup).useValue({ enabled: false })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app, env.WEB_ORIGIN);
    await app.init();
  });
  afterAll(async () => { await app.close(); });

  it('높이가 없으면 계산하지 못한 동 수를 알린다', async () => {
    const res = await request(app.getHttpServer()).get(`/api/analyses/${id}/shading`).expect(200);
    expect(res.body.counts).toMatchObject({ receivers: 0, skipped: 2 });
    expect(res.body.registry).toBe('off');
  });

  it('높이를 저장하면 그 값으로 다시 계산하고, 판정을 다시 해도 남는다', async () => {
    const res = await request(app.getHttpServer()).put(`/api/analyses/${id}/shading/heights`).send({ heights: { a: 90, b: 30 } }).expect(200);
    expect(res.body.results).toHaveLength(2);
    expect(res.body.results.find((r: { id: string }) => r.id === 'b').roofLoss).toBeGreaterThan(0);
    await repo.update(id, { sensitivity: 1, globalOffset: [0, 0], offsets: {}, excludedIds: [] }, { params: {} as never, results: [], totals: {} as never }, Buffer.from('m'));
    expect((await repo.get(id))!.state.shadingHeights).toEqual({ a: 90, b: 30 });
  });

  it('summary=1이면 격자와 도형을 뺀다', async () => {
    const res = await request(app.getHttpServer()).get(`/api/analyses/${id}/shading?summary=1`).expect(200);
    expect(res.body.results).toHaveLength(2);
    expect(res.body.results[0].cells).toEqual([]);
    expect(res.body.buildings.every((b: { ring: unknown[] }) => b.ring.length === 0)).toBe(true);
    expect(res.body.totals.roofAreaM2).toBeGreaterThan(0);
  });

  it('잘못된 높이와 없는 기록은 거절한다', async () => {
    await request(app.getHttpServer()).put(`/api/analyses/${id}/shading/heights`).send({ heights: { a: -1 } }).expect(400);
    await request(app.getHttpServer()).get('/api/analyses/00000000-0000-4000-8000-000000000000/shading').expect(404);
  });
});
