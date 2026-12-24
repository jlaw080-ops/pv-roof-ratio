import type { RegistryView } from './api';

/** 대장 연면적에서 옥내 주차장 면적을 뺀 값. 쓸 수 없으면 null. */
export function floorFromRegistry(reg: RegistryView | null): number | null {
  const f = reg?.floor;
  if (!f || f.totalM2 <= 0) return null;
  const net = f.totalM2 - f.parkingM2;
  return Math.round((net > 0 ? net : f.totalM2) * 100) / 100;
}
