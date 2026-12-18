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
});
