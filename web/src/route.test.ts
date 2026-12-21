import { describe, it, expect } from 'vitest';
import { parseRoute } from './route';

describe('parseRoute', () => {
  it('해시 주소를 화면으로 바꾼다', () => {
    expect(parseRoute('')).toEqual({ name: 'new' });
    expect(parseRoute('#/a/abc')).toEqual({ name: 'analysis', id: 'abc' });
    expect(parseRoute('#/a/abc/report')).toEqual({ name: 'report', id: 'abc' });
    expect(parseRoute('#/history')).toEqual({ name: 'history' });
    expect(parseRoute('#/batches')).toEqual({ name: 'batches' });
    expect(parseRoute('#/b/xyz')).toEqual({ name: 'batch', id: 'xyz' });
    expect(parseRoute('#/없는주소')).toEqual({ name: 'new' });
  });
});

describe('parseRoute with query in hash', () => {
  it('해시 뒤의 ?쿼리는 화면 판정에서 뺀다', () => {
    expect(parseRoute('#/a/abc?truth=1')).toEqual({ name: 'analysis', id: 'abc' });
  });
});
