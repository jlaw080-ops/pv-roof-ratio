import ExcelJS from 'exceljs';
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
