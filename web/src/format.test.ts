import { describe, it, expect } from 'vitest';
import { m2, pct, seoulDate } from './format';

describe('format', () => {
  it('비율과 면적을 표시용 글자로 바꾼다', () => {
    expect(pct(0.149)).toBe('14.9%');
    expect(pct(0)).toBe('0.0%');
    expect(pct(null)).toBe('계산 불가');
    expect(m2(1234.5)).toBe('1,235 ㎡');
    expect(m2(0)).toBe('0 ㎡');
  });
});

describe('seoulDate', () => {
  it('서울 시간대 기준 날짜를 YYYY-MM-DD로 낸다', () => {
    expect(seoulDate('2026-12-16T03:00:00Z')).toBe('2026-12-16');
    // UTC로는 15일이지만 서울(UTC+9)로는 16일
    expect(seoulDate('2026-12-15T15:30:00Z')).toBe('2026-12-16');
    expect(seoulDate('2026-12-15T14:59:59Z')).toBe('2026-12-15');
    expect(seoulDate('2026-01-05T00:00:00+09:00')).toBe('2026-01-05');
  });
  it('읽을 수 없는 글자는 그대로 돌려준다', () => {
    expect(seoulDate('not-a-date')).toBe('not-a-date');
    expect(seoulDate('')).toBe('');
  });
});
