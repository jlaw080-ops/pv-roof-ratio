import { describe, expect, it, vi } from 'vitest';
import { RegistryClient, RegistryError } from './registry.client.js';
import { jibunFromPnu, summarize } from './registry.controller.js';

const J = { bCode: '1138010100', bun: 12, ji: 3, mountain: false, label: '서울 은평구 x 12-3' };

describe('RegistryClient', () => {
  it('reads titles across pages and builds the query', async () => {
    const urls: string[] = [];
    const pages = [
      { response: { body: { totalCount: 3, items: { item: [{ dongNm: '101동', archArea: '500.5', totArea: '9000.5', indrAutoArea: '900', indrMechArea: 100, vlRatEstmTotArea: 7000, mainAtchGbCdNm: '주건축물' }, { dongNm: '102동', archArea: 400 }] } } } },
      { response: { body: { totalCount: 3, items: { item: { dongNm: '경비실', archArea: '20', mainAtchGbCdNm: '부속건축물' } } } } },
    ];
    const fetchFn = vi.fn(async (u: string) => {
      urls.push(u);
      return new Response(JSON.stringify(pages[urls.length - 1]));
    }) as unknown as typeof fetch;
    const rows = await new RegistryClient('k+/=', fetchFn).titles(J);
    expect(rows.map((r) => r.archAreaM2)).toEqual([500.5, 400, 20]);
    expect(rows[0].floor).toEqual({ totalM2: 9000.5, parkingM2: 1000, farM2: 7000 });
    expect(rows[1].floor).toEqual({ totalM2: 0, parkingM2: 0, farM2: 0 });
    expect(urls[0]).toContain('sigunguCd=11380&bjdongCd=10100&platGbCd=0&bun=0012&ji=0003');
    expect(urls[0]).toContain('serviceKey=k%2B%2F%3D');
  });

  it('깨진 응답(JSON 아님)은 다시 묻는다', async () => {
    let n = 0;
    const fetchFn = (async () => new Response(++n < 3 ? '<html>error</html>' : JSON.stringify({ response: { body: { totalCount: 1, items: { item: { dongNm: '101동', heit: '72.3', grndFlrCnt: 25 } } } } }))) as unknown as typeof fetch;
    const rows = await new RegistryClient('k', fetchFn).titles(J);
    expect(n).toBe(3);
    expect(rows[0]).toMatchObject({ dongNm: '101동', heightM: 72.3, floors: 25 });
  });

  it('turns a non-JSON key error into a RegistryError', async () => {
    const fetchFn = (async () => new Response('SERVICE_KEY_IS_NOT_REGISTERED_ERROR')) as unknown as typeof fetch;
    await expect(new RegistryClient('k', fetchFn).recaps(J)).rejects.toBeInstanceOf(RegistryError);
  });

  it('reports a non-success result code', async () => {
    const fetchFn = (async () => new Response(JSON.stringify({ response: { header: { resultCode: '30', resultMsg: 'SERVICE KEY IS NOT REGISTERED' } } }))) as unknown as typeof fetch;
    await expect(new RegistryClient('k', fetchFn).titles(J)).rejects.toThrow('30');
  });

  it('is disabled without a key', () => {
    expect(new RegistryClient(undefined).enabled).toBe(false);
  });
});

describe('summarize', () => {
  const titles = [
    { dongNm: '101동', bldNm: '', archAreaM2: 500, floor: { totalM2: 9000, parkingM2: 1000, farM2: 7000 }, purpose: '공동주택', useAprDay: '', kind: '주건축물', heightM: 0, floors: 0 },
    { dongNm: '경비실', bldNm: '', archAreaM2: 20, floor: { totalM2: 20, parkingM2: 0, farM2: 20 }, purpose: '', useAprDay: '', kind: '부속건축물', heightM: 0, floors: 0 },
  ];
  it('prefers the recap area', () => {
    const v = summarize('x', [{ bldNm: 'A', archAreaM2: 530, floor: { totalM2: 12000, parkingM2: 3000, farM2: 8000 }, mainBldCnt: 1, useAprDay: '' }], titles);
    expect(v).toMatchObject({ archAreaM2: 530, source: 'recap', titlesSumM2: 520, mainCount: 1, floor: { totalM2: 12000, parkingM2: 3000, farM2: 8000 } });
  });
  it('falls back to the sum of titles', () => {
    expect(summarize('x', [], titles)).toMatchObject({ archAreaM2: 520, source: 'titles', floor: { totalM2: 9020, parkingM2: 1000, farM2: 7020 } });
    expect(summarize('x', [], [])).toMatchObject({ archAreaM2: 0, source: 'none', floor: null });
  });
});

describe('jibunFromPnu', () => {
  it('parses a 19-digit PNU', () => {
    expect(jibunFromPnu('1171010200100290000')).toMatchObject({ bCode: '1171010200', mountain: false, bun: 29, ji: 0 });
    expect(jibunFromPnu('1171010200200120003')).toMatchObject({ mountain: true, bun: 12, ji: 3 });
    expect(jibunFromPnu('123')).toBeNull();
  });
});
