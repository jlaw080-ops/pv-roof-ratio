import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../app.setup.js';
import { ConfigModule, ENV } from '../config/config.module.js';
import { KakaoClient } from '../kakao/kakao.client.js';
import { GeocodeModule } from './geocode.module.js';

const ORIGIN = 'http://localhost:5173';
const dummyEnv = {
  VWORLD_KEY: 'v',
  VWORLD_DOMAIN: 'd',
  KAKAO_REST_KEY: 'k',
  DATABASE_URL: 'db',
  BLOB_READ_WRITE_TOKEN: 't',
  WEB_ORIGIN: ORIGIN,
};

describe('GeocodeController', () => {
  const geocode = vi.fn();
  let app: INestApplication;

  beforeEach(async () => {
    geocode.mockReset();
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule, GeocodeModule],
    })
      .overrideProvider(ENV)
      .useValue(dummyEnv)
      .overrideProvider(KakaoClient)
      .useValue({ geocode })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app, ORIGIN);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns the hit', async () => {
    const hit = { lon: 127.1, lat: 37.5, addressName: '서울 송파구' };
    geocode.mockResolvedValue(hit);
    await request(app.getHttpServer())
      .get('/api/geocode')
      .query({ query: '올림픽로 393' })
      .expect(200)
      .expect(hit);
    expect(geocode).toHaveBeenCalledWith('올림픽로 393');
  });

  it('404 when not found', async () => {
    geocode.mockResolvedValue(null);
    await request(app.getHttpServer())
      .get('/api/geocode')
      .query({ query: '없는 주소' })
      .expect(404)
      .expect({
        message: '주소를 찾지 못했습니다. 도로명이나 지번 주소로 다시 입력해 주세요.',
      });
  });

  it('400 when query missing or blank', async () => {
    await request(app.getHttpServer())
      .get('/api/geocode')
      .expect(400)
      .expect({ message: '주소를 입력해 주세요.' });
    await request(app.getHttpServer())
      .get('/api/geocode')
      .query({ query: '   ' })
      .expect(400)
      .expect({ message: '주소를 입력해 주세요.' });
    expect(geocode).not.toHaveBeenCalled();
  });

  it('502 when Kakao fails', async () => {
    geocode.mockRejectedValue(new Error('Kakao HTTP 500'));
    await request(app.getHttpServer())
      .get('/api/geocode')
      .query({ query: 'x' })
      .expect(502)
      .expect({
        message: '주소 검색 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      });
  });

  it('allows only the web origin (never reflects another)', async () => {
    geocode.mockResolvedValue(null);
    const ok = await request(app.getHttpServer())
      .get('/api/geocode')
      .set('Origin', ORIGIN);
    expect(ok.headers['access-control-allow-origin']).toBe(ORIGIN);
    const bad = await request(app.getHttpServer())
      .get('/api/geocode')
      .set('Origin', 'http://evil.example');
    expect(bad.headers['access-control-allow-origin']).toBe(ORIGIN); // never reflects the caller's origin
  });

  it('unknown routes also answer with a { message } body only', async () => {
    const res = await request(app.getHttpServer()).get('/api/nope').expect(404);
    expect(Object.keys(res.body)).toEqual(['message']);
  });
});

describe('GeocodeController fallback', () => {
  it('uses the VWorld geocoder when Kakao fails (limit exceeded)', async () => {
    const { GeocodeController } = await import('./geocode.controller.js');
    const kakao = { geocode: async () => { throw new Error('HTTP 400 limit'); } } as unknown as KakaoClient;
    const vworld = { geocode: async () => [127.1, 37.5] } as never;
    const warn = console.warn;
    console.warn = () => {};
    try {
      await expect(new GeocodeController(kakao, vworld).geocode('서울 어딘가 1')).resolves.toMatchObject({ lon: 127.1, lat: 37.5 });
    } finally {
      console.warn = warn;
    }
  });
});
