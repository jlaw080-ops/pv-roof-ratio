/**
 * 태양 위치와 맑은 날 직달 일사. NOAA의 간이식(오차 약 0.5도 이내)을 쓴다.
 * 방위각은 북쪽에서 시계 방향(남 = 180도), 시각은 한국 표준시(동경 135도 기준).
 */
const RAD = Math.PI / 180;
const KST_MERIDIAN = 135;

export interface SunPos {
  /** 고도(도). 0보다 작으면 해가 진 것. */
  altDeg: number;
  /** 방위각(도). 북 0, 동 90, 남 180, 서 270. */
  azDeg: number;
}

/** 그 달 그 날이 1월 1일부터 몇 번째 날인가(평년). */
export function dayOfYear(month: number, day: number): number {
  const before = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  return before[month - 1]! + day;
}

/** doy: 1~365, hourKst: 시계 시각(예: 13.5 = 오후 1시 30분). */
export function sunPosition(lat: number, lon: number, doy: number, hourKst: number): SunPos {
  const g = ((2 * Math.PI) / 365) * (doy - 1 + (hourKst - 12) / 24);
  const eqMin =
    229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  // 진태양시(분): 시계 시각에 경도 차와 균시차를 더한다.
  const solarMin = hourKst * 60 + eqMin + 4 * (lon - KST_MERIDIAN);
  const ha = (solarMin / 4 - 180) * RAD;
  const phi = lat * RAD;
  const sinAlt = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) + Math.PI;
  return { altDeg: alt / RAD, azDeg: ((az / RAD) % 360 + 360) % 360 };
}

/** 맑은 날 법선면 직달 일사(W/㎡). Meinel 식과 Kasten-Young 대기질량. */
export function clearSkyDni(altDeg: number): number {
  if (altDeg <= 0) return 0;
  const z = 90 - altDeg;
  const am = 1 / (Math.cos(z * RAD) + 0.50572 * (96.07995 - z) ** -1.6364);
  return 1353 * 0.7 ** (am ** 0.678);
}

/** 정남향으로 tiltDeg만큼 기운 면에 햇빛이 드는 각도의 코사인(뒤에서 비추면 0). */
export function incidenceCos(sun: SunPos, tiltDeg: number): number {
  const alt = sun.altDeg * RAD;
  const tilt = tiltDeg * RAD;
  const c = Math.sin(alt) * Math.cos(tilt) + Math.cos(alt) * Math.sin(tilt) * Math.cos((sun.azDeg - 180) * RAD);
  return Math.max(0, c);
}
