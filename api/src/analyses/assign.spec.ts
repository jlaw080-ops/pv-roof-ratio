import { describe, expect, it } from 'vitest';
import type { GeoImage } from '../geo/tile-math.js';
import type { Building } from '../types.js';
import { assignManualArrays } from './analyses.service.js';

const geo: GeoImage = { zoom: 19, width: 100, height: 100, mPerPx: 0.25, originX: 114416640, originY: 51966720 } as GeoImage;
const sq = (x: number, y: number, d: number): [number, number][] => [[x, y], [x + d, y], [x + d, y + d], [x, y + d]];
const bld = (id: string, ring: [number, number][]): Building => ({ id, name: id, pnu: null, ring, officialAreaM2: null, source: 'vworld', approvalDate: null });

describe('assignManualArrays', () => {
  const a = bld('a', sq(127, 37.5, 0.0002));
  const far = sq(127.001, 37.5, 0.00005);
  it('가운데가 어느 윤곽에도 없으면 붙이지 않고, owner를 정해 두면 그 동에 붙인다', () => {
    expect(assignManualArrays([{ ring: far, kind: 'erase' }], [a], geo)).toEqual([null]);
    expect(assignManualArrays([{ ring: far, kind: 'erase', owner: 'a' }], [a], geo)).toEqual(['a']);
  });
  it('owner가 목록에 없는 동(제외 등)이면 원래 규칙대로', () => {
    expect(assignManualArrays([{ ring: far, kind: 'erase', owner: 'gone' }], [a], geo)).toEqual([null]);
  });
});
