import type { LonLat } from './geo/tile-math.js';

export type { LonLat };

export interface Building {
  id: string;
  name: string;
  pnu: string | null;
  ring: LonLat[];
  officialAreaM2: number | null;
  source: 'vworld' | 'manual';
  /** 사용승인일(useapr_day, 예: "20190201"). 비었으면 null. */
  approvalDate: string | null;
}
