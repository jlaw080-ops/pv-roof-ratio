import { describe, it, expect } from 'vitest';
import { m2, pct } from './format';

describe('format', () => {
  it('비율과 면적을 표시용 글자로 바꾼다', () => {
    expect(pct(0.149)).toBe('14.9%');
    expect(pct(0)).toBe('0.0%');
    expect(pct(null)).toBe('계산 불가');
    expect(m2(1234.5)).toBe('1,235 ㎡');
    expect(m2(0)).toBe('0 ㎡');
  });
});
