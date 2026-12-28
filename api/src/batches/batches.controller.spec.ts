import { Test } from '@nestjs/testing';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { configureApp } from '../app.setup.js';
import { ConfigModule, ENV } from '../config/config.module.js';
import { BatchesModule } from './batches.module.js';
import { BATCHES_REPOSITORY, InMemoryBatchesRepository } from './batches.repository.js';
import type { BatchItem } from './batches.types.js';

const ORIGIN = 'http://localhost:5173';
const dummyEnv = { VWORLD_KEY: 'v', VWORLD_DOMAIN: 'd', KAKAO_REST_KEY: 'k', DATABASE_URL: 'db', BLOB_READ_WRITE_TOKEN: 't', WEB_ORIGIN: ORIGIN };

const item = (name: string): BatchItem => ({
  name, address: `${name} 주소`, lat: 37.5, lon: 127.1, coordPrecise: true,
  listedAreaM2: 1000, completionDate: '2025-12-30', households: 500, status: 'pending',
});

describe('BatchesController', () => {
  let app: Awaited<ReturnType<typeof makeApp>>;
  let server: ReturnType<typeof app.getHttpServer>;

  async function makeApp() {
    const moduleRef = await Test.createTestingModule({ imports: [ConfigModule, BatchesModule] })
      .overrideProvider(ENV).useValue(dummyEnv)
      .overrideProvider(BATCHES_REPOSITORY).useValue(new InMemoryBatchesRepository())
      .compile();
    const a = moduleRef.createNestApplication();
    configureApp(a, ORIGIN);
    await a.init();
    return a;
  }

  beforeEach(async () => {
    app = await makeApp();
    server = app.getHttpServer();
  });
  afterEach(async () => {
    await app.close();
  });

  it('목록을 만들고, 단지 결과를 적고, 다시 읽고, 엑셀로 내려받는다', async () => {
    const res = await request(server).post('/api/batches').send({ name: '수도권 준공', items: [item('가'), item('나')] }).expect(201);
    const id = res.body.id as string;
    expect(res.body.items).toHaveLength(2);

    const done: BatchItem = {
      ...item('가'), status: 'done', analysisId: '11111111-2222-3333-4444-555555555555',
      ratioArray: 0.2, ratioModule: 0.15, denominatorM2: 980, buildingCount: 5, flags: ['pre_completion'], reviewed: true,
    };
    await request(server).put(`/api/batches/${id}/items/0`).send({ ...done, extra: 'x' }).expect(200);
    await request(server).put(`/api/batches/${id}/items/1`).send({ ...item('나'), status: 'failed', error: '건물을 찾지 못했습니다.' }).expect(200);

    const got = await request(server).get(`/api/batches/${id}`).expect(200);
    expect(got.body.items[0]).toEqual(done); // 모르는 키는 버린다
    expect(got.body.items[1].status).toBe('failed');

    const list = await request(server).get('/api/batches').expect(200);
    expect(list.body[0]).toMatchObject({ id, name: '수도권 준공', total: 2, done: 1, failed: 1 });

    const x = await request(server).get(`/api/batches/${id}/export.xlsx`).buffer(true)
      .parse((r, cb) => { const chunks: Buffer[] = []; r.on('data', (c: Buffer) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks))); })
      .expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body as Buffer);
    const ws = wb.getWorksheet('단지별')!;
    expect(ws.getCell('B2').value).toBe('가');
    expect(ws.getCell('J2').value).toBe(0.2);
    expect(ws.getCell('S2').value).toBe('영상이 준공 전으로 보임');
    expect(ws.getCell('T2').value).toBe('확인함');
    expect(ws.getCell('F3').value).toBe('실패');
  });

  it('인가일과 연면적을 저장하고 결과 분석을 돌려준다', async () => {
    const res = await request(server).post('/api/batches').send({ name: '분석', items: [item('가')] }).expect(201);
    const id = res.body.id as string;
    const done: BatchItem = {
      ...item('가'), address: '서울 송파구 올림픽로 1', status: 'done', arrayAreaM2: 1000,
      firstPermitDate: '2016-04-28', changePermitDate: '2021-08-10', floorAreaM2: 100000, floorSource: 'list',
    };
    await request(server).put(`/api/batches/${id}/items/0`).send(done).expect(200);
    await request(server).put(`/api/batches/${id}/items/0`).send({ ...done, firstPermitDate: '2016-13-01' }).expect(400);
    await request(server).put(`/api/batches/${id}/items/0`).send({ ...done, floorAreaM2: -1 }).expect(400);

    const a = await request(server).get(`/api/batches/${id}/analysis`).expect(200);
    expect(a.body.summary.change).toMatchObject({ compared: 1, over: 0 });
    expect(a.body.rows[0].change.requiredRate).toBe(0.08);
    expect(a.body.rows[0].change.pvRatio).toBeCloseTo(0.02, 3);
    await request(server).get('/api/batches/not-a-uuid/analysis').expect(404);

    const x = await request(server).get(`/api/batches/${id}/export.xlsx`).buffer(true)
      .parse((r, cb) => { const chunks: Buffer[] = []; r.on('data', (c: Buffer) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks))); })
      .expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body as Buffer);
    const ws = wb.getWorksheet('결과 분석')!;
    expect(ws.getCell('B2').value).toBe('가');
    expect(ws.getCell('H2').value).toBe('2021-08-10');
    expect(ws.getCell('I2').value).toBe(0.08);
  });

  it('DELETE 로 목록을 지우면 목록에서 빠지고, 다시 지우면 404', async () => {
    const res = await request(server).post('/api/batches').send({ name: '지울 목록', items: [item('가')] }).expect(201);
    await request(server).delete(`/api/batches/${res.body.id}`).expect(204);
    await request(server).get(`/api/batches/${res.body.id}`).expect(404);
    const list = await request(server).get('/api/batches').expect(200);
    expect(list.body.some((b: { id: string }) => b.id === res.body.id)).toBe(false);
    await request(server).delete(`/api/batches/${res.body.id}`).expect(404);
  });

  it('형식이 틀리면 400, 없는 목록·번호는 404', async () => {
    await request(server).post('/api/batches').send({ name: 'x', items: [] }).expect(400);
    await request(server).post('/api/batches').send({ name: 'x', items: [{ name: 1 }] }).expect(400);
    const res = await request(server).post('/api/batches').send({ name: 'x', items: [item('가')] }).expect(201);
    await request(server).put(`/api/batches/${res.body.id}/items/5`).send(item('가')).expect(404);
    await request(server).put(`/api/batches/${res.body.id}/items/0`).send({ ...item('가'), status: 'weird' }).expect(400);
    await request(server).get('/api/batches/not-a-uuid').expect(404);
  });
});
