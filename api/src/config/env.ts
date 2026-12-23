export interface Env {
  VWORLD_KEY: string;
  VWORLD_DOMAIN: string;
  KAKAO_REST_KEY: string;
  DATABASE_URL: string;
  /**
   * Vercel Blob 고정 토큰. 비어 있으면 undefined이고, 그때는 @vercel/blob이
   * Vercel이 넣어 주는 BLOB_STORE_ID + VERCEL_OIDC_TOKEN을 스스로 읽는다.
   */
  BLOB_READ_WRITE_TOKEN?: string;
  WEB_ORIGIN: string;
  /** 공공데이터포털 건축물대장 인증키(선택). 없으면 대장 조회만 꺼진다. */
  DATA_GO_KR_KEY?: string;
  /** 비공개 정비구역 DB(GitHub)를 읽는 토큰(선택). 없으면 정비구역 기능만 꺼진다. */
  JEONGBI_GITHUB_TOKEN?: string;
}

const REQUIRED: Exclude<keyof Env, 'BLOB_READ_WRITE_TOKEN' | 'DATA_GO_KR_KEY' | 'JEONGBI_GITHUB_TOKEN'>[] = [
  'VWORLD_KEY',
  'VWORLD_DOMAIN',
  'KAKAO_REST_KEY',
  'DATABASE_URL',
  'WEB_ORIGIN',
];

export function loadEnv(source: Record<string, string | undefined>): Env {
  const env = {} as Env;
  for (const name of REQUIRED) {
    let value = source[name]?.trim() ?? '';
    if (name === 'WEB_ORIGIN') value = value.replace(/\/+$/, '');
    if (value === '') {
      throw new Error(`Missing env: ${name}`);
    }
    env[name] = value;
  }
  // Blob: 고정 토큰 또는 Vercel 연결(BLOB_STORE_ID) 중 하나는 있어야 한다.
  const token = source.BLOB_READ_WRITE_TOKEN?.trim() ?? '';
  const storeId = source.BLOB_STORE_ID?.trim() ?? '';
  if (token !== '') env.BLOB_READ_WRITE_TOKEN = token;
  else if (storeId === '') throw new Error('Missing env: BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID');
  const dataKey = source.DATA_GO_KR_KEY?.trim() ?? '';
  if (dataKey !== '') env.DATA_GO_KR_KEY = dataKey;
  const jeongbi = source.JEONGBI_GITHUB_TOKEN?.trim() ?? '';
  if (jeongbi !== '') env.JEONGBI_GITHUB_TOKEN = jeongbi;
  return env;
}
