import { describe, expect, it } from 'vitest';
import { GOOD_LOSS, REP_HOURS, computeShading, gridPoints, ringArea, sunSamples, type ShadeBuilding, type XY } from './shading.js';
import { clearSkyDni, dayOfYear, sunPosition } from './sun.js';

const SEOUL = { lat: 37.5665, lon: 126.978, tiltDeg: 0 };
const box = (x0: number, y0: number, x1: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

describe('sunPosition', () => {
  it('서울의 동지·하지 남중 고도가 알려진 값과 맞는다', () => {
    // 남중 고도 = 90 − 위도 ± 23.44. 서울의 남중은 시계로 12시 30분 무렵이다.
    const noon = (doy: number) => Math.max(...Array.from({ length: 121 }, (_, i) => sunPosition(SEOUL.lat, SEOUL.lon, doy, 11.5 + i / 60).altDeg));
    expect(noon(dayOfYear(12, 21))).toBeCloseTo(90 - 37.5665 - 23.44, 0);
    expect(noon(dayOfYear(6, 21))).toBeCloseTo(90 - 37.5665 + 23.44, 0);
  });
  it('오전에는 동쪽, 남중에는 남쪽, 오후에는 서쪽에 있다', () => {
    const d = dayOfYear(3, 21);
    expect(sunPosition(SEOUL.lat, SEOUL.lon, d, 9).azDeg).toBeLessThan(150);
    expect(sunPosition(SEOUL.lat, SEOUL.lon, d, 12.6).azDeg).toBeCloseTo(180, -1);
    expect(sunPosition(SEOUL.lat, SEOUL.lon, d, 16).azDeg).toBeGreaterThan(210);
  });
  it('밤에는 고도가 0보다 낮고 일사가 0이다', () => {
    const s = sunPosition(SEOUL.lat, SEOUL.lon, dayOfYear(12, 21), 22);
    expect(s.altDeg).toBeLessThan(0);
    expect(clearSkyDni(s.altDeg)).toBe(0);
  });
});

describe('gridPoints', () => {
  it('면적에 맞는 수의 점을 만든다', () => {
    expect(gridPoints([box(0, 0, 20, 10)], 2)).toHaveLength(50);
    expect(ringArea(box(0, 0, 20, 10))).toBe(200);
  });
});

describe('computeShading', () => {
  const low: ShadeBuilding = { id: 'low', ring: box(0, 0, 20, 20), heightM: 30, receiver: true };
  it('주변에 더 높은 건물이 없으면 음영이 없다', () => {
    const [r] = computeShading([low, { id: 'far', ring: box(0, -400, 20, -380), heightM: 20, receiver: false }], SEOUL);
    expect(r!.roofLoss).toBe(0);
    expect(r!.goodAreaM2).toBeCloseTo(400, 5);
    expect(r!.cells.length).toBeGreaterThan(100);
  });
  it('남쪽의 높은 건물은 북쪽 건물보다 훨씬 큰 음영을 만든다', () => {
    const south: ShadeBuilding = { id: 's', ring: box(0, -40, 20, -20), heightM: 90, receiver: false };
    const north: ShadeBuilding = { id: 'n', ring: box(0, 40, 20, 60), heightM: 90, receiver: false };
    const a = computeShading([low, south], SEOUL)[0]!;
    const b = computeShading([low, north], SEOUL)[0]!;
    expect(a.roofLoss!).toBeGreaterThan(0.1);
    expect(b.roofLoss!).toBeLessThan(0.02);
    expect(a.winterShare!).toBeGreaterThan(0.25);
    expect(a.goodAreaM2).toBeLessThan(400 * 0.5);
  });
  it('동지 정오의 그림자 길이가 높이 차 ÷ tan(고도)와 맞는다', () => {
    // 높이 차 30 m, 동지 남중 고도 약 29도 → 그림자 약 54 m. 남쪽 가장자리에서 40 m 떨어진 옥상은 가려지고 70 m는 안 가려진다.
    const tower: ShadeBuilding = { id: 't', ring: box(-30, -20, 50, 0), heightM: 60, receiver: false };
    const near: ShadeBuilding = { id: 'near', ring: box(0, 38, 20, 42), heightM: 30, receiver: true };
    const far: ShadeBuilding = { id: 'far', ring: box(0, 68, 20, 72), heightM: 30, receiver: true };
    const res = computeShading([tower, near, far], SEOUL);
    const bit = 1 << REP_HOURS.indexOf(12);
    expect(res[0]!.cells.every((c) => (c.masks[0]! & bit) !== 0)).toBe(true);
    expect(res[1]!.cells.every((c) => (c.masks[0]! & bit) === 0)).toBe(true);
    // 하지 정오에는 그림자가 짧아(약 9 m) 둘 다 가려지지 않는다.
    expect(res[0]!.cells.every((c) => (c.masks[2]! & bit) === 0)).toBe(true);
  });
  it('높이를 모르는 건물은 그림자를 만들지 않고, 높이를 모르는 동은 계산하지 않는다', () => {
    const unknown: ShadeBuilding = { id: 'u', ring: box(0, -40, 20, -20), heightM: null, receiver: false };
    expect(computeShading([low, unknown], SEOUL)[0]!.roofLoss).toBe(0);
    expect(computeShading([{ ...low, heightM: null }], SEOUL)).toHaveLength(0);
  });
  it('패널 자리의 음영률을 옥상 전체와 따로 낸다', () => {
    const south: ShadeBuilding = { id: 's', ring: box(0, -30, 20, -10), heightM: 60, receiver: false };
    const withPanels: ShadeBuilding = { ...low, panels: [box(2, 0, 18, 4)] };
    const r = computeShading([withPanels, south], SEOUL)[0]!;
    expect(r.panelAreaM2).toBe(64);
    // 남쪽 끝에 놓인 패널은 옥상 평균보다 더 가려진다.
    expect(r.panelLoss!).toBeGreaterThan(r.roofLoss!);
    expect(r.panelGoodM2 + r.panelFairM2 + r.panelPoorM2).toBeCloseTo(64, 5);
    expect(computeShading([low, south], SEOUL)[0]!.panelLoss).toBeNull();
  });
  it('가중치 합이 맑은 날 연간 수평면 직달 일사량 규모와 맞는다', () => {
    // 서울 맑은 날 수평면 직달 일사 합은 연 1,000~2,000 kWh/㎡ 범위에 든다.
    const kwh = sunSamples(SEOUL.lat, SEOUL.lon, 0).reduce((s, x) => s + x.weight, 0) / 1000;
    expect(kwh).toBeGreaterThan(1000);
    expect(kwh).toBeLessThan(2000);
    expect(GOOD_LOSS).toBe(0.1);
  });
});
