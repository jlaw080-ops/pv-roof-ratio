import { describe, it, expect } from 'vitest';
import { toggle, addManual } from './selection';
import type { LonLat } from './types';

describe('toggle', () => {
  it('선택에 없으면 추가하고 있으면 뺀다', () => {
    expect(toggle(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggle(['a', 'b'], 'a')).toEqual(['b']);
  });
});

describe('addManual', () => {
  it('직접 그린 건물을 순번을 붙여 목록에 넣는다', () => {
    const ring: LonLat[] = [[127, 37.5], [127.001, 37.5], [127.001, 37.501]];
    const one = addManual([], ring);
    expect(one[0]).toMatchObject({ id: 'manual-1', name: '직접 그린 건물 1', pnu: null, officialAreaM2: null, source: 'manual', ring });
    expect(addManual(one, ring)[1].id).toBe('manual-2');
  });
});
