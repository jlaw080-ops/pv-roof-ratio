import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../app.setup.js';
import { ConfigModule, ENV } from '../config/config.module.js';
import { VworldClient } from '../vworld/vworld.client.js';
import { BuildingsModule } from './buildings.module.js';

const ORIGIN = 'http://localhost:5173';
const dummyEnv = {
  VWORLD_KEY: 'v',
  VWORLD_DOMAIN: 'd',
  KAKAO_REST_KEY: 'k',
  DATABASE_URL: 'db',
  BLOB_READ_WRITE_TOKEN: 't',
  WEB_ORIGIN: ORIGIN,
};

describe('BuildingsController', () => {
  const getBuildings = vi.fn();
  const getParcelAt = vi.fn();
  let app: INestApplication;

  beforeEach(async () => {
    getBuildings.mockReset();
    getParcelAt.mockReset();
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule, BuildingsModule],
    })
      .overrideProvider(ENV)
      .useValue(dummyEnv)
      .overrideProvider(VworldClient)
      .useValue({ getBuildings, getParcelAt })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app, ORIGIN);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const ring = (lon: number, lat: number, h = 0.0002) => [
    [lon - h, lat - h],
    [lon + h, lat - h],
    [lon + h, lat + h],
    [lon - h, lat + h],
    [lon - h, lat - h],
  ];
  const bld = (id: string, lon: number) => ({
    id,
    name: id,
    pnu: null,
    ring: ring(lon, 37.5),
    officialAreaM2: null,
    source: 'vworld',
    approvalDate: null,
  });

  it('empty area is 200 with empty lists', async () => {
    getBuildings.mockResolvedValue([]);
    getParcelAt.mockResolvedValue(null);
    await request(app.getHttpServer())
      .get('/api/buildings')
      .query({ lon: 127, lat: 37.5 })
      .expect(200)
      .expect({ buildings: [], defaultSelectedIds: [] });
  });

  it('returns buildings and default selection; clamps radius', async () => {
    getBuildings.mockResolvedValue([bld('1', 127), bld('2', 127.01)]);
    getParcelAt.mockResolvedValue({ pnu: 'P', rings: [ring(127, 37.5, 0.001)] });
    const res = await request(app.getHttpServer())
      .get('/api/buildings')
      .query({ lon: 127, lat: 37.5, radiusM: 9999 })
      .expect(200);
    expect(res.body.defaultSelectedIds).toEqual(['1']);
    expect(res.body.buildings).toHaveLength(2);
    expect(getParcelAt).toHaveBeenCalledWith([127, 37.5]);
    const bb = getBuildings.mock.calls[0]![0];
    expect((bb.maxLat - bb.minLat) * 111320).toBeCloseTo(1000, 3);
  });

  it('null parcel → no default selection', async () => {
    getBuildings.mockResolvedValue([bld('1', 127)]);
    getParcelAt.mockResolvedValue(null);
    const res = await request(app.getHttpServer())
      .get('/api/buildings')
      .query({ lon: 127, lat: 37.5 })
      .expect(200);
    expect(res.body.defaultSelectedIds).toEqual([]);
    expect(res.body.buildings).toHaveLength(1);
  });

  it('parcel failure degrades to no default selection', async () => {
    getBuildings.mockResolvedValue([bld('1', 127)]);
    getParcelAt.mockRejectedValue(new Error('boom'));
    const res = await request(app.getHttpServer())
      .get('/api/buildings')
      .query({ lon: 127, lat: 37.5 })
      .expect(200);
    expect(res.body.defaultSelectedIds).toEqual([]);
    expect(res.body.buildings).toHaveLength(1);
  });

  it('400 on missing or non-numeric coordinates', async () => {
    for (const q of [{}, { lon: 'x', lat: 37 }, { lon: 127 }]) {
      await request(app.getHttpServer())
        .get('/api/buildings')
        .query(q)
        .expect(400)
        .expect({ message: '좌표가 올바르지 않습니다.' });
    }
    expect(getBuildings).not.toHaveBeenCalled();
  });

  it('502 when VWorld fails', async () => {
    getBuildings.mockRejectedValue(new Error('boom'));
    getParcelAt.mockResolvedValue(null);
    await request(app.getHttpServer())
      .get('/api/buildings')
      .query({ lon: 127, lat: 37.5 })
      .expect(502)
      .expect({ message: '브이월드 건물 정보를 받지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  });
});
