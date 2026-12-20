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

  // 2-1. 연속지적도: 입력 좌표가 속한 필지 (건물 레이어에 필지 번호가 없어서 확인)
  const pUrl =
    `https://api.vworld.kr/req/data?service=data&request=GetFeature&data=LP_PA_CBND_BUBUN` +
    `&key=${env.VWORLD_KEY}&domain=${encodeURIComponent(env.VWORLD_DOMAIN)}` +
    `&geomFilter=POINT(${lon} ${lat})&crs=EPSG:4326&format=json&size=10&page=1`;
  const pr = await fetch(pUrl).catch((e) => {
    console.error(`[경고] 필지 요청 네트워크 오류 (${redact((e as Error).message)})`);
    return null;
  });
  if (pr) {
    const text = await pr.text();
    writeFileSync(resolve(fixtures, 'vworld-parcel.json'), text);
    let pJson: any = null;
    try { pJson = JSON.parse(text); } catch { /* 아래에서 안내 */ }
    const parcels = pJson?.response?.result?.featureCollection?.features ?? [];
    console.log(`필지 요청: HTTP ${pr.status}, status=${pJson?.response?.status ?? '?'}, 필지 ${parcels.length}건`);
    if (parcels[0]) {
      const props = parcels[0].properties ?? {};
      console.log('필지 속성 이름:', Object.keys(props).join(', '));
      console.log('필지 번호(pnu):', props.pnu ?? '(없음)', '/ 지번:', props.addr ?? props.jibun ?? '(없음)');
      const polys: number[][][][] = parcels[0].geometry?.type === 'Polygon'
        ? [parcels[0].geometry.coordinates] : parcels[0].geometry?.coordinates ?? [];
      const inside = (x: number, y: number) => polys.some((poly) => {
        const r = poly[0]; let c = false;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
        }
        return c;
      });
      const names: string[] = [];
      for (const f of features) {
        const ring = f.geometry?.coordinates?.[0]?.[0] ?? [];
        if (!ring.length) continue;
        const cx = ring.reduce((a: number, p: number[]) => a + p[0], 0) / ring.length;
        const cy = ring.reduce((a: number, p: number[]) => a + p[1], 0) / ring.length;
        if (inside(cx, cy)) names.push(`${f.properties?.bld_nm ?? ''} ${f.properties?.dong_nm ?? ''}`.trim() || '(이름 없음)');
      }
      console.log(`이 필지 안에 중심이 있는 건물: ${names.length}건 → ${names.join(', ')}`);
    } else {
      console.log('필지 응답 앞부분:', redact(text).slice(0, 300));
    }
  }

  // 2-2. 단지 영상 확인용: 입력 좌표 둘레 250 m의 19단계 타일을 받아 브라우저로 볼 수 있는 파일로 저장
  //      (영상 저장 약관을 확인하기 전이므로 GitHub에 올라가지 않는 probe-out 폴더에 둔다)
  const out = resolve(here, '../probe-out');
  mkdirSync(out, { recursive: true });
  const R = 250;
  const mLat = R / 111320;
  const mLon = R / (111320 * Math.cos((lat * Math.PI) / 180));
  const a = tileXY(lon - mLon, lat + mLat, 19);
  const bt = tileXY(lon + mLon, lat - mLat, 19);
  const jobs: Array<{ x: number; y: number }> = [];
  for (let y = a.y; y <= bt.y; y++) for (let x = a.x; x <= bt.x; x++) jobs.push({ x, y });
  let failed = 0;
  for (let i = 0; i < jobs.length; i += 6) {
    await Promise.all(jobs.slice(i, i + 6).map(async ({ x, y }) => {
      const r = await fetch(`https://api.vworld.kr/req/wmts/1.0.0/${env.VWORLD_KEY}/Satellite/19/${y}/${x}.jpeg`).catch(() => null);
      if (!r || !r.ok) { failed++; return; }
      writeFileSync(resolve(out, `${x}_${y}.jpeg`), Buffer.from(await r.arrayBuffer()));
    }));
  }
  const cells = jobs.map(({ x, y }) =>
    `<img src="${x}_${y}.jpeg" style="position:absolute;left:${(x - a.x) * 256}px;top:${(y - a.y) * 256}px;width:256px;height:256px">`).join('\n');
  writeFileSync(resolve(out, 'mosaic.html'),
    `<!doctype html><meta charset="utf-8"><title>브이월드 19단계 영상 확인</title>` +
    `<p>입력 주소 둘레 약 ${R} m, 19단계 타일 ${jobs.length}장 (실패 ${failed}장)</p>` +
    `<div style="position:relative;width:${(bt.x - a.x + 1) * 256}px;height:${(bt.y - a.y + 1) * 256}px">${cells}</div>`);
  console.log(`단지 영상: 타일 ${jobs.length}장 중 ${jobs.length - failed}장 저장 → api/probe-out/mosaic.html 을 브라우저로 열어 보세요`);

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
