// 외부 API 규격 확인용 스크립트 (작업 1). 실행:
//   cd api && node scripts/probe-vworld.ts "서울 송파구 올림픽로 393"
// (Node 22.18+ 의 타입 제거 기능을 사용합니다. 키 값은 절대 출력하지 않습니다.)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../src/config/env.ts';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = resolve(here, '../test/fixtures');
const RADIUS_M = 300;

const secrets: string[] = [];

function redact(text: string): string {
  return secrets.reduce((t, k) => (k ? t.split(k).join('***') : t), text);
}

function fail(what: string, status: number, body: string): never {
  console.error(`[실패] ${what}: HTTP ${status}`);
  console.error(redact(body).slice(0, 300));
  process.exit(1);
}

async function getText(what: string, url: string, headers?: Record<string, string>) {
  let res: Response;
  try {
    res = await fetch(url, { headers });
  } catch (e) {
    console.error(`[실패] ${what}: 네트워크 오류 (${redact((e as Error).message)})`);
    process.exit(1);
  }
  const text = await res.text();
  if (!res.ok) fail(what, res.status, text);
  return { text, res };
}

function tileXY(lon: number, lat: number, z: number) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n);
  return { x, y };
}

async function main() {
  const address = process.argv[2];
  if (!address) {
    console.error('사용법: node scripts/probe-vworld.ts "<주소>"');
    process.exit(1);
  }
  try {
    process.loadEnvFile(resolve(here, '../.env'));
  } catch {
    console.error('api/.env 를 읽을 수 없습니다. api/.env.example 을 복사해 키를 채워 주세요.');
    process.exit(1);
  }
  const env = loadEnv(process.env);
  secrets.push(env.VWORLD_KEY, env.KAKAO_REST_KEY);
  mkdirSync(fixtures, { recursive: true });

  // 1. 카카오 주소 검색
  const kakaoUrl = `https://dapi.kakao.com/v2/local/search/address.json?query=${encodeURIComponent(address)}`;
  const kakao = await getText('카카오 주소 검색', kakaoUrl, {
    Authorization: `KakaoAK ${env.KAKAO_REST_KEY}`,
  });
  const doc = JSON.parse(kakao.text).documents?.[0];
  if (!doc) {
    console.error(`[실패] 카카오가 주소를 찾지 못했습니다: ${redact(kakao.text).slice(0, 300)}`);
    process.exit(1);
  }
  const lon = Number(doc.x);
  const lat = Number(doc.y);
  console.log(`좌표: lon=${lon}, lat=${lat}`);

  // 2. 300 m 범위 건물
  const dLat = RADIUS_M / 111320;
  const dLon = RADIUS_M / (111320 * Math.cos((lat * Math.PI) / 180));
  const bbox = [lon - dLon, lat - dLat, lon + dLon, lat + dLat].join(',');
  const bUrl =
    `https://api.vworld.kr/req/data?service=data&request=GetFeature&data=LT_C_BLDGINFO` +
    `&key=${env.VWORLD_KEY}&domain=${encodeURIComponent(env.VWORLD_DOMAIN)}` +
    `&geomFilter=BOX(${bbox})&crs=EPSG:4326&format=json&size=1000&page=1`;
  const b = await getText('브이월드 건물 요청', bUrl);
  writeFileSync(resolve(fixtures, 'vworld-buildings.json'), b.text);
  const bJson = JSON.parse(b.text);
  const features = bJson?.response?.result?.featureCollection?.features ?? [];
  console.log(`건물 건수: ${features.length} (status=${bJson?.response?.status})`);
  if (features[0]) {
    console.log('첫 건물 속성 이름:', Object.keys(features[0].properties ?? {}).join(', '));
    console.log('첫 건물 도형 종류:', features[0].geometry?.type);
  } else {
    console.log('응답 구조 확인 필요. 최상위 키:', Object.keys(bJson ?? {}).join(', '));
  }

  // 3. 타일 z19, z18
  for (const z of [19, 18]) {
    const { x, y } = tileXY(lon, lat, z);
    const tUrl = `https://api.vworld.kr/req/wmts/1.0.0/${env.VWORLD_KEY}/Satellite/${z}/${y}/${x}.jpeg`;
    let res: Response;
    try {
      res = await fetch(tUrl);
    } catch (e) {
      console.error(`[실패] 타일 z${z}: 네트워크 오류 (${redact((e as Error).message)})`);
      process.exit(1);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const type = res.headers.get('content-type');
    if (!res.ok) fail(`타일 z${z}`, res.status, buf.toString('utf8'));
    console.log(`타일 z${z} (x=${x}, y=${y}): ${buf.length} bytes, content-type=${type}`);
    if (!type?.startsWith('image/')) {
      console.error(`[경고] 이미지가 아닙니다: ${buf.toString('utf8', 0, 300)}`);
    }
    if (z === 19) writeFileSync(resolve(fixtures, 'tile-z19.jpeg'), buf);
  }
}

main().catch((e) => {
  console.error('[실패]', redact((e as Error).message));
  process.exit(1);
});
