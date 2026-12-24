export function pct(r: number | null): string {
  if (r === null || !Number.isFinite(r)) return '계산 불가';
  return `${(r * 100).toFixed(1)}%`;
}

/** 작은 비율도 구분되도록 소수 둘째 자리까지. */
export function pct2(r: number | null): string {
  return r === null || !Number.isFinite(r) ? '계산 불가' : `${(r * 100).toFixed(2)}%`;
}

export function kw(v: number): string {
  return `${v.toLocaleString('en-US', { maximumFractionDigits: 1 })} kW`;
}

export function kwh(v: number): string {
  return `${Math.round(v).toLocaleString('en-US')} kWh/yr`;
}

export function m2(a: number): string {
  return `${Math.round(a).toLocaleString('en-US')} ㎡`;
}

// api/src/export/xlsx.ts의 BUILDING_COLUMNS와 같은 순서(패키지를 넘어 가져오지 않고 그대로 옮김).
export const BUILDING_COLUMNS = ['동', '포함', '건축면적(㎡)', '분모 기준', '옥상 영상면적(㎡)', '모듈 픽셀 면적(㎡)', '모듈 픽셀 비율', '어레이 외곽 면적(㎡)', '어레이 외곽 비율', '그림자 비율', '신뢰도'] as const;

export const OFF_IMAGE_LABEL = '영상 일부 밖';
export const NOT_VISIBLE_LABEL = '영상에 건물 안 보임';
export const UNCERTAIN_LABEL = '건물 확인 필요';

const SEOUL_DATE = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });

/** ISO 시각을 서울 기준 날짜(YYYY-MM-DD)로. 읽을 수 없으면 받은 글자 그대로. */
export function seoulDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = Object.fromEntries(SEOUL_DATE.formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
