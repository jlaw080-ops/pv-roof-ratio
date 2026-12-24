import { describe, expect, it } from 'vitest';
import type { RegistryView } from './api';
import { floorFromRegistry } from './energy';
import { kw, kwh, pct2 } from './format';

const reg = (floor: RegistryView['floor']): RegistryView => ({ jibun: '', archAreaM2: 0, mainCount: 0, titlesSumM2: 0, source: 'recap', floor });

describe('floorFromRegistry', () => {
  it('takes indoor parking off the gross floor area', () => {
    expect(floorFromRegistry(reg({ totalM2: 12000, parkingM2: 3000, farM2: 8000 }))).toBe(9000);
    expect(floorFromRegistry(reg({ totalM2: 12000, parkingM2: 0, farM2: 0 }))).toBe(12000);
  });
  it('ignores a parking area that is larger than the whole', () => {
    expect(floorFromRegistry(reg({ totalM2: 100, parkingM2: 300, farM2: 0 }))).toBe(100);
  });
  it('is null without a floor area', () => {
    expect(floorFromRegistry(null)).toBeNull();
    expect(floorFromRegistry(reg(null))).toBeNull();
    expect(floorFromRegistry(reg(undefined))).toBeNull();
  });
});

describe('energy formats', () => {
  it('formats', () => {
    expect([kw(1234.56), kwh(1234.5), pct2(0.01234), pct2(null)]).toEqual(['1,234.6 kW', '1,235 kWh/yr', '1.23%', '계산 불가']);
  });
});
