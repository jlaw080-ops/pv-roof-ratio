# 옥상 태양광 설치비율 분석 도구 개발계획

Dec 16, 2026 @jlaw

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 주소를 넣으면 단지의 옥상 태양광 면적 ÷ 건축면적을 동별·합계로 계산하고, 근거 그림이 든 보고서를 내주는 웹 도구를 만든다.

**Architecture:** NestJS 서버(`api/`)가 카카오로 주소를 좌표로 바꾸고, 브이월드에서 건물 윤곽과 영상 타일을 받아 한 장으로 이어 붙인 뒤, 윤곽 안 픽셀을 색 기준으로 판정해 면적을 계산한다. React 화면(`web/`)은 카카오맵에서 건물을 고르고, 분석 영상 위에 결과를 겹쳐 보여 주며, 민감도나 윤곽 위치가 바뀌면 서버에 다시 계산을 요청한다. 분석 기록은 Neon(PostgreSQL)에, 분석 영상은 Vercel Blob(비공개)에 둔다.

**Tech Stack:** Node 22.18 이상, TypeScript(ESM), NestJS 12, Vitest, sharp, @turf/area, exceljs, @neondatabase/serverless, @vercel/blob · Vite, React, Vitest, Kakao Maps JavaScript SDK · GitHub, Vercel(프로젝트 2개)

**Spec:** `docs/superpowers/specs/2026-12-16-rooftop-pv-ratio-design.md` ([옥상 태양광 설치비율 자동 분석 도구 설계서](https://claude.ai/artifact/2N1QJC8JXmVH2SnvatS3k7)를 Markdown으로 내보낸 파일)

**이 계획의 저장 위치:** `docs/superpowers/plans/2026-12-16-rooftop-pv-ratio.md`

## 읽는 법

작업은 14개이고 위에서 아래로 순서대로 진행합니다. 작업 1\~10은 서버, 11\~13은 화면, 14는 배포와 검증입니다. 각 작업은 '테스트를 먼저 쓰고, 실패를 확인하고, 구현하고, 통과를 확인하고, 저장(커밋)'하는 순서로 되어 있습니다. 코드 조각은 Claude Code가 읽는 부분이므로, 직접 확인하실 곳은 **직접 하실 일**, **전역 제약**, 그리고 각 작업의 '중단 조건'입니다.

## 설계서에서 더 정한 것

설계서가 개발 단계에 맡긴 부분을 이 계획에서 아래처럼 정했습니다.

| 결정 | 이유 |
| --- | --- |
| 영상은 브이월드 타일을 받아 서버에서 이어 붙임 | 타일은 픽셀과 좌표의 관계가 수식으로 정해져 면적 계산이 정확함 |
| 저장소 하나에 `api/`와 `web/` 두 폴더, Vercel 프로젝트도 두 개 | NestJS와 화면을 각각 검증된 방식으로 배포 |
| 건물 선택은 카카오맵에서, 분석 결과는 별도의 '분석 영상' 화면에서 표시 | 분석에 쓴 영상 위에 그대로 겹쳐야 판정 근거가 정확히 보임 |
| 분석 영상 한 장을 Vercel Blob(비공개)에 보관하고 다시 계산할 때 재사용 | 민감도를 바꿀 때마다 타일을 다시 받지 않기 위해 |
| PDF는 보고서 화면을 브라우저 인쇄로 저장, 엑셀은 서버에서 생성 | 한글 글꼴 문제 없이 가장 단순함 |
| 검증용 '참값 그리기' 모드 추가 (주소 끝에 `?truth=1`) | 설계서의 완료 기준(5%p 이내)을 확인할 수단이 필요함 |

## 직접 하실 일

인증키 발급과 계정 설정은 본인만 할 수 있습니다. 키는 채팅에 붙여 넣지 말고 아래에 적힌 파일이나 Vercel 설정 화면에만 입력해 주세요.

**개발 시작 전**

- [ ] GitHub에 빈 저장소 `pv-roof-ratio`를 만들고 컴퓨터에 내려받습니다.
- [ ] 설계서와 이 계획을 Markdown으로 내보내 저장소의 `docs/superpowers/specs/`와 `docs/superpowers/plans/`에 위 이름으로 넣습니다.
- [ ] 브이월드(vworld.kr)에 가입해 오픈API 인증키를 발급받습니다. 개발 단계 키면 됩니다.
- [ ] 카카오 디벨로퍼스에서 앱을 만들고 카카오맵 사용 설정을 켭니다. REST API 키와 JavaScript 키를 확인하고, JavaScript SDK 도메인에 `http://localhost:5173`을 등록합니다.
- [ ] Neon(neon.com)에서 새 프로젝트를 만들고 연결 문자열(`postgresql://...`로 시작)을 확인합니다. 작업 1의 API 확인만 할 때는 비워 두지 말고 임시 글자를 넣어도 됩니다.
- [ ] Vercel에서 Blob 저장소를 **비공개(Private)**로 만들고 읽기·쓰기 토큰(`BLOB_READ_WRITE_TOKEN`)을 확인합니다. 작업 9 전까지만 하면 됩니다.

**작업 1에서 (Claude Code가 예시 파일을 만든 뒤)**

- [ ] `api/.env.example`을 `api/.env`로, `web/.env.example`을 `web/.env`로 복사해 키를 채웁니다. 이 두 파일은 GitHub에 올라가지 않습니다.

**작업 14에서**

- [ ] Vercel 프로젝트 2개를 만들고 환경변수를 입력합니다. 순서는 작업 14에 있습니다.
- [ ] 정확도를 확인할 검증 단지 3곳을 정합니다. 준공 후 몇 년이 지나 브이월드 영상에 옥상 태양광이 보이는 단지여야 합니다.
- [ ] 실제 사용 전에 브이월드 운영 단계 키를 신청합니다.

## 파일 구조

판정 로직(`pv/`)은 외부 서비스나 저장소를 모르는 순수 함수로만 두어, 나중에 AI 검출로 바꾸더라도 이 폴더만 교체하면 됩니다.

```
pv-roof-ratio/
├─ api/                              NestJS 서버 (Vercel 프로젝트 1)
│  ├─ src/
│  │  ├─ main.ts, app.module.ts
│  │  ├─ types.ts                    API 응답 타입
│  │  ├─ config/env.ts               환경변수 읽기·검사
│  │  ├─ geo/tile-math.ts            경위도 ↔ 타일·픽셀, 픽셀당 m
│  │  ├─ geo/polygon.ts              다각형 채우기, 면적, 이동
│  │  ├─ pv/classify.ts              색 기준 판정, 민감도 → 기준값
│  │  ├─ pv/morphology.ts            잡음 제거, 틈 메움
│  │  ├─ pv/analyze.ts               동별·합계 면적과 비율
│  │  ├─ kakao/kakao.client.ts       주소 → 좌표
│  │  ├─ geocode/geocode.controller.ts
│  │  ├─ vworld/vworld.constants.ts  확인된 URL·필드 이름
│  │  ├─ vworld/vworld.client.ts     건물 윤곽, 타일
│  │  ├─ buildings/buildings.controller.ts
│  │  ├─ imagery/stitch.service.ts   타일 이어 붙이기
│  │  ├─ analyses/analyses.repository.ts   Neon·Blob 저장 + 테스트용 메모리 저장
│  │  ├─ analyses/analyses.service.ts
│  │  ├─ analyses/analyses.controller.ts
│  │  └─ export/xlsx.ts              엑셀 생성
│  ├─ scripts/probe-vworld.ts        외부 API 확인용 (작업 1)
│  └─ test/fixtures/                 실제 응답 표본
├─ web/                              React 화면 (Vercel 프로젝트 2)
│  └─ src/
│     ├─ types.ts                    api/src/types.ts와 같은 내용
│     ├─ api.ts, kakao.ts, route.ts
│     ├─ selection.ts, adjust.ts, format.ts
│     ├─ App.tsx, print.css
│     └─ components/
│        ├─ AddressSearch.tsx, KakaoMap.tsx, BuildingList.tsx
│        ├─ ImageryCanvas.tsx, ResultsPanel.tsx
│        └─ ReportView.tsx, HistoryList.tsx
├─ db/migrations/0001_analyses.sql
└─ docs/
   ├─ api-notes.md                   작업 1에서 확인한 외부 API 규격
   ├─ validation.md                  작업 14 검증 결과
   └─ superpowers/specs/, plans/
```

테스트 파일은 대상 파일 옆에 `*.spec.ts`(api), `*.test.ts`(web)로 둡니다.

## Global Constraints

모든 작업에 적용되는 규칙입니다. 값은 설계서에서 그대로 가져왔습니다.

- **판정 기본값**: 청색−적색 > 8, 녹색−적색 > 8, 밝기(적+녹+청) 210 초과 420 미만, 2×2 열림, 4 ㎡ 미만 덩어리 제거.
- **어레이 외곽**: 모듈 마스크에 5×5 닫힘 → 구멍 채움 → 3×3 팽창(테두리 1픽셀).
- **두 수치를 항상 함께 표시**: 모듈 픽셀 기준(하한)과 어레이 외곽 기준(대표값).
- **분모**: 건축물대장 건축면적이 0보다 큰 숫자면 그 값, 아니면 윤곽 도형의 면적. 어느 쪽을 썼는지 동별로 표시.
- **신뢰 낮음**: 옥상 픽셀 중 그림자(밝기 190 미만) 비율이 50% 이상. 밝기 190은 수작업 표본(그림자 중앙값 165, 옥상 마감 321)을 보고 이 계획에서 정한 값.
- **확대 단계**: 19 (서울 위도에서 1픽셀 약 0.24 m). 1픽셀이 0.3 m를 넘는 단계로는 분석하지 않음.
- **분석 범위**: 한 번에 한 단지. 이어 붙인 영상의 한 변은 최대 4096픽셀.
- **인증키**: 브이월드 키, 카카오 REST 키, Neon 연결 문자열(`DATABASE_URL`), Blob 토큰(`BLOB_READ_WRITE_TOKEN`)은 서버 환경변수로만 사용. 화면에는 카카오 JavaScript 키만. 키를 코드나 커밋에 적지 않음.
- **저장하는 것**: 사용자가 입력한 주소 문자열, 브이월드에서 받은 건물 정보, 분석 영상, 설정, 계산 결과. 카카오 API 응답(좌표 포함)은 저장하지 않음.
- **분석용 영상**: 브이월드 공식 API로 받은 것만 사용. 지도 화면 캡처 금지.
- **항상 표시하는 문구** (화면과 보고서, 글자 그대로):
  - `분석 영상: 브이월드(국토교통부) 영상지도. 촬영 시점이 현재와 다를 수 있으며, 신축 단지는 반영되지 않았을 수 있습니다.`
  - `이 결과는 개략 검토용이며 설계도서나 설치확인서의 수치를 대신하지 않습니다.`
- **범위 밖**: 로그인, 여러 주소 일괄 처리, 발전량·용량 계산, BIPV·지상 태양광, AI 검출 모델.
- **사용자에게 보이는 글**은 모두 한국어.

## Review Focus

설계서가 따로 적지 않았지만 실제 사용에서 가장 먼저 부딪힐 상황 다섯 가지입니다. 각 상황의 테스트는 괄호 안 작업에 들어 있습니다.

1. **건물 윤곽이 한 건도 없는 주소**(신축 단지): 오류가 아니라 빈 목록과 '직접 그리기' 안내가 나와야 한다. (작업 7, 11)
2. **건축면적 속성이 비었거나 0인 건물**: 비율이 무한대나 오류가 되지 않고 윤곽 도형 면적으로 계산되며, 표에 '윤곽 도형'이라고 표시된다. (작업 7, 9)
3. **주소를 찾지 못함**(오타, 건물명만 입력): 빈 지도가 아니라 다시 입력하라는 안내가 나온다. (작업 6)
4. **윤곽을 끌다가 영상 밖으로 나감**: 그 동은 '계산 불가'로 표시되고 합계에서 빠지며, 나머지 동의 결과는 그대로다. (작업 3, 5, 9)
5. **단지가 너무 넓거나 타일 일부를 못 받음**: 일부만 분석한 결과를 내지 않고, 무엇을 하면 되는지 알려 주는 안내가 나온다. (작업 8, 9)

## 작업 1: 저장소 뼈대와 외부 API 확인

브이월드 개발자 문서를 설계 단계에서 열지 못했습니다. 그래서 첫 작업에서 실제 키로 호출해 규격을 확정하고, 이후 작업은 그 결과 위에서 진행합니다.

**Files:**

- Create: `api/`(Nest CLI 기본 구조), `web/`(Vite react-ts 기본 구조), 루트 `.gitignore`
- Create: `api/src/config/env.ts`, `api/src/config/env.spec.ts`, `api/.env.example`, `web/.env.example`
- Create: `api/scripts/probe-vworld.ts`, `docs/api-notes.md`, `api/src/vworld/vworld.constants.ts`
- Create: `api/test/fixtures/vworld-buildings.json`, `api/test/fixtures/tile-z19.jpeg`

**Interfaces:**

- Produces: `loadEnv(source: Record<string, string | undefined>): Env`. 빠진 변수가 있으면 `Error('Missing env: <이름>')`.
- Produces: `vworld.constants.ts`의 `MAX_ZOOM`, `PAGE_SIZE`, `tileUrl(z, x, y, key)`, `buildingsUrl(bbox, key, domain, page)`, `FIELD = { pnu, name, dong, buildingAreaM2 }`(응답 속성의 실제 필드 이름).

```ts
export interface Env {
  VWORLD_KEY: string; VWORLD_DOMAIN: string; KAKAO_REST_KEY: string;
  DATABASE_URL: string; BLOB_READ_WRITE_TOKEN: string; WEB_ORIGIN: string;
}
```

- [ ] **Step 1:** `npx @nestjs/cli new api --package-manager npm --skip-git`, `npm create vite@latest web -- --template react-ts` 실행. 루트 `.gitignore`에 `node_modules`, `.env`, `dist` 추가. `.env.example` 두 개에는 변수 이름만 적고 값은 비움(`web`은 `VITE_API_BASE_URL`, `VITE_KAKAO_JS_KEY`).
- [ ] **Step 2: 실패하는 테스트 작성** (`env.spec.ts`)

```ts
it('names the missing variable', () => {
  expect(() => loadEnv({})).toThrow('Missing env: VWORLD_KEY');
});
it('returns all six values', () => {
  const src = { VWORLD_KEY: 'a', VWORLD_DOMAIN: 'b', KAKAO_REST_KEY: 'c',
    DATABASE_URL: 'd', BLOB_READ_WRITE_TOKEN: 'e', WEB_ORIGIN: 'f' };
  expect(loadEnv(src)).toEqual(src);
});
```

- [ ] **Step 3:** `cd api && npm test -- env` → FAIL(`loadEnv` 없음) 확인.
- [ ] **Step 4:** `loadEnv` 구현 후 같은 명령 → PASS.
- [ ] **Step 5:** 사용자가 `api/.env`를 채웠는지 확인. 비어 있으면 여기서 멈추고 요청.
- [ ] **Step 6:** `probe-vworld.ts` 작성·실행(`npx ts-node scripts/probe-vworld.ts "서울 송파구 올림픽로 393"`). 하는 일:
  1. 카카오 주소 검색으로 좌표를 얻어 출력.
  2. 그 좌표 주변 300 m 범위의 건물을 요청해 건수와 첫 건의 속성 이름을 출력하고, 응답 원문을 `vworld-buildings.json`으로 저장.
  3. 같은 위치의 타일을 확대 단계 19, 18에서 한 장씩 받아 크기·형식을 출력하고 19단계 타일을 `tile-z19.jpeg`로 저장.

요청은 아래 **예상 규격**으로 시작합니다. 이 값은 공식 문서로 확인한 것이 아니므로, 실패하면 브이월드 개발자 문서(vworld.kr의 오픈API 안내)를 열어 바로잡습니다.

```
타일   https://api.vworld.kr/req/wmts/1.0.0/{key}/Satellite/{z}/{y}/{x}.jpeg     (순서 z/y/x)
건물   https://api.vworld.kr/req/data?service=data&request=GetFeature&data=LT_C_BLDGINFO
       &key={key}&domain={domain}&geomFilter=BOX(minLon,minLat,maxLon,maxLat)
       &crs=EPSG:4326&format=json&size=1000&page={page}
주소   https://dapi.kakao.com/v2/local/search/address.json?query=...   (헤더 Authorization: KakaoAK {REST 키})
```

- [ ] **Step 7:** `docs/api-notes.md`에 기록: 확정된 요청 주소, 최대 확대 단계, 한 번에 받을 수 있는 건물 건수, 속성 필드 이름(필지 번호, 건물명, 동명, 건축면적)과 단위, 도형 좌표 순서, 이용약관의 영상 저장·출처 표기 조건. 같은 값으로 `vworld.constants.ts` 작성.
- [ ] **Step 8: 중단 조건.** 다음 중 하나라도 해당하면 작업 2로 가지 말고 사용자에게 보고: 최대 확대 단계가 18 이하, 건물 응답에 도형이 없음, 건축면적 속성이 아예 없음, 약관이 분석 영상 보관을 금지함.
- [ ] **Step 9: 커밋** `git add -A && git commit -m "scaffold api and web, confirm external API contracts"` (`.env`가 포함되지 않았는지 `git status`로 확인)

## 작업 2: 타일 좌표 계산

**Files:** Create `api/src/geo/tile-math.ts` · Test `api/src/geo/tile-math.spec.ts`

**Interfaces:** Produces (웹 메르카토르 EPSG:3857, 타일 한 변 256픽셀)

```ts
export type LonLat = [number, number];
export type Pt = [number, number];
export interface Bbox { minLon: number; minLat: number; maxLon: number; maxLat: number }
export interface GeoImage { zoom: number; originX: number; originY: number; width: number; height: number; mPerPx: number }
export function lonLatToGlobalPx(p: LonLat, zoom: number): Pt;
export function globalPxToLonLat(p: Pt, zoom: number): LonLat;
export function metersPerPixel(lat: number, zoom: number): number;
export function tileRange(b: Bbox, zoom: number): { xMin: number; xMax: number; yMin: number; yMax: number };
export function lonLatToImagePx(p: LonLat, g: GeoImage): Pt;   // 전역 픽셀 − (originX, originY)
```

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
expect(lonLatToGlobalPx([0, 0], 1)).toEqual([256, 256]);
expect(metersPerPixel(0, 0)).toBeCloseTo(156543.03392, 3);
expect(metersPerPixel(37.5, 19)).toBeCloseTo(0.2369, 3);
const [lon, lat] = globalPxToLonLat(lonLatToGlobalPx([127.11, 37.518], 19), 19);
expect(lon).toBeCloseTo(127.11, 6);
expect(lat).toBeCloseTo(37.518, 6);
expect(tileRange({ minLon: -1, minLat: -1, maxLon: 1, maxLat: 1 }, 1)).toEqual({ xMin: 0, xMax: 1, yMin: 0, yMax: 1 });
expect(lonLatToImagePx([0, 0], { zoom: 1, originX: 200, originY: 200, width: 100, height: 100, mPerPx: 1 })).toEqual([56, 56]);
```

- [ ] **Step 2:** `npm test -- tile-math` → FAIL.
- [ ] **Step 3:** 다섯 함수 구현.
- [ ] **Step 4:** `npm test -- tile-math` → PASS.
- [ ] **Step 5: 커밋** `git commit -am "add tile math"` (새 파일은 `git add` 먼저)

## 작업 3: 다각형 채우기와 면적

**Files:** Create `api/src/geo/polygon.ts` · Test `api/src/geo/polygon.spec.ts` · `npm i @turf/area @turf/helpers`

**Interfaces:** Consumes `Pt`, `LonLat`(작업 2). Produces

```ts
export function rasterizePolygon(ringPx: Pt[], width: number, height: number): Uint8Array; // 안쪽 1, 바깥 0
export function translateRing(ringPx: Pt[], dx: number, dy: number): Pt[];
export function ringAreaM2(ring: LonLat[]): number;   // @turf/area
```

규칙: 픽셀 중심 `(x + 0.5, y + 0.5)`이 다각형 안(홀짝 규칙)이면 1. 영상 밖 부분은 오류 없이 잘라낸다.

- [ ] **Step 1: 실패하는 테스트 작성** (`sum`은 배열 합을 구하는 테스트용 함수)

```ts
const sq: Pt[] = [[2, 2], [12, 2], [12, 12], [2, 12]];
expect(sum(rasterizePolygon(sq, 20, 20))).toBe(100);
expect(sum(rasterizePolygon(translateRing(sq, 13, 0), 20, 20))).toBe(50);   // 절반만 영상 안
expect(sum(rasterizePolygon(translateRing(sq, 100, 0), 20, 20))).toBe(0);   // 전부 영상 밖
const a = ringAreaM2([[127, 37.5], [127.001, 37.5], [127.001, 37.501], [127, 37.501]]);
expect(a).toBeGreaterThan(9500);
expect(a).toBeLessThan(10100);
```

- [ ] **Step 2:** `npm test -- polygon` → FAIL.
- [ ] **Step 3:** 세 함수 구현.
- [ ] **Step 4:** `npm test -- polygon` → PASS.
- [ ] **Step 5: 커밋** `"add polygon rasterizer and area"`

## 작업 4: 모듈 판정과 잡음 제거

**Files:** Create `api/src/pv/classify.ts`, `api/src/pv/morphology.ts` · Test `classify.spec.ts`, `morphology.spec.ts`

**Interfaces:** Produces

```ts
// classify.ts
export interface RgbImage { width: number; height: number; data: Uint8Array }   // RGB, 픽셀당 3바이트
export interface PvParams {
  blueMinusRed: number; greenMinusRed: number; brightnessMin: number; brightnessMax: number;
  minBlobM2: number; shadowBrightnessMax: number;
}
export const DEFAULT_PARAMS: PvParams = {
  blueMinusRed: 8, greenMinusRed: 8, brightnessMin: 210, brightnessMax: 420, minBlobM2: 4, shadowBrightnessMax: 190,
};
export function paramsFromSensitivity(s: number): PvParams;
export function classifyModules(img: RgbImage, p: PvParams): Uint8Array;
export function shadowMask(img: RgbImage, p: PvParams): Uint8Array;

// morphology.ts — 모두 새 배열을 돌려주고, 영상 밖은 0으로 본다
export function open2x2(m: Uint8Array, w: number, h: number): Uint8Array;
export function close(m: Uint8Array, w: number, h: number, k: number): Uint8Array;    // k 홀수
export function dilate(m: Uint8Array, w: number, h: number, k: number): Uint8Array;   // k 홀수
export function fillHoles(m: Uint8Array, w: number, h: number): Uint8Array;
export function removeSmallComponents(m: Uint8Array, w: number, h: number, minPx: number): Uint8Array; // 4-연결, minPx 미만 제거
```

규칙:

- 모듈: `B − R > blueMinusRed` 그리고 `G − R > greenMinusRed` 그리고 `brightnessMin < R+G+B < brightnessMax`.
- 그림자: `R+G+B < shadowBrightnessMax`.
- `paramsFromSensitivity(s)`: s를 반올림해 −5\~5 범위로 제한한 뒤, 기본값에서 `blueMinusRed`와 `greenMinusRed`는 `−s`, `brightnessMin`은 `−8s`, `brightnessMax`는 `+8s`. 나머지는 기본값. s가 클수록 더 많이 잡는다.
- `open2x2`: 전부 1인 2×2 블록에 속한 픽셀만 남는다.

* [ ] **Step 1: 실패하는 테스트 작성.** 판정 테스트는 수작업 기준값을 `M`으로 고정해 넘긴다. 작업 14에서 기본값을 다시 맞춰도 이 테스트는 그대로여야 한다. `grid(rows)`는 `'#'`을 1, `'.'`을 0으로 바꾸는 테스트용 함수.

```ts
const M: PvParams = { blueMinusRed: 8, greenMinusRed: 8, brightnessMin: 210, brightnessMax: 420, minBlobM2: 4, shadowBrightnessMax: 190 };
const px = (r: number, g: number, b: number): RgbImage => ({ width: 1, height: 1, data: Uint8Array.of(r, g, b) });
expect(classifyModules(px(75, 100, 95), M)[0]).toBe(1);    // 수작업 표본: 모듈
expect(classifyModules(px(116, 114, 88), M)[0]).toBe(0);   // 옥상 마감
expect(classifyModules(px(28, 50, 48), M)[0]).toBe(0);     // 그림자: 푸르지만 어두움
expect(shadowMask(px(28, 50, 48), M)[0]).toBe(1);
expect(shadowMask(px(116, 114, 88), M)[0]).toBe(0);

expect(paramsFromSensitivity(0)).toEqual(DEFAULT_PARAMS);
const p2 = paramsFromSensitivity(2);
expect(p2.blueMinusRed).toBe(DEFAULT_PARAMS.blueMinusRed - 2);
expect(p2.brightnessMin).toBe(DEFAULT_PARAMS.brightnessMin - 16);
expect(p2.brightnessMax).toBe(DEFAULT_PARAMS.brightnessMax + 16);
expect(paramsFromSensitivity(99)).toEqual(paramsFromSensitivity(5));
expect(paramsFromSensitivity(1.6)).toEqual(paramsFromSensitivity(2));

expect(open2x2(grid(['#..', '.##', '.##']), 3, 3)).toEqual(grid(['...', '.##', '.##']));
expect(removeSmallComponents(grid(['#..', '..#', '..#']), 3, 3, 2)).toEqual(grid(['...', '..#', '..#']));
expect(fillHoles(grid(['###', '#.#', '###']), 3, 3)).toEqual(grid(['###', '###', '###']));
expect(sum(dilate(grid(['.....', '.....', '..#..', '.....', '.....']), 5, 5, 3))).toBe(9);
expect(close(grid(['.....', '.#.#.', '.....']), 5, 3, 3)).toEqual(grid(['.....', '.###.', '.....']));
```

- [ ] **Step 2:** `npm test -- pv/` → FAIL.
- [ ] **Step 3:** 두 파일 구현.
- [ ] **Step 4:** `npm test -- pv/` → PASS.
- [ ] **Step 5: 커밋** `"add module classification and morphology"`

## 작업 5: 동별·합계 집계

**Files:** Create `api/src/pv/analyze.ts` · Test `api/src/pv/analyze.spec.ts`

**Interfaces:** Consumes 작업 3의 `rasterizePolygon`, 작업 4 전부. Produces

```ts
export interface AnalyzeItem { id: string; ringPx: Pt[]; denominatorM2: number }
export interface BuildingMetrics {
  id: string; roofAreaM2: number; moduleAreaM2: number; arrayAreaM2: number;
  ratioModule: number | null; ratioArray: number | null; shadowShare: number | null; lowConfidence: boolean;
}
export interface Totals { denominatorM2: number; moduleAreaM2: number; arrayAreaM2: number; ratioModule: number | null; ratioArray: number | null }
export function analyzeBuildings(img: RgbImage, items: AnalyzeItem[], mPerPx: number, p: PvParams):
  { metrics: BuildingMetrics[]; totals: Totals; moduleMask: Uint8Array; arrayMask: Uint8Array };
```

계산 순서(수작업과 같음, 바꾸지 말 것):

1. `raw = classifyModules(img, p)`
2. `module = removeSmallComponents(open2x2(raw), ceil(p.minBlobM2 / mPerPx²))`
3. `array = dilate(fillHoles(close(module, 5)), 3)`
4. 동마다 `roof = rasterizePolygon(ringPx)`. 면적 = `(마스크 ∧ roof)` 픽셀 수 × `mPerPx²`. `shadowShare` = `(그림자 ∧ roof)` ÷ roof 픽셀 수. `lowConfidence` = `shadowShare ≥ 0.5`. 비율 = 면적 ÷ `denominatorM2`.
5. roof 픽셀이 0이거나 `denominatorM2 ≤ 0`이면 그 동의 비율과 `shadowShare`는 `null`, `lowConfidence`는 `true`, 합계에서 제외.
6. 합계 비율 = 면적 합 ÷ 분모 합(분모 합이 0이면 `null`). 돌려주는 두 마스크는 모든 동의 `(마스크 ∧ roof)`를 합친 것.

- [ ] **Step 1: 실패하는 테스트 작성.** `scene()`은 20×20 영상 전체를 옥상 색 `(116,114,88)`으로 채우고 x·y 5\~9 구간(5×5)만 모듈 색 `(75,100,95)`으로 칠한 `RgbImage`. `M`은 작업 4의 값.

```ts
const sq: Pt[] = [[2, 2], [12, 2], [12, 12], [2, 12]];
const r = analyzeBuildings(scene(), [{ id: 'a', ringPx: sq, denominatorM2: 100 }], 1, M);
expect(r.metrics[0]).toMatchObject({ roofAreaM2: 100, moduleAreaM2: 25, arrayAreaM2: 49, ratioModule: 0.25, ratioArray: 0.49, shadowShare: 0, lowConfidence: false });
expect(r.totals).toMatchObject({ denominatorM2: 100, ratioModule: 0.25, ratioArray: 0.49 });
expect(sum(r.moduleMask)).toBe(25);

// 윤곽이 영상 밖: 그 동은 계산 불가, 합계는 나머지 동만
const out = analyzeBuildings(scene(), [
  { id: 'a', ringPx: sq, denominatorM2: 100 },
  { id: 'b', ringPx: translateRing(sq, 100, 0), denominatorM2: 100 },
], 1, M);
expect(out.metrics[1]).toMatchObject({ ratioModule: null, ratioArray: null, shadowShare: null, lowConfidence: true });
expect(out.totals).toMatchObject({ denominatorM2: 100, ratioArray: 0.49 });

// 분모 0: 무한대가 아니라 null
const zero = analyzeBuildings(scene(), [{ id: 'a', ringPx: sq, denominatorM2: 0 }], 1, M);
expect(zero.metrics[0].ratioModule).toBeNull();
expect(zero.totals.ratioModule).toBeNull();

// 전부 그림자인 영상
const dark = analyzeBuildings(solid(20, 20, [28, 50, 48]), [{ id: 'a', ringPx: sq, denominatorM2: 100 }], 1, M);
expect(dark.metrics[0]).toMatchObject({ moduleAreaM2: 0, shadowShare: 1, lowConfidence: true });

// 4 ㎡ 미만 덩어리는 버림: 1픽셀 = 1 ㎡일 때 5×5는 남고, 1픽셀 = 0.01 ㎡(mPerPx 0.1)이면 25픽셀 = 0.25 ㎡이라 사라짐
const tiny = analyzeBuildings(scene(), [{ id: 'a', ringPx: sq, denominatorM2: 1 }], 0.1, M);
expect(tiny.metrics[0].moduleAreaM2).toBe(0);
```

- [ ] **Step 2:** `npm test -- analyze` → FAIL.
- [ ] **Step 3:** `analyzeBuildings` 구현.
- [ ] **Step 4:** `npm test -- analyze` → PASS.
- [ ] **Step 5: 커밋** `"add per-building PV area analysis"`

## 작업 6: 주소 검색 (카카오)

**Files:** Create `api/src/kakao/kakao.client.ts`, `api/src/geocode/geocode.controller.ts` · Test `kakao.client.spec.ts`, `geocode.controller.spec.ts` · Modify `api/src/app.module.ts`, `api/src/main.ts`(전역 경로 `api`, CORS 허용 출처 = `WEB_ORIGIN`)

**Interfaces:** Consumes `Env`(작업 1). Produces

```ts
export interface GeocodeHit { lon: number; lat: number; addressName: string }
export class KakaoClient {
  constructor(restKey: string, fetchFn?: typeof fetch);
  geocode(query: string): Promise<GeocodeHit | null>;   // 결과 없으면 null
}
// GET /api/geocode?query=...  → 200 GeocodeHit
```

요청은 작업 1에서 확인한 주소 검색 규격을 따른다. 응답의 첫 문서에서 경도·위도·주소 이름을 꺼내며, 경도·위도는 문자열로 오므로 숫자로 바꾼다. 좌표는 저장하지 않고 응답으로만 돌려준다.

- [ ] **Step 1: 실패하는 테스트 작성.** `fakeFetch(body)`는 호출 인자를 기록하고 `body`를 JSON으로 돌려주는 테스트용 함수.

```ts
const f = fakeFetch({ documents: [{ x: '127.1', y: '37.5', address_name: '서울 송파구 올림픽로 393' }] });
expect(await new KakaoClient('K', f).geocode('올림픽로 393')).toEqual({ lon: 127.1, lat: 37.5, addressName: '서울 송파구 올림픽로 393' });
expect(f.calls[0].headers.Authorization).toBe('KakaoAK K');
expect(f.calls[0].url).toContain(encodeURIComponent('올림픽로 393'));
expect(await new KakaoClient('K', fakeFetch({ documents: [] })).geocode('없는 주소')).toBeNull();

// 컨트롤러 (supertest, KakaoClient를 가짜로 교체)
await request(app).get('/api/geocode').query({ query: '없는 주소' }).expect(404)
  .expect({ message: '주소를 찾지 못했습니다. 도로명이나 지번 주소로 다시 입력해 주세요.' });
await request(app).get('/api/geocode').expect(400).expect({ message: '주소를 입력해 주세요.' });
```

- [ ] **Step 2:** `npm test -- kakao geocode` → FAIL.
- [ ] **Step 3:** 클라이언트와 컨트롤러 구현. 오류 응답 본문은 `{ message }` 하나만 갖도록 예외 필터를 `main.ts`에 등록(이후 작업도 같은 형식).
- [ ] **Step 4:** `npm test -- kakao geocode` → PASS.
- [ ] **Step 5: 커밋** `"add address geocoding endpoint"`

## 작업 7: 건물 윤곽 (브이월드)

**Files:** Create `api/src/vworld/vworld.client.ts`, `api/src/buildings/buildings.controller.ts` · Test `vworld.client.spec.ts`, `buildings.controller.spec.ts` · Modify `app.module.ts`, `api/src/types.ts`(새로 만듦)

**Interfaces:** Consumes `vworld.constants.ts`와 fixture(작업 1), `Bbox`·`LonLat`(작업 2). Produces

```ts
// types.ts
export interface Building {
  id: string; name: string; pnu: string | null; ring: LonLat[];
  officialAreaM2: number | null; source: 'vworld' | 'manual';
}
// vworld.client.ts
export class TileFetchError extends Error {}
export function toBuilding(feature: unknown, index: number): Building | null;
export function pickDefaultSelection(buildings: Building[], parcelRings: LonLat[][]): string[];
export function bboxAround(p: LonLat, radiusM: number): Bbox;
export class VworldClient {
  constructor(key: string, domain: string, fetchFn?: typeof fetch);
  getBuildings(b: Bbox): Promise<Building[]>;                  // 모든 페이지를 합침
  getParcelAt(p: LonLat): Promise<{ pnu: string; rings: LonLat[][] } | null>;   // 연속지적도, 없으면 null
  getTile(z: number, x: number, y: number): Promise<Buffer>;   // 2회 재시도 후 TileFetchError
}
// GET /api/buildings?lon=&lat=&radiusM=300 → { buildings: Building[]; defaultSelectedIds: string[] }   // 필지는 getParcelAt([lon, lat])
```

규칙:

- `toBuilding`: 도형이 없으면 `null`. 여러 조각이면 면적이 가장 큰 외곽 링 하나만 쓴다(안쪽 구멍은 무시).
- `officialAreaM2`: `FIELD.buildingAreaM2` 값이 0보다 큰 숫자일 때만, 아니면 `null`.
- `name`: 건물명과 동명을 이어 붙이고, 둘 다 비면 `건물 ${index + 1}`.
- 건물 레이어에는 필지 번호가 없다(작업 1 확인). `Building.pnu`는 항상 `null`로 두고, 필지는 연속지적도로 따로 받는다(`parcelAtUrl`, `PARCEL_FIELD`).
- `pickDefaultSelection`: 링 꼭짓점 평균이 `parcelRings` 중 하나의 안(홀짝 규칙)에 있는 건물을 고른다. 그다음 고른 건물끼리 겹침을 보고 두 규칙으로 뺀다. 사용승인일이 빈 건물은 가장 최근으로 본다. 겹침 면적은 `@turf/intersect`로 계산한다.
  1. **중복 기록**: 두 윤곽이 서로의 면적의 80% 이상 겹치면 같은 건물이 두 번 들어온 것으로 보고 하나만 남긴다. `officialAreaM2`가 있는 쪽, 같으면 사용승인일이 늦은 쪽을 남긴다(표본에서 효창플라자·장은빌딩 등 다수).
  2. **재건축 전 옛 건물**: 중복이 아닌데 한쪽 면적의 10% 이상 겹치고 사용승인일이 다르면, 그 쌍의 이른 사용승인일을 기준일로 삼는다. 모든 쌍의 기준일 중 가장 늦은 날짜 이하로 승인된 건물을 전부 뺀다. 철거된 옛 동이 새 동과 함께 남아 있는 데이터 때문이며(작업 1, 진주아파트 사례), 새 동과 겹치지 않는 옛 동(진주아파트 2·5·6·10동)도 함께 빠진다.
  필지가 없거나 남은 건물이 없으면 `[]`. 빠진 건물도 목록에는 남아 사용자가 다시 체크할 수 있다.
- `Building`에 `approvalDate: string | null`(속성 `useapr_day`, 빈 값은 `null`)을 더한다.

* [ ] **Step 1: 실패하는 테스트 작성.** `feat(props, ring)`은 작업 1에서 확인한 응답 모양으로 건물 한 건을 만드는 테스트용 함수, `b(id, pnu, lon, lat)`는 그 좌표 둘레의 작은 사각형 `Building`, `shift(x, k)`는 윤곽을 자기 폭의 k배만큼 동쪽으로 옮긴 사본, `fixtureParcelRings()`는 `vworld-parcel.json`의 필지 링, `insideParcel(x)`는 중심이 그 필지 안인지.

```ts
const real = fixtureFeatures().map(toBuilding).filter(Boolean) as Building[];
expect(real.length).toBeGreaterThan(0);
for (const x of real) {
  expect(x.ring.length).toBeGreaterThanOrEqual(4);
  expect(x.officialAreaM2 === null || x.officialAreaM2 > 0).toBe(true);
}
expect(toBuilding(feat({ [FIELD.buildingAreaM2]: 0 }, ring), 0)!.officialAreaM2).toBeNull();
expect(toBuilding(feat({ [FIELD.buildingAreaM2]: '' }, ring), 0)!.officialAreaM2).toBeNull();
expect(toBuilding(feat({}, ring), 2)!.name).toBe('건물 3');
expect(toBuilding(feat({}, null), 0)).toBeNull();

const bs = [b('1', 'A', 127.000, 37.500), b('2', 'A', 127.001, 37.500), b('3', 'B', 127.010, 37.500)];
const parcel = [[[126.9995, 37.4995], [127.0015, 37.4995], [127.0015, 37.5005], [126.9995, 37.5005]]];   // 1, 2만 들어가는 필지
expect(pickDefaultSelection(bs, parcel)).toEqual(['1', '2']);
// 중복 기록: 같은 윤곽 두 건 → 건축면적이 있는 쪽만
const dupA = { ...b('dupA', null, 127.000, 37.500), officialAreaM2: 300, approvalDate: '20190201' };
const dupB = { ...b('dupB', null, 127.000, 37.500), officialAreaM2: null, approvalDate: null };
expect(pickDefaultSelection([dupA, dupB], parcel)).toEqual(['dupA']);
// 재건축: 옛 동(1980)이 새 동(승인일 없음)과 일부 겹치면, 1980 이하로 승인된 건물은 겹치지 않아도 모두 뺀다
const neu = { ...b('new', null, 127.000, 37.500), approvalDate: null };
const old = { ...shift(b('old', null, 127.000, 37.500), 0.5), approvalDate: '19800131' };   // 윤곽 절반 겹침
const old2 = { ...b('old2', null, 127.0012, 37.5002), approvalDate: '19800131' };            // 안 겹치는 옛 동
expect(pickDefaultSelection([neu, old, old2], parcel)).toEqual(['new']);
expect(pickDefaultSelection([], parcel)).toEqual([]);
expect(pickDefaultSelection(bs, [])).toEqual([]);
// 실제 표본: 검증 주소 필지 안의 새 단지 101~123동은 모두 선택되고 옛 진주아파트 동은 선택되지 않는다
const sel = new Set(pickDefaultSelection(real, fixtureParcelRings()));
expect(real.filter((x) => /^1(0[1-9]|1\d|2[0-3])동$/.test(x.name) && insideParcel(x)).every((x) => sel.has(x.id))).toBe(true);   // 새 동(표본에 21개)은 모두 선택
expect(real.some((x) => x.name.startsWith('진주아파트') && sel.has(x.id))).toBe(false);

// 컨트롤러: 건물이 한 건도 없는 위치는 오류가 아니다
await request(app).get('/api/buildings').query({ lon: 127, lat: 37.5 }).expect(200)
  .expect({ buildings: [], defaultSelectedIds: [] });
```

- [ ] **Step 2:** `npm test -- vworld buildings` → FAIL.
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npm test -- vworld buildings` → PASS.
- [ ] **Step 5: 커밋** `"add building footprint lookup"`

## 작업 8: 영상 이어 붙이기

**Files:** Create `api/src/imagery/stitch.service.ts` · Test `stitch.service.spec.ts` · `npm i sharp`

**Interfaces:** Consumes `tileRange`·`metersPerPixel`·`GeoImage`(작업 2), `RgbImage`(작업 4), `Building`·`TileFetchError`(작업 7). Produces

```ts
export const MAX_SIDE_PX = 4096;
export const ANALYSIS_ZOOM = 19;
export class ImageTooLargeError extends Error {}
export interface TileSource { getTile(z: number, x: number, y: number): Promise<Buffer> }
export function bboxOfBuildings(bs: Building[], marginM: number): Bbox;
export class StitchService {
  constructor(tiles: TileSource);
  stitch(b: Bbox, zoom: number): Promise<{ image: RgbImage; geo: GeoImage; jpeg: Buffer }>;
}
```

규칙: 타일 범위의 가로나 세로가 `MAX_SIDE_PX`를 넘으면 타일을 한 장도 받기 전에 `ImageTooLargeError`. 타일은 한 번에 6장씩 받는다. 한 장이라도 실패하면 `TileFetchError`를 그대로 던지고 부분 영상을 만들지 않는다. `geo.originX = xMin × 256`, `geo.originY = yMin × 256`, `geo.mPerPx = metersPerPixel(범위 중심 위도, zoom)`. `jpeg`은 품질 90.

- [ ] **Step 1: 실패하는 테스트 작성.** `colorTiles()`는 타일 좌표 x가 짝수면 빨강 `(200,0,0)`, 홀수면 파랑 `(0,0,200)` 단색 256×256 PNG를 돌려주고 호출 횟수를 세는 가짜 `TileSource`. `rgbAt(image, x, y)`는 그 픽셀의 `[r, g, b]`.

```ts
const src = colorTiles();
const box = { minLon: -1, minLat: -1, maxLon: 1, maxLat: 1 };          // 확대 단계 1에서 타일 2×2
const { image, geo, jpeg } = await new StitchService(src).stitch(box, 1);
expect([image.width, image.height]).toEqual([512, 512]);
expect(geo).toMatchObject({ zoom: 1, originX: 0, originY: 0, width: 512, height: 512 });
expect(rgbAt(image, 10, 10)).toEqual([200, 0, 0]);
expect(rgbAt(image, 300, 10)).toEqual([0, 0, 200]);
expect(jpeg.length).toBeGreaterThan(0);
expect(src.calls).toBe(4);

const big = colorTiles();
await expect(new StitchService(big).stitch({ minLon: 126, minLat: 37, maxLon: 128, maxLat: 38 }, 19)).rejects.toBeInstanceOf(ImageTooLargeError);
expect(big.calls).toBe(0);

const broken: TileSource = { getTile: async () => { throw new TileFetchError('x'); } };
await expect(new StitchService(broken).stitch(box, 1)).rejects.toBeInstanceOf(TileFetchError);
```

- [ ] **Step 2:** `npm test -- stitch` → FAIL.
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npm test -- stitch` → PASS.
- [ ] **Step 5:** 실제 확인: `probe-vworld.ts`에 한 줄을 더해 작업 1의 주소 주변을 이어 붙인 영상을 `/tmp/stitched.jpg`로 저장하고 열어 본다. 타일 경계에 어긋남이 없고 건물 윤곽 좌표를 `lonLatToImagePx`로 찍었을 때 건물 위에 오는지 확인. 고층 동의 옥상이 윤곽에서 얼마나 밀려 보이는지 `docs/api-notes.md`에 적는다.
- [ ] **Step 6: 커밋** `"add imagery stitching"`

## 작업 9: 저장과 분석 API

**Files:**

- Create: `db/migrations/0001_analyses.sql`
- Create: `api/src/analyses/analyses.repository.ts`, `analyses.service.ts`, `analyses.controller.ts`
- Test: `api/src/analyses/analyses.controller.spec.ts`
- Modify: `api/src/types.ts`, `api/src/app.module.ts` · `npm i @neondatabase/serverless @vercel/blob`

**Interfaces:** Consumes 작업 2\~8 전부. Produces

```ts
// types.ts에 추가
export interface AdjustState { sensitivity: number; globalOffset: Pt; offsets: Record<string, Pt>; excludedIds: string[] }
export interface BuildingResult extends BuildingMetrics {
  name: string; denominatorM2: number; denominatorSource: 'official' | 'footprint'; included: boolean;
}
export interface AnalysisView {
  id: string; createdAt: string; address: string;
  geo: GeoImage; imageUrl: string; maskPng: string;            // maskPng는 data:image/png;base64,...
  params: PvParams; state: AdjustState;
  buildings: Array<Building & { ringPx: Pt[] }>;               // ringPx는 이동을 반영한 영상 좌표
  results: BuildingResult[]; totals: Totals;
  notice: string; disclaimer: string;                          // Global Constraints의 두 문구
}
export interface AnalysisSummary { id: string; createdAt: string; address: string; ratioArray: number | null }

// analyses.repository.ts
export interface AnalysisRow { id: string; createdAt: string; address: string; buildings: Building[]; geo: GeoImage; state: AdjustState; result: Pick<AnalysisView, 'params' | 'results' | 'totals'>; imagePath: string }
export interface AnalysesRepository {
  create(row: Omit<AnalysisRow, 'id' | 'createdAt' | 'imagePath'>, jpeg: Buffer): Promise<AnalysisRow>;
  get(id: string): Promise<AnalysisRow | null>;
  list(): Promise<AnalysisSummary[]>;                          // 최신순
  update(id: string, state: AdjustState, result: AnalysisRow['result']): Promise<void>;
  getImage(imagePath: string): Promise<Buffer>;
}
export class NeonBlobAnalysesRepository implements AnalysesRepository { /* 표 analyses는 Neon, 영상은 Vercel Blob 비공개 저장(경로 imagery/<id>.jpg) */ }
export class InMemoryAnalysesRepository implements AnalysesRepository { /* 테스트용 */ }
```

엔드포인트:

| 요청 | 본문 | 응답 |
| --- | --- | --- |
| `POST /api/analyses` | `{ address: string; buildings: Building[] }` | 201 `AnalysisView` |
| `POST /api/analyses/:id/run` | `AdjustState` | 200 `AnalysisView` |
| `GET /api/analyses/:id` |  | 200 `AnalysisView`, 없으면 404 |
| `GET /api/analyses` |  | 200 `AnalysisSummary[]` |
| `GET /api/analyses/:id/image` |  | 200 `image/jpeg` (서버가 Blob에서 읽어 전달), 없으면 404 |

서비스 규칙:

- 생성: `bboxOfBuildings(buildings, 20)` → `stitch(bbox, ANALYSIS_ZOOM)` → 영상 저장 → 기본 상태(`sensitivity 0`, 이동 없음, 제외 없음)로 계산 → 저장.
- 다시 계산(`run`): 저장된 영상을 `getImage`로 읽어 쓴다. 타일을 다시 받지 않는다.
- `imageUrl` = `/api/analyses/<id>/image`(api 기준 경로, 화면이 `VITE_API_BASE_URL`을 앞에 붙임). 영상은 비공개 Blob이므로 공개 주소를 만들지 않고 이 엔드포인트로만 내보낸다. CORS로 `WEB_ORIGIN`을 허용해 화면이 `crossOrigin="anonymous"`로 불러 캔버스에 합칠 수 있게 한다.
- `ringPx` = 각 꼭짓점의 `lonLatToImagePx` + `state.globalOffset` + `state.offsets[id]`(없으면 0).
- 분모 = `officialAreaM2`가 있으면 그 값(`'official'`), 없으면 `ringAreaM2(ring)`(`'footprint'`).
- `excludedIds`에 있는 동은 `included: false`로 결과 목록에는 남기되 `analyzeBuildings`에 넘기지 않는다(비율 `null`).
- `maskPng`: 영상과 같은 크기의 투명 PNG. 어레이 외곽 영역은 빨강 불투명도 90/255, 모듈 픽셀은 빨강 200/255.
- 저장하는 `address`는 사용자가 입력한 문자열 그대로. 카카오 응답은 저장하지 않는다.

오류 응답(본문 `{ message }`):

| 상황 | 상태 | message |
| --- | --- | --- |
| `buildings`가 빈 배열 | 400 | `분석할 건물을 한 개 이상 선택해 주세요.` |
| `ImageTooLargeError` | 422 | `단지가 너무 넓어 한 번에 분석할 수 없습니다. 건물 선택을 줄여 다시 시도해 주세요.` |
| `TileFetchError` | 502 | `브이월드 영상을 받지 못했습니다. 잠시 후 다시 시도해 주세요.` |
| 없는 id | 404 | `분석 기록을 찾지 못했습니다.` |

```sql
create table analyses (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  address text not null,
  buildings jsonb not null,
  geo jsonb not null,
  state jsonb not null,
  result jsonb not null,
  image_path text not null
);
```

- [ ] **Step 1: 실패하는 테스트 작성.** Nest 테스트 모듈에서 저장소를 `InMemoryAnalysesRepository`로, `StitchService`를 가짜로 바꾼다. 가짜 stitch는 작업 5의 `scene()` 영상과 `geo = { zoom: 19, originX: X0, originY: Y0, width: 20, height: 20, mPerPx: 1 }`을 돌려주고 호출 횟수를 센다. `bld(id, area)`는 영상 좌표 (2,2)\~(12,12) 사각형을 `globalPxToLonLat`으로 경위도로 바꾼 링을 가진 `Building`(`officialAreaM2: area`).

```ts
const res = await request(app).post('/api/analyses').send({ address: '테스트 주소', buildings: [bld('a', 100)] }).expect(201);
expect(res.body.totals.ratioModule).toBeCloseTo(0.25, 5);
expect(res.body.totals.ratioArray).toBeCloseTo(0.49, 5);
expect(res.body.results[0]).toMatchObject({ denominatorSource: 'official', denominatorM2: 100, included: true });
expect(res.body.maskPng.startsWith('data:image/png;base64,')).toBe(true);
expect(res.body.notice).toContain('브이월드');
const id = res.body.id;

// 다시 계산은 저장된 영상을 쓴다
const base = { sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] };
await request(app).post(`/api/analyses/${id}/run`).send(base).expect(200);
expect(stitch.calls).toBe(1);

// 동 제외
const ex = await request(app).post(`/api/analyses/${id}/run`).send({ ...base, excludedIds: ['a'] }).expect(200);
expect(ex.body.results[0]).toMatchObject({ included: false, ratioArray: null });
expect(ex.body.totals.ratioArray).toBeNull();

// 윤곽을 영상 밖으로 끌어냄
const off = await request(app).post(`/api/analyses/${id}/run`).send({ ...base, offsets: { a: [100, 0] } }).expect(200);
expect(off.body.results[0]).toMatchObject({ ratioModule: null, lowConfidence: true });

// 상태가 저장되어 다시 열면 그대로
const again = await request(app).get(`/api/analyses/${id}`).expect(200);
expect(again.body.state.offsets).toEqual({ a: [100, 0] });

// 건축면적 속성이 없는 건물
const fp = await request(app).post('/api/analyses').send({ address: 'x', buildings: [{ ...bld('b', 100), officialAreaM2: null }] }).expect(201);
expect(fp.body.results[0].denominatorSource).toBe('footprint');
expect(fp.body.results[0].denominatorM2).toBeGreaterThan(0);

// 오류 안내
await request(app).post('/api/analyses').send({ address: 'x', buildings: [] }).expect(400)
  .expect({ message: '분석할 건물을 한 개 이상 선택해 주세요.' });
stitch.failWith(new ImageTooLargeError());
await request(app).post('/api/analyses').send({ address: 'x', buildings: [bld('a', 100)] }).expect(422)
  .expect({ message: '단지가 너무 넓어 한 번에 분석할 수 없습니다. 건물 선택을 줄여 다시 시도해 주세요.' });
stitch.failWith(new TileFetchError('x'));
await request(app).post('/api/analyses').send({ address: 'x', buildings: [bld('a', 100)] }).expect(502)
  .expect({ message: '브이월드 영상을 받지 못했습니다. 잠시 후 다시 시도해 주세요.' });
await request(app).get('/api/analyses/00000000-0000-0000-0000-000000000000').expect(404)
  .expect({ message: '분석 기록을 찾지 못했습니다.' });

expect((await request(app).get('/api/analyses')).body[0]).toHaveProperty('ratioArray');
```

- [ ] **Step 2:** `npm test -- analyses` → FAIL.
- [ ] **Step 3:** SQL 파일, 저장소 두 구현, 서비스, 컨트롤러 작성. `app.module.ts`는 실행 시 `NeonBlobAnalysesRepository`를 쓴다.
- [ ] **Step 4:** `npm test -- analyses` → PASS. 이어서 `npm test` 전체 PASS.
- [ ] **Step 5:** 사용자에게 요청: Neon 콘솔의 SQL Editor에서 `db/migrations/0001_analyses.sql` 실행, `api/.env`에 실제 `DATABASE_URL`과 `BLOB_READ_WRITE_TOKEN`(비공개 Blob 저장소) 입력.
- [ ] **Step 6:** 실제 확인: `npm run start:dev` 후 작업 1의 주소로 `geocode → buildings → analyses`를 차례로 호출해 `totals`가 나오고 Neon에 행이, Vercel Blob에 영상이 생기며 `GET /api/analyses/:id/image`로 영상이 열리는지 본다.
- [ ] **Step 7: 커밋** `"add analyses API with Neon and Vercel Blob persistence"`

## 작업 10: 엑셀 내보내기

**Files:** Create `api/src/export/xlsx.ts` · Test `api/src/export/xlsx.spec.ts` · Modify `analyses.controller.ts` · `npm i exceljs`

**Interfaces:** Consumes `AnalysisView`(작업 9). Produces

```ts
export const BUILDING_COLUMNS = ['동', '포함', '건축면적(㎡)', '분모 기준', '옥상 영상면적(㎡)', '모듈 픽셀 면적(㎡)', '모듈 픽셀 비율', '어레이 외곽 면적(㎡)', '어레이 외곽 비율', '그림자 비율', '신뢰도'] as const;
export function buildWorkbook(v: AnalysisView): Promise<Buffer>;
// GET /api/analyses/:id/export.xlsx → 첨부 파일 pv-ratio-<id 앞 8자>.xlsx
```

규칙: 시트 `요약`에는 주소, 분석일, 분모 합, 두 기준의 면적과 비율, 판정 기준값, `notice`, `disclaimer`를 한 줄씩. 시트 `동별`의 1행은 `BUILDING_COLUMNS`, 이후 동마다 한 행. 비율은 숫자로 넣고 표시 형식 `0.0%`, `null`은 빈 칸. `포함`은 `예`/`아니오`, `분모 기준`은 `건축물대장`/`윤곽 도형`, `신뢰도`는 `낮음`/`보통`.

- [ ] **Step 1: 실패하는 테스트 작성.** `view()`는 작업 9 첫 테스트와 같은 값을 가진 `AnalysisView`.

```ts
const wb = new ExcelJS.Workbook();
await wb.xlsx.load(await buildWorkbook(view()));
const ws = wb.getWorksheet('동별')!;
expect((ws.getRow(1).values as unknown[]).slice(1)).toEqual([...BUILDING_COLUMNS]);
expect(ws.getCell('G2').value).toBeCloseTo(0.25, 5);
expect(ws.getCell('G2').numFmt).toBe('0.0%');
expect(ws.getCell('D2').value).toBe('건축물대장');
expect(wb.getWorksheet('요약')).toBeDefined();
```

- [ ] **Step 2:** `npm test -- xlsx` → FAIL.
- [ ] **Step 3:** `buildWorkbook`과 엔드포인트 구현.
- [ ] **Step 4:** `npm test -- xlsx` → PASS.
- [ ] **Step 5: 커밋** `"add xlsx export"`

## 작업 11: 화면 — 주소 검색과 건물 선택

**Files:**

- Create: `web/src/types.ts`, `web/src/api.ts`, `web/src/kakao.ts`, `web/src/route.ts`, `web/src/selection.ts`
- Create: `web/src/components/AddressSearch.tsx`, `KakaoMap.tsx`, `BuildingList.tsx`
- Test: `web/src/selection.test.ts`, `web/src/route.test.ts` · Modify: `web/src/App.tsx` · `npm i -D vitest`

**Interfaces:** Consumes 작업 6·7·9·10의 엔드포인트. Produces

```ts
// types.ts — api/src/types.ts와 같은 내용을 유지 (Building, AdjustState, BuildingResult, AnalysisView, AnalysisSummary, GeoImage, PvParams, Totals, Pt, LonLat)

// api.ts — 기준 주소는 import.meta.env.VITE_API_BASE_URL
export class ApiError extends Error { status: number }        // message는 서버의 { message } 그대로
export function geocode(query: string): Promise<{ lon: number; lat: number; addressName: string }>;
export function getBuildings(lon: number, lat: number): Promise<{ buildings: Building[]; defaultSelectedIds: string[] }>;
export function createAnalysis(address: string, buildings: Building[]): Promise<AnalysisView>;
export function runAnalysis(id: string, state: AdjustState): Promise<AnalysisView>;
export function getAnalysis(id: string): Promise<AnalysisView>;
export function listAnalyses(): Promise<AnalysisSummary[]>;
export function xlsxUrl(id: string): string;

// route.ts — 해시 주소로 화면 전환
export type Route = { name: 'new' } | { name: 'analysis'; id: string } | { name: 'report'; id: string } | { name: 'history' };
export function parseRoute(hash: string): Route;

// selection.ts
export function toggle(selected: string[], id: string): string[];
export function addManual(buildings: Building[], ring: LonLat[]): Building[];

// kakao.ts
export function loadKakao(): Promise<typeof kakao>;   // SDK를 한 번만 불러옴 (drawing 라이브러리 포함)
```

화면 동작:

- 주소를 입력하고 검색하면 지도가 그 위치로 이동한다(스카이뷰 지도). 실패하면 `ApiError.message`를 검색창 아래에 보여 준다.
- 건물 윤곽을 다각형으로 그린다. 선택된 건물은 진한 테두리와 옅은 채움, 선택 안 된 건물은 옅은 테두리만. 처음 선택은 `defaultSelectedIds`.
- 다각형을 누르거나 오른쪽 목록의 체크박스를 누르면 선택이 바뀌고, 둘은 항상 같은 상태다.
- 건물이 0건이면 `이 위치의 건물 윤곽 데이터가 없습니다. 지도에서 직접 그려 주세요.`를 보여 준다. \[직접 그리기\] 버튼은 항상 있으며, 그린 다각형은 `addManual`로 목록에 들어가 선택된다.
- &#91;분석 실행\]은 선택이 0개면 비활성. 누르면 `브이월드 영상을 받아 분석하는 중입니다`를 표시하고, 끝나면 `#/a/<id>`로 이동. 실패하면 `ApiError.message`를 보여 주고 선택은 유지한다.
- 화면 위쪽에 \[새 분석\] \[이력\] 메뉴.

* [ ] **Step 1: 실패하는 테스트 작성**

```ts
expect(toggle(['a'], 'b')).toEqual(['a', 'b']);
expect(toggle(['a', 'b'], 'a')).toEqual(['b']);
const ring: LonLat[] = [[127, 37.5], [127.001, 37.5], [127.001, 37.501]];
const one = addManual([], ring);
expect(one[0]).toMatchObject({ id: 'manual-1', name: '직접 그린 건물 1', pnu: null, officialAreaM2: null, source: 'manual', ring });
expect(addManual(one, ring)[1].id).toBe('manual-2');

expect(parseRoute('')).toEqual({ name: 'new' });
expect(parseRoute('#/a/abc')).toEqual({ name: 'analysis', id: 'abc' });
expect(parseRoute('#/a/abc/report')).toEqual({ name: 'report', id: 'abc' });
expect(parseRoute('#/history')).toEqual({ name: 'history' });
expect(parseRoute('#/없는주소')).toEqual({ name: 'new' });
```

- [ ] **Step 2:** `cd web && npx vitest run` → FAIL.
- [ ] **Step 3:** 위 파일들 구현.
- [ ] **Step 4:** `npx vitest run` → PASS, `npm run build` → 오류 없음.
- [ ] **Step 5:** 실제 확인(`api`와 `web`을 각각 실행): ① '서울 송파구 올림픽로 393' 검색 시 지도가 이동하고 윤곽이 그려짐 ② 다각형 클릭과 체크박스가 서로 따라 움직임 ③ 'asdf' 검색 시 안내 문구가 나옴 ④ 직접 그린 다각형이 목록에 추가됨 ⑤ 건물이 없는 위치(예: 한강 위 좌표의 주소)에서 오류 대신 직접 그리기 안내가 나옴.
- [ ] **Step 6: 커밋** `"add address search and building selection UI"`

## 작업 12: 화면 — 분석 영상과 결과

**Files:** Create `web/src/adjust.ts`, `web/src/format.ts`, `web/src/components/ImageryCanvas.tsx`, `ResultsPanel.tsx` · Test `adjust.test.ts`, `format.test.ts` · Modify `App.tsx`

**Interfaces:** Consumes `AnalysisView`, `runAnalysis`, `xlsxUrl`(작업 11). Produces

```ts
// adjust.ts — 모두 새 객체를 돌려준다
export function initialState(): AdjustState;
export function setSensitivity(s: AdjustState, n: number): AdjustState;      // 반올림 후 −5~5
export function dragBuilding(s: AdjustState, id: string, dx: number, dy: number): AdjustState;
export function dragAll(s: AdjustState, dx: number, dy: number): AdjustState;
export function toggleExcluded(s: AdjustState, id: string): AdjustState;
// format.ts
export function pct(r: number | null): string;
export function m2(a: number): string;
```

화면 동작:

- 왼쪽 `ImageryCanvas`: `imageUrl` 영상 위에 `maskPng`와 각 동의 `ringPx` 윤곽(노랑, 제외된 동은 회색 점선)을 그리고 동 이름을 표시. 휠로 확대·축소, 빈 곳을 끌면 화면 이동. \[판정 결과 보기\] 토글로 마스크를 끄고 켤 수 있다.
- &#91;윤곽 위치 맞추기\]를 켠 상태에서 윤곽을 끌면 그 동만(`dragBuilding`), Shift를 누르고 끌면 전체가(`dragAll`) 움직인다. 끌는 동안에는 화면에서만 움직이고, 놓을 때 `runAnalysis`를 한 번 호출한다.
- 오른쪽 `ResultsPanel`: 맨 위에 합계 두 줄. `어레이 외곽 기준`을 크게, `모듈 픽셀 기준(하한)`을 그 아래에. 그 아래 동별 표(열 순서는 작업 10의 `BUILDING_COLUMNS`), `어레이 외곽 비율` 칸에는 값에 비례하는 가로 막대를 함께 그린다. `lowConfidence`인 동에는 `신뢰 낮음` 표시, 비율이 `null`이면 `계산 불가`. `포함` 체크박스는 `toggleExcluded` 후 `runAnalysis`.
- 판정 민감도 슬라이더: −5\~+5, 왼쪽 끝 `엄격`, 오른쪽 끝 `느슨`. 값이 바뀌고 400 ms 동안 추가 변경이 없으면 `runAnalysis`.
- 다시 계산하는 동안 이전 결과를 그대로 두고 `다시 계산 중`을 표시한다. 요청마다 번호를 매겨, 더 늦게 보낸 요청의 응답이 이미 반영됐으면 앞선 요청의 응답은 버린다. 실패하면 `ApiError.message`를 보여 주고 이전 결과를 유지한다.
- `notice` 문구는 영상 아래에 항상 표시. 버튼 \[PDF 보고서\](`#/a/<id>/report`로 이동), \[엑셀\](`xlsxUrl(id)` 내려받기).
- **참값 그리기 모드**: 주소에 `?truth=1`이 있을 때만 \[참값 그리기\] 버튼이 보인다. 켠 상태에서 영상을 클릭해 다각형을 여러 개 그릴 수 있고(더블클릭으로 닫기), 패널에 `참값 면적 합(㎡)`과 `참값 면적 ÷ 분모 합`을 표시한다. 면적 = 다각형 픽셀 면적 × `geo.mPerPx²`. 저장하지 않는다.

* [ ] **Step 1: 실패하는 테스트 작성**

```ts
const s0 = initialState();
expect(s0).toEqual({ sensitivity: 0, globalOffset: [0, 0], offsets: {}, excludedIds: [] });
expect(setSensitivity(s0, 7).sensitivity).toBe(5);
expect(setSensitivity(s0, -2.4).sensitivity).toBe(-2);
const s1 = dragBuilding(dragBuilding(s0, 'a', 3, -2), 'a', 1, 1);
expect(s1.offsets).toEqual({ a: [4, -1] });
expect(dragAll(s1, 10, 0).globalOffset).toEqual([10, 0]);
expect(dragAll(s1, 10, 0).offsets).toEqual({ a: [4, -1] });
expect(toggleExcluded(s0, 'a').excludedIds).toEqual(['a']);
expect(toggleExcluded(toggleExcluded(s0, 'a'), 'a').excludedIds).toEqual([]);
expect(s0).toEqual(initialState());            // 원본을 바꾸지 않는다

expect(pct(0.149)).toBe('14.9%');
expect(pct(0)).toBe('0.0%');
expect(pct(null)).toBe('계산 불가');
expect(m2(1234.5)).toBe('1,235 ㎡');
```

- [ ] **Step 2:** `npx vitest run` → FAIL.
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npx vitest run` → PASS, `npm run build` → 오류 없음.
- [ ] **Step 5:** 실제 확인: ① 분석 후 빨간 표시가 옥상 패널 위에 옴 ② 슬라이더를 옮기면 수치와 빨간 표시가 바뀜 ③ 윤곽을 끌어 놓으면 그 동의 수치가 바뀜 ④ 윤곽을 영상 밖으로 끌면 `계산 불가`가 되고 합계에서 빠짐 ⑤ 슬라이더를 빠르게 여러 번 옮겨도 마지막 값의 결과가 남음 ⑥ `?truth=1`에서 다각형 면적이 표시됨.
- [ ] **Step 6: 커밋** `"add analysis canvas, results panel and adjustments"`

## 작업 13: 화면 — 보고서와 이력

**Files:** Create `web/src/components/ReportView.tsx`, `HistoryList.tsx`, `web/src/print.css` · Modify `App.tsx`

**Interfaces:** Consumes `getAnalysis`, `listAnalyses`, `pct`, `m2`, `parseRoute`.

보고서(`#/a/<id>/report`)는 아래 순서로 구성한다. 잠실래미안아이파크 수작업 보고서와 같은 구성이다.

1. **요약**: 주소, 분석일, 두 기준의 비율과 면적, 분모 합, 포함한 동 수.
2. **분석 영상**: 영상 + 윤곽 + 판정 결과를 합친 그림 한 장.
3. **판정 방법**: 현재 `params` 값의 표와 세 줄 설명(`색 조건으로 후보 픽셀을 고릅니다`, `점 잡음과 작은 덩어리를 지웁니다`, `옥상 윤곽 안에 있는 픽셀만 셉니다`).
4. **동별 결과**: 작업 12와 같은 표.
5. **한계**: 고정 문구 다섯 줄과 `disclaimer`.
   - `영상 촬영 시점이 현재와 다를 수 있습니다.`
   - `면적은 위에서 본 수평 투영면적입니다.`
   - `그림자 속 모듈과 검은색 모듈은 검출되지 않을 수 있습니다.`
   - `고층 건물은 영상에서 옥상이 윤곽과 어긋나 보일 수 있어 위치를 맞춘 뒤 계산했습니다.`
   - `모듈 픽셀 기준은 하한, 어레이 외곽 기준은 프레임과 모듈 사이 틈을 포함한 값입니다.`
6. **출처**: `영상·건물 정보: 브이월드(국토교통부)`.

&#91;PDF로 저장\] 버튼은 `window.print()`. `print.css`: A4 세로, 메뉴와 버튼 숨김, 표의 행이 쪽 사이에서 잘리지 않게, 분석 영상은 쪽 너비에 맞춤.

이력(`#/history`): `listAnalyses()` 결과를 주소, 분석일, 어레이 외곽 비율(`pct`)로 나열. 행을 누르면 `#/a/<id>`. 기록이 없으면 `아직 분석 기록이 없습니다.`

- [ ] **Step 1:** 두 컴포넌트와 `print.css` 구현, `App.tsx`에서 `parseRoute` 결과에 따라 화면 전환.
- [ ] **Step 2:** `npx vitest run` → PASS, `npm run build` → 오류 없음.
- [ ] **Step 3:** 실제 확인: ① 보고서 화면의 여섯 부분이 순서대로 나옴 ② 인쇄 미리보기에서 버튼이 없고 표가 잘리지 않음 ③ 이력에서 이전 분석을 열면 슬라이더·윤곽 위치·제외 상태가 저장한 그대로임 ④ 엑셀 파일이 열리고 화면의 표와 값이 같음.
- [ ] **Step 4: 커밋** `"add report view and history"`

## 작업 14: 배포와 정확도 검증

**Files:** Create `docs/validation.md` · Modify(필요할 때만) `api/src/pv/classify.ts`의 `DEFAULT_PARAMS`, `docs/api-notes.md`

**Interfaces:** Consumes 전체. Produces: 배포된 주소 두 개, 검증 기록.

- [ ] **Step 1 (사용자):** Vercel에서 같은 GitHub 저장소로 프로젝트 2개를 만든다. 하나는 Root Directory를 `api`, 다른 하나는 `web`으로 지정.
- [ ] **Step 2 (사용자):** 환경변수 입력. `api` 프로젝트에 `VWORLD_KEY`, `VWORLD_DOMAIN`, `KAKAO_REST_KEY`, `DATABASE_URL`(Neon 연결, Vercel의 Neon 연동으로 자동 입력 가능), `BLOB_READ_WRITE_TOKEN`(api 프로젝트에 Blob 저장소를 연결하면 자동 입력), `WEB_ORIGIN`(web 프로젝트의 주소). `web` 프로젝트에 `VITE_API_BASE_URL`(api 프로젝트의 주소), `VITE_KAKAO_JS_KEY`. 입력 후 두 프로젝트를 다시 배포.
- [ ] **Step 3 (사용자):** 카카오 디벨로퍼스의 JavaScript SDK 도메인에 web 주소를 추가. 브이월드 키에 등록한 서비스 주소가 `VWORLD_DOMAIN`과 같은지 확인.
- [ ] **Step 4:** api 프로젝트의 함수 최대 실행 시간을 요금제가 허용하는 범위에서 60초 이상으로 설정. 배포 주소에서 '서울 송파구 올림픽로 393' 분석이 검색부터 엑셀 내려받기까지 되는지 확인하고, 분석 생성에 걸린 시간을 `docs/validation.md`에 적는다.
- [ ] **Step 5 (사용자와 함께):** 검증 단지 3곳을 차례로 분석한다. 단지마다 윤곽 위치를 맞춘 뒤 `?truth=1`을 붙여 패널 어레이를 사람이 직접 따라 그리고, 아래 표를 `docs/validation.md`에 채운다.

| 단지 | 참값 면적 ÷ 분모 합 | 어레이 외곽 비율 | 차이(%p) | 모듈 픽셀 비율 |
| --- | --- | --- | --- | --- |

- [ ] **Step 6:** 세 곳 모두 차이가 5%p 이내면 Step 8로. 한 곳이라도 넘으면 `DEFAULT_PARAMS`의 색 기준값을 조정한다. 조정은 민감도 슬라이더로 세 단지의 차이 합이 가장 작은 값을 찾아 그 값에 해당하는 기준을 새 기본값으로 삼는 방식으로 한다. 바꾼 값과 근거를 `docs/validation.md`에 적는다.
- [ ] **Step 7:** `cd api && npm test` → PASS 확인(작업 4·5의 판정 테스트는 고정값 `M`을 쓰므로 기본값을 바꿔도 통과해야 한다). 다시 배포하고 Step 5의 표를 새 값으로 다시 채운다.
- [ ] **Step 8: 중단 조건.** 조정 후에도 5%p를 넘는 단지가 있으면 완료로 처리하지 말고, 표와 함께 어떤 경우에 벗어나는지(그림자, 검은색 모듈, 푸른 지붕재 등)를 사용자에게 보고한다. 설계서의 C안(AI 검출)을 검토할지는 사용자가 정한다.
- [ ] **Step 9: 커밋** `"record validation results"` 후 `git push`.
- [ ] **Step 10 (사용자):** 실제 업무에 쓰기 전에 브이월드 운영 단계 키를 신청하고, 승인되면 `VWORLD_KEY`를 교체한다.

## 확인이 필요한 사항

- 로그인이 없으므로 배포 주소를 아는 사람은 누구나 도구를 쓰고 이력을 볼 수 있으며, 그만큼 브이월드·카카오 무료 사용량이 소모됩니다. 공용 비밀번호 하나를 입력해야 쓸 수 있게 하는 간단한 잠금을 넣을지 정해 주세요. 이 계획에는 들어 있지 않습니다.
- 설계서의 질문 3개(일괄 처리, 외부 공개 여부, 분모 기준)는 답이 없어 설계서의 기본값(한 단지씩, 사내용, 건축물대장 건축면적 우선)으로 계획했습니다.
