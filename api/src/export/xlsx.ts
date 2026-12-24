import ExcelJS from 'exceljs';
import { CUSTOM_USE, PV_YIELD, SOURCES, USES } from '../energy/energy.js';
import type { AnalysisView } from '../types.js';

export const BUILDING_COLUMNS = ['동', '포함', '건축면적(㎡)', '분모 기준', '옥상 영상면적(㎡)', '모듈 픽셀 면적(㎡)', '모듈 픽셀 비율', '어레이 외곽 면적(㎡)', '그중 직접 그린 면적(㎡)', '지워서 뺀 면적(㎡)', '어레이 외곽 비율', '그림자 비율', '신뢰도'] as const;

const AREA_FMT = '#,##0.0';
const MANUAL_SOURCE = '카카오 위성지도를 보고 사람이 직접 그리거나 지움(영상 판정 아님, 내부 검토용)';
const PCT_FMT = '0.0%';

function seoulDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** 용량과 신재생에너지 설치비율. 가정값을 함께 적고, 사용자가 엑셀에서 값을 바꿔 볼 수 있게 수식으로 넣는다. */
function addEnergySheet(wb: ExcelJS.Workbook, v: AnalysisView): void {
  const e = v.energy;
  const i = e.inputs;
  const ws = wb.addWorksheet('용량·신재생비율');
  ws.columns = [{ width: 44 }, { width: 20 }, { width: 22 }, { width: 70 }];
  ws.addRow(['항목', '어레이 외곽 기준', '모듈 픽셀 기준(하한)', '설명']).font = { bold: true };
  const use = i.useKey === CUSTOM_USE ? '직접 입력' : (USES.find((u) => u.key === i.useKey)?.label ?? '');
  const f = (formula: string, result: number | null) => ({ formula, result: result ?? undefined });
  const both = (label: string, a: unknown, b: unknown, note: string, fmt: string) => {
    const row = ws.addRow([label, a, b, note]);
    row.getCell(2).numFmt = fmt;
    row.getCell(3).numFmt = fmt;
  };
  const N1 = '#,##0.0';
  const N0 = '#,##0';
  both('태양광 면적(㎡)', e.array.areaM2, e.module.areaM2, '위에서 본 수평 투영면적', N1); // 2
  both('모듈 점유율', i.fillPct / 100, 1, '어레이 외곽 면적에서 모듈 사이 틈을 뺀 비율(가정). 모듈 픽셀은 이미 모듈만 센 면적', PCT_FMT); // 3
  both('모듈 1장 출력(W)', i.moduleW, f('B4', i.moduleW), '가정값', N0); // 4
  both('모듈 1장 면적(㎡)', (i.moduleLongMm * i.moduleShortMm) / 1e6, f('B5', (i.moduleLongMm * i.moduleShortMm) / 1e6), `${i.moduleLongMm} × ${i.moduleShortMm} mm (가정값)`, '0.000'); // 5
  both('모듈 경사각(°)', i.tiltDeg, f('B6', i.tiltDeg), '0이면 경사 보정 안 함', '0'); // 6
  const cap = (c: string) => `${c}2*${c}3/COS(RADIANS(${c}6))*${c}4/${c}5/1000`;
  both('추정 설치 용량(kW)', f(cap('B'), e.array.capacityKw), f(cap('C'), e.module.capacityKw), '면적 × 점유율 ÷ cos(경사각) × 모듈 출력 ÷ 모듈 면적', N1); // 7
  both('단위 에너지생산량(kWh/kW·yr)', PV_YIELD, PV_YIELD, '태양광 고정식', N0); // 8
  both('원별 보정계수', e.pvFactor ?? '자료 없음', e.pvFactor ?? '자료 없음', `태양광 고정식, ${i.baseDate ? `기준일 ${i.baseDate}` : '현행'}`, '0.00'); // 9
  both('신재생에너지 생산량(kWh/yr)', f('IF(ISNUMBER(B9),B7*B8*B9,"계산 불가")', e.array.productionKwh), f('IF(ISNUMBER(C9),C7*C8*C9,"계산 불가")', e.module.productionKwh), '용량 × 단위 에너지생산량 × 원별 보정계수', N0); // 10
  both('연면적(㎡, 주차장 제외)', i.floorAreaM2, f('B11', i.floorAreaM2), i.floorAreaM2 === null ? '입력하지 않음 — 설치비율을 계산할 수 없음' : i.floorSource === 'registry' ? '건축물대장' : '직접 입력', N1); // 11
  both('단위 에너지사용량(kWh/㎡·yr)', e.unitUseKwh, f('B12', e.unitUseKwh), use, '#,##0.00'); // 12
  both('용도별 보정계수', e.useFactor, f('B13', e.useFactor), '2017년 3월까지 쓰던 계수. 그 뒤로는 1', '0.00'); // 13
  both('지역계수', e.regionFactor, f('B14', e.regionFactor), i.regionKey ?? '지역을 고르지 않음', '0.00'); // 14
  both('예상 에너지사용량(kWh/yr)', f('B11*B12*B13*B14', e.demandKwh), f('C11*C12*C13*C14', e.demandKwh), '연면적 × 단위 에너지사용량 × 용도별 보정계수 × 지역계수', N0); // 15
  both('신재생에너지 설치비율(태양광만)', f('IF(AND(ISNUMBER(B10),B15>0),B10/B15,"계산 불가")', e.array.ratio), f('IF(AND(ISNUMBER(C10),C15>0),C10/C15,"계산 불가")', e.module.ratio), '신재생에너지 생산량 ÷ 예상 에너지사용량. 건축면적 대비 비율과 다른 값', '0.00%'); // 16
  for (const c of e.compare) both(`(비교) ${c.label}`, c.rate ?? '표에 없음', c.rate ?? '표에 없음', c.note, '0.0%'); // 17부터
  ws.addRow([]);
  for (const n of e.notes) ws.addRow([n]);
  for (const s of Object.values(SOURCES)) ws.addRow([`출처(${s.covers}): ${s.label} ${s.url}`]);
}

export async function buildWorkbook(v: AnalysisView): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();

  const summary = wb.addWorksheet('요약');
  summary.columns = [{ width: 28 }, { width: 60 }];
  const add = (label: string, value: string | number | null, fmt?: string) => {
    const row = summary.addRow([label, value]);
    row.getCell(1).font = { bold: true };
    if (fmt) row.getCell(2).numFmt = fmt;
  };
  const header = summary.addRow(['항목', '값']);
  header.font = { bold: true };
  const t = v.totals;
  const p = v.params;
  add('주소', v.address);
  add('분석일', seoulDate(v.createdAt));
  add('분모 합(㎡)', t.denominatorM2, AREA_FMT);
  add('모듈 픽셀 면적 합(㎡)', t.moduleAreaM2, AREA_FMT);
  add('모듈 픽셀 비율(하한)', t.ratioModule, PCT_FMT);
  add('어레이 외곽 면적 합(㎡)', t.arrayAreaM2, AREA_FMT);
  add('그중 직접 그린 어레이 면적(㎡)', t.manualAreaM2, AREA_FMT);
  add('어레이 외곽 비율(대표값)', t.ratioArray, PCT_FMT);
  add('지우기 영역으로 뺀 자동 판정 어레이 면적(㎡)', t.erasedAreaM2, AREA_FMT);
  if (v.state?.autoOff) add('자동 판정', '모두 지움 — 어레이 면적은 사람이 직접 그린 것만');
  if ((t.detectAreaM2 ?? 0) > 0) add('찾을 범위에서 찾은 어레이 면적(㎡, 위 합계에 포함·분모 제외)', t.detectAreaM2, AREA_FMT);
  if (t.manualAreaM2 > 0 || t.erasedAreaM2 > 0 || (t.detectAreaM2 ?? 0) > 0) add('직접 그리기·지우기 출처', MANUAL_SOURCE);
  add('청색−적색 기준', p.blueMinusRed);
  add('녹색−적색 기준', p.greenMinusRed);
  add('밝기 하한', p.brightnessMin);
  add('밝기 상한', p.brightnessMax);
  add('최소 덩어리(㎡)', p.minBlobM2);
  add('그림자 밝기 기준', p.shadowBrightnessMax);
  add('판정 민감도', v.state.sensitivity);
  add('영상 안내', v.notice);
  add('유의 사항', v.disclaimer);

  addEnergySheet(wb, v);

  const ws = wb.addWorksheet('동별');
  ws.addRow([...BUILDING_COLUMNS]).font = { bold: true };
  ws.columns = BUILDING_COLUMNS.map((h) => ({ width: Math.max(12, h.length + 4) }));
  for (const r of v.results) {
    const row = ws.addRow([
      r.name,
      r.included ? '예' : '아니오',
      r.denominatorM2,
      r.denominatorSource === 'official' ? '건축물대장' : '윤곽 도형',
      r.roofAreaM2,
      r.moduleAreaM2,
      r.ratioModule,
      r.arrayAreaM2,
      r.manualAreaM2,
      r.erasedAreaM2,
      r.ratioArray,
      r.shadowShare,
      r.lowConfidence ? '낮음' : '보통',
    ]);
    for (const c of [3, 5, 6, 8, 9, 10]) row.getCell(c).numFmt = AREA_FMT;
    for (const c of [7, 11, 12]) row.getCell(c).numFmt = PCT_FMT;
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
