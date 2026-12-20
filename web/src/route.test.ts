import { describe, it, expect } from 'vitest';
import { parseRoute } from './route';

describe('parseRoute', () => {
  it('해시 주소를 화면으로 바꾼다', () => {
    expect(parseRoute('')).toEqual({ name: 'new' });
    expect(parseRoute('#/a/abc')).toEqual({ name: 'analysis', id: 'abc' });
    expect(parseRoute('#/a/abc/report')).toEqual({ name: 'report', id: 'abc' });
    expect(parseRoute('#/history')).toEqual({ name: 'history' });
    expect(parseRoute('#/없는주소')).toEqual({ name: 'new' });
  });
});
