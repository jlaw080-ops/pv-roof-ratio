import { loadEnv } from './env.js';

describe('loadEnv', () => {
  it('names the missing variable', () => {
    expect(() => loadEnv({})).toThrow('Missing env: VWORLD_KEY');
  });

  it('returns all six values', () => {
    const src = {
      VWORLD_KEY: 'a',
      VWORLD_DOMAIN: 'b',
      KAKAO_REST_KEY: 'c',
      DATABASE_URL: 'd',
      BLOB_READ_WRITE_TOKEN: 'e',
      WEB_ORIGIN: 'f',
    };
    expect(loadEnv(src)).toEqual(src);
  });

  const full = {
    VWORLD_KEY: 'a',
    VWORLD_DOMAIN: 'b',
    KAKAO_REST_KEY: 'c',
    DATABASE_URL: 'd',
    BLOB_READ_WRITE_TOKEN: 'e',
    WEB_ORIGIN: 'f',
  };

  it('trims values and strips trailing slashes from WEB_ORIGIN', () => {
    const env = loadEnv({ ...full, VWORLD_KEY: 'KEY123\n', WEB_ORIGIN: ' https://x.vercel.app/ \n' });
    expect(env.VWORLD_KEY).toBe('KEY123');
    expect(env.WEB_ORIGIN).toBe('https://x.vercel.app');
  });

  it('accepts BLOB_STORE_ID (Vercel OIDC connection) instead of a token', () => {
    const { BLOB_READ_WRITE_TOKEN: _t, ...rest } = full;
    const env = loadEnv({ ...rest, BLOB_STORE_ID: 'store_abc' });
    expect(env.BLOB_READ_WRITE_TOKEN).toBeUndefined();
    expect(env.VWORLD_KEY).toBe('a');
  });

  it('requires a Blob token or store id', () => {
    const { BLOB_READ_WRITE_TOKEN: _t, ...rest } = full;
    expect(() => loadEnv(rest)).toThrow('Missing env: BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID');
  });

  it('treats whitespace-only values as missing', () => {
    expect(() => loadEnv({ ...full, KAKAO_REST_KEY: '  \n' })).toThrow('Missing env: KAKAO_REST_KEY');
  });
});
