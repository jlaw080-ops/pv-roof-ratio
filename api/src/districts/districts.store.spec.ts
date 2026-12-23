import { describe, expect, it, vi } from 'vitest';
import { DistrictsStore, parseDistricts, searchDistricts } from './districts.store.js';

const geo = {
  features: [
    { properties: { district_id: 'SEO-1', name: '증산4구역', gu: '은평구', stage: '사업시행인가', area_sqm: 1000, lat: 37.5, lng: 126.9, contractors: 'A|B' },
      geometry: { type: 'Polygon', coordinates: [[[126.9, 37.5], [126.91, 37.5], [126.91, 37.51], [126.9, 37.5]], [[0, 0], [0, 1], [1, 1]]] } },
    { properties: { district_id: 'SEO-2', name: '수색 6구역', gu: '은평구' },
      geometry: { type: 'MultiPolygon', coordinates: [[[[1, 1], [2, 1], [2, 2], [1, 1]]], [[[3, 3], [4, 3], [4, 4], [3, 3]]]] } },
    { properties: { district_id: 'SEO-3', name: '경계없음', gu: '마포구' }, geometry: null },
  ],
};

describe('정비구역', () => {
  it('바깥 테두리만 읽고, 시공사를 이어 쓴다', () => {
    const d = parseDistricts(geo);
    expect(d.map((x) => x.rings.length)).toEqual([1, 2, 0]);
    expect(d[0]!.contractors).toBe('A, B');
    expect(d[0]!.center).toEqual([126.9, 37.5]);
    expect(d[2]!.center).toBeNull();
  });
  it('띄어쓰기를 무시하고 이름으로 찾는다', () => {
    const d = parseDistricts(geo);
    expect(searchDistricts(d, '수색6').map((x) => x.id)).toEqual(['SEO-2']);
    expect(searchDistricts(d, '은평').length).toBe(2);
  });
  it('토큰이 없으면 꺼지고, 있으면 토큰을 헤더로 보내 받은 뒤 캐시한다', async () => {
    await expect(new DistrictsStore(undefined).all()).rejects.toThrow('JEONGBI_GITHUB_TOKEN');
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => geo });
    const s = new DistrictsStore('t', 'http://x', f as unknown as typeof fetch);
    await s.all();
    await s.all();
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]![1].headers.Authorization).toBe('Bearer t');
  });
});
