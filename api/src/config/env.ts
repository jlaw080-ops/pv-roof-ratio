export interface Env {
  VWORLD_KEY: string;
  VWORLD_DOMAIN: string;
  KAKAO_REST_KEY: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  WEB_ORIGIN: string;
}

const ENV_NAMES: (keyof Env)[] = [
  'VWORLD_KEY',
  'VWORLD_DOMAIN',
  'KAKAO_REST_KEY',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'WEB_ORIGIN',
];

export function loadEnv(source: Record<string, string | undefined>): Env {
  const env = {} as Env;
  for (const name of ENV_NAMES) {
    const value = source[name];
    if (value === undefined || value === '') {
      throw new Error(`Missing env: ${name}`);
    }
    env[name] = value;
  }
  return env;
}
