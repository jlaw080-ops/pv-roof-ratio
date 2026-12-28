import type { RegistryView } from './api';
import { floorOf } from './batch';

/** 대장 연면적에서 옥내 주차장 면적을 뺀 값. 쓸 수 없으면 null. */
export function floorFromRegistry(reg: RegistryView | null): number | null {
  return floorOf(reg?.floor);
}
