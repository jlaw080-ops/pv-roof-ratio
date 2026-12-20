# 외부 API 규격 (작업 1 확인 결과)

2026-12-20, `api/scripts/probe-vworld.ts "서울 송파구 올림픽로 393"`을 사용자 PC에서 실행해 확인했다. 응답 표본은 `api/test/fixtures/`에 있다.

## 카카오 주소 검색

- `GET https://dapi.kakao.com/v2/local/search/address.json?query=<주소>`, 헤더 `Authorization: KakaoAK <REST 키>`
- 첫 문서의 `x`가 경도, `y`가 위도(문자열). 예: lon 127.109265730032, lat 37.5167779465002
- 카카오 응답은 저장하지 않는다(표본 파일도 만들지 않음).

## 브이월드 건물 (LT_C_BLDGINFO)

- `GET https://api.vworld.kr/req/data?service=data&request=GetFeature&data=LT_C_BLDGINFO&key=..&domain=..&geomFilter=BOX(minLon,minLat,maxLon,maxLat)&crs=EPSG:4326&format=json&size=1000&page=1`
- `domain`은 키에 등록한 서비스 URL(개발: `http://localhost:5173`)로 통과했다.
- 응답 구조: `response.status`("OK"), `response.record.total`, `response.page.{total,current,size}`, `response.result.featureCollection.features[]`.
- 600 m × 600 m 범위에서 368건, 한 페이지(size 1000)에 모두 들어옴. 페이지가 더 있으면 `page.total`로 안다.
- 도형: 모두 `MultiPolygon`, 조각 1개. 좌표 순서 `[경도, 위도]`.
- 건물 id: feature의 `id`(예: `LT_C_BLDGINFO.10296406`).
- 속성(값은 모두 문자열): `bld_nm` 건물명, `dong_nm` 동명, `usability` 용도 코드, `grnd_flr`/`ugrnd_flr` 지상/지하 층수, `archarea` 건축면적(㎡), `height`, `vl_rat` 용적률, `bc_rat` 건폐율, `totalarea` 연면적, `platarea` 대지면적, `useapr_day` 사용승인일(YYYYMMDD), `strct_cd` 구조 코드.
- **필지 번호(pnu) 없음.** 계획의 "같은 필지 건물 자동 선택"은 연속지적도 레이어로 대신 확인한다(아래 '남은 확인').
- `archarea`가 `"0"`인 건물이 368건 중 184건 → 분모는 윤곽 도형 면적으로 계산되는 경우가 많다(계획 Review Focus 2가 이미 다룸).

### 데이터 시점 문제 (검증 단지)

입력 좌표 주변에 **철거된 옛 단지와 새 단지가 함께** 들어 있다.

- 옛 단지: `진주아파트` 1~16동, `미성아파트` 1~9동, `크로바아파트` 1~2동. 사용승인 1980~1983년, 10층, `archarea` "0".
- 새 단지: 이름 없이 `dong_nm`만 `101동`~`123동`(23개 동, 잠실래미안아이파크로 보임)과 `101동`~`113동`(서쪽 다른 단지) 두 묶음. `grnd_flr` "1", `usability`·`useapr_day`·`archarea` 비어 있음 → 공사 단계에 들어간 윤곽으로 보인다.
- 옛 동과 새 동의 윤곽이 같은 자리에 겹친다. 기본 선택이 옛 동을 잡지 않도록 해야 하고, 건축면적은 새 동 모두 윤곽 도형 면적으로 계산된다.

## 브이월드 위성영상 타일 (WMTS)

- `GET https://api.vworld.kr/req/wmts/1.0.0/<키>/Satellite/<z>/<y>/<x>.jpeg` (순서 z/y/x). 256×256 progressive JPEG, `content-type: image/jpeg`.
- 19단계(x=447260, y=203123) 14 KB, 18단계 18 KB 정상 수신. 19단계 영상에서 승용차가 구분될 정도의 해상도(1픽셀 ≈ 0.24 m).
- 20단계 이상은 확인하지 않음 → `MAX_ZOOM = 19`.

## 브이월드 연속지적도 (LP_PA_CBND_BUBUN) — 2026-12-20 확인

- `GET .../req/data?service=data&request=GetFeature&data=LP_PA_CBND_BUBUN&key=..&domain=..&geomFilter=POINT(경도 위도)&crs=EPSG:4326&format=json&size=10&page=1` → 그 점이 속한 필지 1건.
- 속성: `pnu`(19자리, 예 `1171010200100200004`), `addr`(예 `서울특별시 송파구 신천동 20-4`), `jibun`, `bonbun`, `bubun`, `jiga`, `gosi_year`, `gosi_month`.
- 검증 주소의 필지 안에 중심이 있는 건물 41건: 새 단지 `101동`~`123동` 23건, 옛 `진주아파트` 1~16동 중 15건, `진주 영플라자`, 이름 없는 건물 5건.
- → 기본 선택은 "입력 좌표의 필지 안에 중심이 있는 건물"로 바꾼다(작업 7). 옛 동이 새 동과 겹치므로 **겹치는 옛 건물 제외** 규칙이 필요하다.
- 건물 레이어에는 **같은 건물이 두 번 들어온 기록도 흔하다**(표본에서 서로 80% 이상 겹치는 쌍 다수: 사용승인일·건축면적이 있는 기록 + 빈 기록). 그대로 두면 면적이 두 번 합산된다.
- 겹침 규칙(중복 기록은 하나만, 재건축 전 옛 건물은 기준일 이하 전부 제외)을 표본에 적용해 보니 옛 진주아파트 15개 동이 모두 빠지고 새 동 21개(107·108동은 표본에 없음)가 모두 남았다. 규칙은 계획 작업 7에 적었다.

## 남은 확인

2. **단지 영상의 촬영 시점**: 새 단지(23개 동)와 옥상 태양광이 영상에 보이는지. 스크립트가 `api/probe-out/mosaic.html`을 만든다(GitHub에 올리지 않음).
3. **이용약관의 영상 저장·출처 표기 조건**: 브이월드 사이트 이용약관에서 사용자가 확인. 이 저장소는 공개 저장소이므로, 약관 확인 전까지 영상 파일은 올리지 않는다.
