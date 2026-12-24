import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import request from 'supertest';
import { BAD_JSON_MESSAGE, TOO_LARGE_BODY_MESSAGE, configureApp } from '../app.setup.js';
import { ConfigModule, ENV } from '../config/config.module.js';
import { globalPxToLonLat, lonLatToGlobalPx, type GeoImage, type Pt } from '../geo/tile-math.js';
import { signedArea } from '../pv/vectorize.js';
import { ImageTooLargeError, StitchService } from '../imagery/stitch.service.js';
import { DISCLAIMER, NOTICE } from '../notices.js';
import type { RgbImage } from '../pv/classify.js';
import type { Building } from '../types.js';
import { TileFetchError } from '../vworld/vworld.client.js';
import { ANALYSES_REPOSITORY, InMemoryAnalysesRepository, maskPathFor } from './analyses.repository.js';
import { AnalysesModule } from './analyses.module.js';

const ORIGIN = 'http://localhost:5173';
const dummyEnv = {
  VWORLD_KEY: 'v',
  VWORLD_DOMAIN: 'd',
  KAKAO_REST_KEY: 'k',
  DATABASE_URL: 'db',
  BLOB_READ_WRITE_TOKEN: 't',
  WEB_ORIGIN: ORIGIN,
};

// 작업 5의 장면: 20×20 배경에 (5,5)~(9,9) 5×5 모듈 두 줄(5~6열, 8~9열, 7열은 모듈 사이 틈; 줄마다 밝기가 다른 줄무늬). 모듈 20㎡, 틈을 메운 어레이 25㎡.
function solid(w: number, h: number, [r, g, b]: [number, number, number]): RgbImage {
  const data = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) data.set([r, g, b], 3 * i);
  return { width: w, height: h, data };
}
function scene(): RgbImage {
  const img = solid(20, 20, [116, 114, 88]);
  for (let y = 5; y <= 9; y++) for (let x = 5; x <= 9; x++) if (x !== 7) img.data.set(y % 2 ? [60, 85, 80] : [95, 120, 115], 3 * (y * 20 + x)); // 모듈 줄무늬(무늬 없는 면은 지워지므로)
  return img;
}

// 서울 근처의 19단계 전역 픽셀 원점.
const X0 = 114_457_856;
const Y0 = 52_007_168;
const ZOOM = 19;

function fakeStitch() {
  let nextError: Error | null = null;
  const fake = {
    calls: 0,
    /** 영상을 바꿀 때 쓴다(기본: 20×20 장면). */
    makeImage: scene as () => RgbImage,
    failWith(err: Error) {
      nextError = err;
    },
    async stitch() {
      fake.calls++;
      if (nextError) {
        const e = nextError;
        nextError = null;
        throw e;
      }
      const image = fake.makeImage();
      const geo: GeoImage = { zoom: ZOOM, originX: X0, originY: Y0, width: image.width, height: image.height, mPerPx: 1 };
      // 무손실에 가깝게 인코딩해 저장 영상을 다시 읽어도 판정이 같게 한다.
      const jpeg = await sharp(Buffer.from(image.data), { raw: { width: image.width, height: image.height, channels: 3 } })
        .jpeg({ quality: 100, chromaSubsampling: '4:4:4' })
        .toBuffer();
      return { image, geo, jpeg };
    },
  };
  return fake;
}

const SQ: Pt[] = [[2, 2], [12, 2], [12, 12], [2, 12]];
function bld(id: string, area: number | null): Building {
  const ring = SQ.map(([x, y]) => globalPxToLonLat([X0 + x, Y0 + y], ZOOM));
  return { id, name: `${id}동`, pnu: null, ring: [...ring, ring[0]!], officialAreaM2: area, source: 'vworld', approvalDate: null };
}

describe('AnalysesController', () => {
  let app: INestApplication;
  let stitch: ReturnType<typeof fakeStitch>;
  let repo: InMemoryAnalysesRepository;
  let server: ReturnType<INestApplication['getHttpServer']>;

  beforeEach(async () => {
    stitch = fakeStitch();
    repo = new InMemoryAnalysesRepository();
    const moduleRef = await Test.createTestingModule({ imports: [ConfigModule, AnalysesModule] })
      .overrideProvider(ENV)
      .useValue(dummyEnv)
      .overrideProvider(StitchService)
      .useValue(stitch)
      .overrideProvider(ANALYSES_REPOSITORY)
      .useValue(repo)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app, ORIGIN);
    await app.init();
    server = app.getHttpServer();
  });

  afterEach(async () => {
    await app.close();
  });

  it('saves capacity assumptions without re-judging and keeps them across re-runs', async () => {
    const { body } = await request(server).post('/api/analyses').send({ address: '서울 어딘가', buildings: [bld('a', 100)] }).expect(201);
    expect(body.energy.inputs).toMatchObject({ regionKey: '서울', useKey: 'apartment', floorAreaM2: null });
    expect(body.energy.array).toMatchObject({ areaM2: body.totals.arrayAreaM2, ratio: null });
    const inputs = { ...body.energy.inputs, moduleW: 400, floorAreaM2: 1000, floorSource: 'manual' };
    const put = await request(server).put(`/api/analyses/${body.id}/energy`).send(inputs).expect(200);
    expect(put.body.array.ratio).toBeGreaterThan(0);
    const run = await request(server).post(`/api/analyses/${body.id}/run`).send({ ...body.state, sensitivity: 1 }).expect(200);
    expect(run.body.energy.inputs).toEqual(inputs);
    expect((await request(server).get(`/api/analyses/${body.id}`).expect(200)).body.energy.inputs).toEqual(inputs);
    await request(server).put(`/api/analyses/${body.id}/energy`).send({ ...inputs, moduleW: -1 }).expect(400);
    await request(server).put('/api/analyses/nope/energy').send(inputs).expect(404);
  });

  it('creates, re-runs, reopens and lists an analysis', async () => {
    const res = await request(server).post('/api/analyses').send({ address: '테스트 주소', buildings: [bld('a', 100)] }).expect(201);
    expect(res.body.totals.ratioModule).toBeCloseTo(0.2, 5);
    expect(res.body.totals.ratioArray).toBeCloseTo(0.25, 5);
    expect(res.body.results[0]).toMatchObject({ denominatorSource: 'official', denominatorM2: 100, included: true, name: 'a동' });
    expect(res.body.maskPng.startsWith('data:image/png;base64,')).toBe(true);
    expect(res.body.notice).toContain('브이월드');
    expect(res.body.notice).toBe(NOTICE);
    expect(res.body.disclaimer).toBe(DISCLAIMER);
    expect(res.body.address).toBe('테스트 주소');
    const id = res.body.id;
    expect(res.body.imageUrl).toBe(`/api/analyses/${id}/image`);
    expect(res.body.state).toEqual({ sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] });
    expect(res.body.autoOffsets).toEqual({}); // 작은 시험 건물은 자동 맞춤에서 옮기지 않는다
    expect(res.body.imageCheck).toEqual(expect.objectContaining({ notVisibleIds: expect.any(Array), uncertainIds: expect.any(Array) }));
    const ringPx = res.body.buildings[0].ringPx as Pt[];
    expect(ringPx[0]![0]).toBeCloseTo(2, 3);
    expect(ringPx[0]![1]).toBeCloseTo(2, 3);
    // 카카오 참고 지도에 겹쳐 볼 어레이 테두리(경위도): 영상 좌표로 되돌리면 넓이가 어레이 넓이(25㎡)와 같다
    const outlines = res.body.pvOutlines.a as Array<Array<[number, number]>>;
    expect(outlines).toHaveLength(1);
    const back = outlines[0]!.map((p) => lonLatToGlobalPx(p, ZOOM)).map(([x, y]) => [x - X0, y - Y0] as Pt);
    expect(Math.abs(signedArea(back) - 25)).toBeLessThan(0.5);

    // 다시 계산은 저장된 영상을 쓴다
    const base = { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] };
    const rerun = await request(server).post(`/api/analyses/${id}/run`).send(base).expect(200);
    expect(stitch.calls).toBe(1);
    expect(rerun.body.totals.ratioArray).toBeCloseTo(0.25, 5);

    // 동 제외
    const ex = await request(server).post(`/api/analyses/${id}/run`).send({ ...base, excludedIds: ['a'] }).expect(200);
    expect(ex.body.results[0]).toMatchObject({ included: false, ratioArray: null });
    expect(ex.body.totals.ratioArray).toBeNull();
    expect(ex.body.pvOutlines).toEqual({});

    // 윤곽을 영상 밖으로 끌어냄
    const off = await request(server).post(`/api/analyses/${id}/run`).send({ ...base, offsets: { a: [100, 0] } }).expect(200);
    expect(off.body.results[0]).toMatchObject({ ratioModule: null, lowConfidence: false });
    expect(off.body.buildings[0].ringPx[0][0]).toBeCloseTo(102, 3);

    // 상태가 저장되어 다시 열면 그대로
    const again = await request(server).get(`/api/analyses/${id}`).expect(200);
    expect(again.body.state.offsets).toEqual({ a: [100, 0] });
    expect(again.body.autoOffsets).toEqual({}); // 다시 계산해도 자동 맞춤 값은 그대로
    expect(again.body.results[0]).toMatchObject({ ratioModule: null, lowConfidence: false });
    expect(again.body.maskPng.startsWith('data:image/png;base64,')).toBe(true);

    // 건축면적 속성이 없는 건물
    const fp = await request(server).post('/api/analyses').send({ address: 'x', buildings: [{ ...bld('b', 100), officialAreaM2: null }] }).expect(201);
    expect(fp.body.results[0].denominatorSource).toBe('footprint');
    expect(fp.body.results[0].denominatorM2).toBeGreaterThan(0);

    const list = (await request(server).get('/api/analyses').expect(200)).body;
    expect(list[0]).toHaveProperty('ratioArray');
    expect(list.map((s: { id: string }) => s.id)).toEqual([fp.body.id, id]);
    expect(list[1]).toMatchObject({ address: '테스트 주소', ratioArray: null });
  });

  it('윤곽 자리에 건물 테두리가 보이지 않는 동은 처음부터 제외하고 알린다', async () => {
    stitch.makeImage = () => solid(200, 200, [116, 114, 88]); // 아무것도 없는 바닥
    const ring = ([[40, 40], [140, 40], [140, 120], [40, 120]] as Pt[]).map(([x, y]) => globalPxToLonLat([X0 + x, Y0 + y], ZOOM));
    const empty: Building = { ...bld('e', null), ring: [...ring, ring[0]!] };
    const res = await request(server).post('/api/analyses').send({ address: '빈 땅', buildings: [empty] }).expect(201);
    expect(res.body.imageCheck).toEqual({ notVisibleIds: ['e'], uncertainIds: [] });
    expect(res.body.state.excludedIds).toEqual(['e']);
    expect(res.body.results[0]).toMatchObject({ included: false });
    // 사용자가 다시 포함해도 확인 결과는 남는다
    const base = { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] };
    const rerun = await request(server).post(`/api/analyses/${res.body.id}/run`).send(base).expect(200);
    expect(rerun.body.results[0]).toMatchObject({ included: true });
    expect(rerun.body.imageCheck.notVisibleIds).toEqual(['e']);
  });

  it('mask PNG has the image size, red module and array pixels', async () => {
    const res = await request(server).post('/api/analyses').send({ address: 'x', buildings: [bld('a', 100)] }).expect(201);
    const png = Buffer.from(res.body.maskPng.slice('data:image/png;base64,'.length), 'base64');
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 20, height: 20, channels: 4 });
    const px = (x: number, y: number) => Array.from(data.subarray(4 * (y * 20 + x), 4 * (y * 20 + x) + 4));
    expect(px(6, 7)).toEqual([255, 0, 0, 200]); // 모듈
    expect(px(7, 7)).toEqual([255, 0, 0, 90]); // 외곽(모듈 사이 틈)
    expect(px(4, 4)[3]).toBe(0); // 어레이 바깥으로 넓히지 않는다
    expect(px(0, 0)[3]).toBe(0); // 투명
  });

  it('serves the stored image as image/jpeg', async () => {
    const res = await request(server).post('/api/analyses').send({ address: 'x', buildings: [bld('a', 100)] }).expect(201);
    const img = await request(server).get(`/api/analyses/${res.body.id}/image`).expect(200);
    expect(img.headers['content-type']).toMatch(/^image\/jpeg/);
    const meta = await sharp(img.body as Buffer).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 20, height: 20 });
    await request(server).get('/api/analyses/00000000-0000-0000-0000-000000000000/image').expect(404)
      .expect({ message: '분석 기록을 찾지 못했습니다.' });
  });

  it('returns guidance messages on errors', async () => {
    await request(server).post('/api/analyses').send({ address: 'x', buildings: [] }).expect(400)
      .expect({ message: '분석할 건물을 한 개 이상 선택해 주세요.' });
    stitch.failWith(new ImageTooLargeError());
    await request(server).post('/api/analyses').send({ address: 'x', buildings: [bld('a', 100)] }).expect(422)
      .expect({ message: '단지가 너무 넓어 한 번에 분석할 수 없습니다. 건물 선택을 줄여 다시 시도해 주세요.' });
    stitch.failWith(new TileFetchError('x'));
    await request(server).post('/api/analyses').send({ address: 'x', buildings: [bld('a', 100)] }).expect(502)
      .expect({ message: '브이월드 영상을 받지 못했습니다. 잠시 후 다시 시도해 주세요.' });
    await request(server).get('/api/analyses/00000000-0000-0000-0000-000000000000').expect(404)
      .expect({ message: '분석 기록을 찾지 못했습니다.' });
    await request(server).get('/api/analyses/not-a-uuid').expect(404)
      .expect({ message: '분석 기록을 찾지 못했습니다.' });
    await request(server).post('/api/analyses/00000000-0000-0000-0000-000000000000/run')
      .send({ sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] }).expect(404)
      .expect({ message: '분석 기록을 찾지 못했습니다.' });
  });

  it('validates the request bodies', async () => {
    for (const address of [undefined, '', '   ', 3]) {
      await request(server).post('/api/analyses').send({ address, buildings: [bld('a', 100)] }).expect(400)
        .expect({ message: '주소를 입력해 주세요.' });
    }
    await request(server).post('/api/analyses').send({ address: 'x' }).expect(400)
      .expect({ message: '분석할 건물을 한 개 이상 선택해 주세요.' });
    await request(server).post('/api/analyses').send({ address: 'x', buildings: [{ id: 'a', ring: 'bad' }] }).expect(400)
      .expect({ message: '건물 정보가 올바르지 않습니다.' });
    expect(stitch.calls).toBe(0);

    const res = await request(server).post('/api/analyses').send({ address: 'x', buildings: [bld('a', 100)] }).expect(201);
    const base = { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] };
    for (const bad of [
      {},
      { ...base, sensitivity: '1' },
      { ...base, globalOffset: [0] },
      { ...base, globalOffset: [0, 'x'] },
      { ...base, offsets: { a: [1] } },
      { ...base, offsets: [] },
      { ...base, excludedIds: [1] },
      { ...base, excludedIds: 'a' },
      { ...base, manualArrays: 'x' },
      { ...base, manualArrays: [{ ring: [[0, 0], [1, 1]] }] },
      { ...base, manualArrays: [{ ring: [[0, 0], [1, 1], [500, 0]] }] },
    ]) {
      await request(server).post(`/api/analyses/${res.body.id}/run`).send(bad).expect(400)
        .expect({ message: '설정 값이 올바르지 않습니다.' });
    }
  });

  it('카카오 지도에 직접 그린 어레이를 어레이 외곽 면적에 더한다(자동 판정과 겹친 곳은 한 번만)', async () => {
    const res = await request(server).post('/api/analyses').send({ address: '테스트 주소', buildings: [bld('a', 100)] }).expect(201);
    const ll = (pts: Pt[]) => pts.map(([x, y]) => globalPxToLonLat([X0 + x, Y0 + y], ZOOM));
    const base = { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] };
    // 3~6열 × 3~10행(32칸) 중 5~6열 × 5~9행(10칸)은 자동 판정 어레이와 겹친다 → 22칸 더해짐.
    const inside = { ring: ll([[3, 3], [7, 3], [7, 11], [3, 11]]) };
    const outside = { ring: ll([[14, 14], [18, 14], [18, 18], [14, 18]]) };
    const run = await request(server).post(`/api/analyses/${res.body.id}/run`)
      .send({ ...base, manualArrays: [inside, outside] }).expect(200);
    expect(run.body.results[0].arrayAreaM2).toBeCloseTo(47, 5);
    expect(run.body.results[0].manualAreaM2).toBeCloseTo(22, 5);
    expect(run.body.results[0].moduleAreaM2).toBeCloseTo(20, 5); // 모듈 기준에는 더하지 않는다
    expect(run.body.totals.manualAreaM2).toBeCloseTo(22, 5);
    expect(run.body.manualAssignedIds).toEqual(['a', null]);
    expect(run.body.state.manualArrays).toHaveLength(2);
    // 다시 열어도 그대로
    const again = await request(server).get(`/api/analyses/${res.body.id}`).expect(200);
    expect(again.body.totals.arrayAreaM2).toBeCloseTo(47, 5);
    expect(again.body.manualAssignedIds).toEqual(['a', null]);
    // 동을 제외하면 그 동에 그린 것도 빠진다
    const ex = await request(server).post(`/api/analyses/${res.body.id}/run`)
      .send({ ...base, excludedIds: ['a'], manualArrays: [inside] }).expect(200);
    expect(ex.body.totals.manualAreaM2).toBe(0);
  });

  it('지우기 영역 안의 자동 판정은 모듈·어레이 모두 빼고, 더하기 도형이 겹치면 더하기가 우선한다', async () => {
    const res = await request(server).post('/api/analyses').send({ address: '테스트 주소', buildings: [bld('a', 100)] }).expect(201);
    const ll = (pts: Pt[]) => pts.map(([x, y]) => globalPxToLonLat([X0 + x, Y0 + y], ZOOM));
    const base = { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] };
    // 4~6열 × 4~10행: 모듈 5~6열(10칸)과 어레이 5~6열(10칸)이 빠진다.
    const box = ll([[4, 4], [7, 4], [7, 11], [4, 11]]);
    const erased = await request(server).post(`/api/analyses/${res.body.id}/run`)
      .send({ ...base, manualArrays: [{ ring: box, kind: 'erase' }] }).expect(200);
    expect(erased.body.results[0].moduleAreaM2).toBeCloseTo(10, 5);
    expect(erased.body.results[0].arrayAreaM2).toBeCloseTo(15, 5);
    expect(erased.body.results[0].erasedAreaM2).toBeCloseTo(10, 5);
    expect(erased.body.totals.erasedAreaM2).toBeCloseTo(10, 5);
    expect(erased.body.state.manualArrays).toEqual([{ ring: box, kind: 'erase' }]);
    // 같은 자리에 더하기 도형도 있으면 그 21칸은 어레이로 센다.
    const both = await request(server).post(`/api/analyses/${res.body.id}/run`)
      .send({ ...base, manualArrays: [{ ring: box, kind: 'erase' }, { ring: box }] }).expect(200);
    expect(both.body.results[0].arrayAreaM2).toBeCloseTo(36, 5);
    expect(both.body.results[0].manualAreaM2).toBeCloseTo(21, 5);
    await request(server).post(`/api/analyses/${res.body.id}/run`)
      .send({ ...base, manualArrays: [{ ring: box, kind: 'cut' }] }).expect(400);
  });

  it('찾을 범위 안에서는 윤곽 없이도 태양광을 찾고, 옥상과 겹친 곳은 두 번 세지 않는다', async () => {
    const res = await request(server).post('/api/analyses').send({ address: '테스트 주소', buildings: [bld('a', 100)] }).expect(201);
    const ll = (pts: Pt[]) => pts.map(([x, y]) => globalPxToLonLat([X0 + x, Y0 + y], ZOOM));
    const base = { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] };
    const whole = { ring: ll([[0, 0], [20, 0], [20, 20], [0, 20]]), kind: 'detect' };
    // 동을 빼도(윤곽이 엉뚱한 경우) 범위 안의 어레이 25칸을 찾는다. 분모에는 넣지 않는다.
    const only = await request(server).post(`/api/analyses/${res.body.id}/run`)
      .send({ ...base, excludedIds: ['a'], manualArrays: [whole] }).expect(200);
    expect(only.body.totals.arrayAreaM2).toBeCloseTo(25, 5);
    expect(only.body.totals.detectAreaM2).toBeCloseTo(25, 5);
    expect(only.body.totals.denominatorM2).toBe(0);
    expect(only.body.detectResults).toEqual([expect.objectContaining({ index: 0 })]);
    expect(only.body.manualAssignedIds).toEqual([null]);
    expect(Object.keys(only.body.pvOutlines)).toEqual(['detect:0']);
    // 동도 포함하면 옥상 안의 어레이는 그 동에서 세고, 범위에서는 빼서 합계가 같다.
    const both = await request(server).post(`/api/analyses/${res.body.id}/run`)
      .send({ ...base, manualArrays: [whole] }).expect(200);
    expect(both.body.totals.arrayAreaM2).toBeCloseTo(25, 5);
    expect(both.body.totals.detectAreaM2).toBeCloseTo(0, 5);
    // 범위 안, 어느 동에도 안 붙은 지우기 영역은 범위에 적용된다.
    const erase = { ring: ll([[4, 4], [7, 4], [7, 11], [4, 11]]), kind: 'erase' };
    const er = await request(server).post(`/api/analyses/${res.body.id}/run`)
      .send({ ...base, excludedIds: ['a'], manualArrays: [whole, erase] }).expect(200);
    expect(er.body.totals.arrayAreaM2).toBeCloseTo(15, 5);
  });

  it('자동 판정 끄기: 자동 모듈·어레이는 모두 빠지고 직접 그린 어레이만 센다(다시 켜면 돌아온다)', async () => {
    const res = await request(server).post('/api/analyses').send({ address: '테스트 주소', buildings: [bld('a', 100)] }).expect(201);
    const ll = (pts: Pt[]) => pts.map(([x, y]) => globalPxToLonLat([X0 + x, Y0 + y], ZOOM));
    const base = { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] };
    const drawn = { ring: ll([[3, 3], [7, 3], [7, 11], [3, 11]]) };
    const off = await request(server).post(`/api/analyses/${res.body.id}/run`)
      .send({ ...base, autoOff: true, manualArrays: [drawn] }).expect(200);
    expect(off.body.totals.moduleAreaM2).toBe(0);
    expect(off.body.totals.arrayAreaM2).toBeCloseTo(32, 5);
    expect(off.body.state.autoOff).toBe(true);
    const on = await request(server).post(`/api/analyses/${res.body.id}/run`).send(base).expect(200);
    expect(on.body.totals.arrayAreaM2).toBeCloseTo(25, 5);
    expect(on.body.state.autoOff).toBeUndefined();
    await request(server).post(`/api/analyses/${res.body.id}/run`).send({ ...base, autoOff: 'yes' }).expect(400);
  });

  it('카카오 표시 이동(kakaoOffsets)은 저장만 하고 계산은 바꾸지 않는다', async () => {
    const res = await request(server).post('/api/analyses').send({ address: '테스트 주소', buildings: [bld('a', 100)] }).expect(201);
    const base = { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] };
    const plain = await request(server).post(`/api/analyses/${res.body.id}/run`).send(base).expect(200);
    const moved = await request(server).post(`/api/analyses/${res.body.id}/run`)
      .send({ ...base, kakaoOffsets: { a: [0.00002, -0.00001] } }).expect(200);
    expect(moved.body.state.kakaoOffsets).toEqual({ a: [0.00002, -0.00001] });
    expect(moved.body.totals).toEqual(plain.body.totals);
    await request(server).post(`/api/analyses/${res.body.id}/run`).send({ ...base, kakaoOffsets: { a: [1, 0] } }).expect(400);
  });

  it('DELETE /api/analyses/:id 는 기록과 영상·마스크를 지우고, 다시 지우면 404', async () => {
    const res = await request(server).post('/api/analyses').send({ address: '테스트 주소', buildings: [bld('a', 100)] }).expect(201);
    const id = res.body.id as string;
    await request(server).delete(`/api/analyses/${id}`).expect(204);
    await request(server).get(`/api/analyses/${id}`).expect(404);
    expect([...repo.files.keys()].some((k) => k.includes(id))).toBe(false);
    await request(server).delete(`/api/analyses/${id}`).expect(404);
    await request(server).delete('/api/analyses/not-a-uuid').expect(404);
  });

  it('malformed JSON still answers with only { message }', async () => {
    const res = await request(server)
      .post('/api/analyses')
      .set('Content-Type', 'application/json')
      .send('{"address": ')
      .expect(400);
    expect(Object.keys(res.body)).toEqual(['message']);
    expect(typeof res.body.message).toBe('string');
    expect(res.body.message).toBe(BAD_JSON_MESSAGE);
  });

  it('GET /:id uses the stored result and mask without decoding the image', async () => {
    const res = await request(server).post('/api/analyses').send({ address: 'x', buildings: [bld('a', 100)] }).expect(201);
    const id = res.body.id;
    const base = { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] };
    const last = await request(server).post(`/api/analyses/${id}/run`).send({ ...base, sensitivity: 2, globalOffset: [1, 0] }).expect(200);
    const getImage = vi.spyOn(repo, 'getImage');
    const again = await request(server).get(`/api/analyses/${id}`).expect(200);
    expect(getImage).not.toHaveBeenCalled();
    expect(again.body.maskPng.startsWith('data:image/png;base64,')).toBe(true);
    expect(again.body.maskPng).toBe(last.body.maskPng);
    expect(again.body.totals).toEqual(last.body.totals);
    expect(again.body.results).toEqual(last.body.results);
    expect(again.body.params).toEqual(last.body.params);
    expect(again.body.buildings).toEqual(last.body.buildings);
  });

  it('existing record with a missing stored file answers 404', async () => {
    const res = await request(server).post('/api/analyses').send({ address: 'x', buildings: [bld('a', 100)] }).expect(201);
    const id = res.body.id;
    const nf = { message: '분석 기록을 찾지 못했습니다.' };
    repo.files.delete(maskPathFor(id));
    await request(server).get(`/api/analyses/${id}`).expect(404).expect(nf);
    repo.files.delete(`imagery/${id}.jpg`);
    await request(server).get(`/api/analyses/${id}/image`).expect(404).expect(nf);
    await request(server).post(`/api/analyses/${id}/run`)
      .send({ sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] }).expect(404).expect(nf);
  });

  it('rejects duplicate building ids', async () => {
    await request(server).post('/api/analyses').send({ address: 'x', buildings: [bld('a', 100), bld('a', 50)] }).expect(400)
      .expect({ message: '건물 정보가 올바르지 않습니다.' });
    expect(stitch.calls).toBe(0);
  });

  it('accepts bodies over 100kb and answers 413 in Korean above 2mb', async () => {
    const big = { ...bld('a', 100), name: 'n'.repeat(500_000) };
    await request(server).post('/api/analyses').send({ address: 'x', buildings: [big] }).expect(201);
    const huge = { ...bld('a', 100), name: 'n'.repeat(2_200_000) };
    await request(server).post('/api/analyses').send({ address: 'x', buildings: [huge] }).expect(413)
      .expect({ message: TOO_LARGE_BODY_MESSAGE });
    expect(TOO_LARGE_BODY_MESSAGE).toBe('요청이 너무 큽니다. 건물 선택을 줄여 다시 시도해 주세요.');
  });

  it('allows the web origin to load the image (CORS)', async () => {
    const res = await request(server).post('/api/analyses').send({ address: 'x', buildings: [bld('a', 100)] }).expect(201);
    const img = await request(server).get(`/api/analyses/${res.body.id}/image`).set('Origin', ORIGIN).expect(200);
    expect(img.headers['access-control-allow-origin']).toBe(ORIGIN);
  });

  it('GET /:id/export.xlsx downloads a workbook (not captured by /:id)', async () => {
    const res = await request(server).post('/api/analyses').send({ address: 'x', buildings: [bld('a', 100)] }).expect(201);
    const id: string = res.body.id;
    const x = await request(server).get(`/api/analyses/${id}/export.xlsx`)
      .buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
    expect(x.headers['content-type']).toMatch(/^application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/);
    expect(x.headers['content-disposition']).toBe(`attachment; filename="pv-ratio-${id.slice(0, 8)}.xlsx"`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body as Buffer);
    expect(wb.getWorksheet('동별')!.getCell('A2').value).toBe('a동');
    await request(server).get('/api/analyses/00000000-0000-0000-0000-000000000000/export.xlsx').expect(404)
      .expect({ message: '분석 기록을 찾지 못했습니다.' });
  });
});
