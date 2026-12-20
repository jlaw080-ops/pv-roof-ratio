export interface Env {
  VWORLD_KEY: string;
  VWORLD_DOMAIN: string;
  KAKAO_REST_KEY: string;
  DATABASE_URL: string;
  BLOB_READ_WRITE_TOKEN: string;
  WEB_ORIGIN: string;
}

const ENV_NAMES: (keyof Env)[] = [
  'VWORLD_KEY',
  'VWORLD_DOMAIN',
  'KAKAO_REST_KEY',
  'DATABASE_URL',
  'BLOB_READ_WRITE_TOKEN',
  'WEB_ORIGIN',
];

export function loadEnv(source: Record<string, string | undefined>): Env {
  const env = {} as Env;
  for (const name of ENV_NAMES) {
    let value = source[name]?.trim() ?? '';
    if (name === 'WEB_ORIGIN') value = value.replace(/\/+$/, '');
    if (value === '') {
      throw new Error(`Missing env: ${name}`);
    }
    env[name] = value;
  }
  return env;
}
