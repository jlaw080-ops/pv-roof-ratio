import { KakaoClient } from './kakao.client.js';

interface Call {
  url: string;
  headers: Record<string, string>;
}

function fakeFetch(body: unknown, status = 200) {
  const calls: Call[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch & { calls: Call[] };
  fn.calls = calls;
  return fn;
}

describe('KakaoClient', () => {
  it('returns the first document as a GeocodeHit with numeric coordinates', async () => {
    const f = fakeFetch({
      documents: [
        { x: '127.1', y: '37.5', address_name: '서울 송파구 올림픽로 393' },
        { x: '1', y: '2', address_name: '다른 주소' },
      ],
    });
    expect(await new KakaoClient('K', f).geocode('올림픽로 393')).toEqual({
      lon: 127.1,
      lat: 37.5,
      addressName: '서울 송파구 올림픽로 393',
    });
    expect(f.calls[0].headers.Authorization).toBe('KakaoAK K');
    expect(f.calls[0].url).toContain(encodeURIComponent('올림픽로 393'));
    expect(f.calls[0].url).toContain(
      'https://dapi.kakao.com/v2/local/search/address.json?query=',
    );
  });

  it('returns null when there are no documents', async () => {
    expect(
      await new KakaoClient('K', fakeFetch({ documents: [] })).geocode('없는 주소'),
    ).toBeNull();
  });

  it('throws on a non-2xx response', async () => {
    await expect(
      new KakaoClient('K', fakeFetch({}, 401)).geocode('x'),
    ).rejects.toThrow();
  });
});
