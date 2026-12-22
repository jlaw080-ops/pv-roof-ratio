// 브이월드 요청 규격 (작업 1에서 실제 호출로 확인, docs/api-notes.md 참고)

/** 실제로 받아 본 최대 확대 단계. 19단계에서 1픽셀 ≈ 0.24 m(서울). 20 이상은 확인하지 않음. */
export const MAX_ZOOM = 19;

/** 건물 요청 한 페이지 크기. 응답의 page.total로 남은 페이지를 안다. */
export const PAGE_SIZE = 1000;

/** 건물 속성(LT_C_BLDGINFO)의 실제 필드 이름. 값은 모두 문자열로 온다. */
export const FIELD = {
  /** 건물 레이어에는 필지 번호가 없다. 필지는 연속지적도 레이어로 따로 확인한다. */
  pnu: null,
  name: 'bld_nm',
  dong: 'dong_nm',
  /** 건축면적(㎡). 값이 "0"이거나 빈 건물이 많다(표본 368건 중 184건). */
  buildingAreaM2: 'archarea',
} as const;

const BASE = 'https://api.vworld.kr/req';

/** 위성영상 타일 (WMTS, 순서 z/y/x, 256×256 JPEG). */
export function tileUrl(z: number, x: number, y: number, key: string): string {
  return `${BASE}/wmts/1.0.0/${key}/Satellite/${z}/${y}/${x}.jpeg`;
}

/** 도로명주소 건물(LT_C_SPBD). 주소 DB와 함께 갱신되어 철거된 건물이 빠진다. 윤곽 비교용. */
export function currentBuildingsUrl(
  bbox: { minLon: number; minLat: number; maxLon: number; maxLat: number },
  key: string,
  domain: string,
  page: number,
): string {
  const box = [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat].join(',');
  return (
    `${BASE}/data?service=data&request=GetFeature&data=LT_C_SPBD` +
    `&key=${key}&domain=${encodeURIComponent(domain)}` +
    `&geomFilter=BOX(${box})&crs=EPSG:4326&format=json&size=${PAGE_SIZE}&page=${page}`
  );
}

/** 건물 윤곽과 속성. 좌표는 [경도, 위도], 도형은 MultiPolygon. */
export function buildingsUrl(
  bbox: { minLon: number; minLat: number; maxLon: number; maxLat: number },
  key: string,
  domain: string,
  page: number,
): string {
  const box = [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat].join(',');
  return (
    `${BASE}/data?service=data&request=GetFeature&data=LT_C_BLDGINFO` +
    `&key=${key}&domain=${encodeURIComponent(domain)}` +
    `&geomFilter=BOX(${box})&crs=EPSG:4326&format=json&size=${PAGE_SIZE}&page=${page}`
  );
}

/** 연속지적도 필지 속성의 필지 번호 필드. */
export const PARCEL_FIELD = { pnu: 'pnu', address: 'addr' } as const;

/** 한 점이 속한 필지(연속지적도 LP_PA_CBND_BUBUN). 도형은 [경도, 위도]. */
export function parcelAtUrl(p: [number, number], key: string, domain: string): string {
  return (
    `${BASE}/data?service=data&request=GetFeature&data=LP_PA_CBND_BUBUN` +
    `&key=${key}&domain=${encodeURIComponent(domain)}` +
    `&geomFilter=POINT(${p[0]} ${p[1]})&crs=EPSG:4326&format=json&size=10&page=1`
  );
}

/** 주소 → 좌표(브이월드 지오코더). type: road(도로명) | parcel(지번). */
export function geocodeUrl(address: string, type: 'road' | 'parcel', key: string, domain: string): string {
  return (
    `${BASE}/address?service=address&request=getcoord&version=2.0&crs=epsg:4326&refine=true&simple=true&format=json` +
    `&type=${type}&address=${encodeURIComponent(address)}&key=${key}&domain=${encodeURIComponent(domain)}`
  );
}
