import ExcelJS from 'exceljs';
import { computeEnergy, defaultInputs } from '../energy/energy.js';
import { analyzeBatch } from './batches.analysis.js';
import type { Batch } from './batches.types.js';

/** 웹이 붙이는 검토 필요 코드의 뜻. */
export const FLAG_LABELS: Record<string, string> = {
  approx_coord: '좌표를 주소로 다시 찾음',
  area_mismatch: '건축면적이 목록과 크게 다름(다른 단지일 수 있음)',
  pre_completion: '영상이 준공 전으로 보임',
  not_visible: '영상에 안 보이는 동이 많음',
  low_ratio: '설치비율이 매우 낮음',
  no_buildings: '건물을 찾지 못함',
  outline_mismatch: '건물 윤곽 면적이 목록·대장 건축면적과 크게 다름(윤곽 데이터가 옛것일 수 있음)',
  reg_mismatch: '건축물대장 건축면적이 목록과 다름',
};

export const BATCH_COLUMNS = [
  '번호', '단지명', '주소', '준공일', '세대수', '상태', '대표 비율(어레이 ÷ 대표 분모)', '대표 분모(㎡)', '분모 출처',
  '어레이 외곽 비율(윤곽 기준)', '모듈 픽셀 비율(윤곽 기준)',
  '분모 합(㎡)', '목록 건축면적(㎡)', '분석 동 수',
  '대장 건축면적(㎡)', '대장 동 수', '대장 대비 차이', '어레이 ÷ 대장 건축면적', '검토 필요', '사람 확인', '분석 ID', '오류', '추정 용량(kW, 기본 가정)',
] as const;

export const ANALYSIS_COLUMNS = [
  '번호', '단지명', '지역', '세대수', '건축면적(㎡)', '어레이 면적(㎡)', '건축면적 대비 어레이 면적', '추정 용량(kW)', '연면적(㎡, 주차장 제외)',
  '착공 전 변경인가일', '당시 의무비율', '태양광 비율', '의무비율 가운데 태양광이 채운 몫',
  '최초 인가일', '당시 의무비율(최초)', '태양광 비율(최초)', '확인할 점',
] as const;

const DEFAULTS = defaultInputs('');

export async function buildBatchWorkbook(b: Batch): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('단지별');
  ws.addRow([...BATCH_COLUMNS]).font = { bold: true };
  ws.columns = BATCH_COLUMNS.map((h) => ({ width: Math.max(10, h.length + 6) }));
  ws.getColumn(2).width = 28;
  ws.getColumn(3).width = 36;
  ws.getColumn(19).width = 40;
  b.items.forEach((it, i) => {
    const row = ws.addRow([
      i + 1, it.name, it.address, it.completionDate, it.households,
      it.status === 'done' ? '완료' : it.status === 'failed' ? '실패' : '대기',
      it.ratioRef ?? null, it.refDenomM2 ?? null,
      it.refSource === 'list' ? '목록 건축면적' : it.refSource === 'registry' ? '건축물대장' : it.refSource === 'outline' ? '윤곽 면적' : '',
      it.ratioArray ?? null, it.ratioModule ?? null, it.denominatorM2 ?? null, it.listedAreaM2,
      it.buildingCount ?? null,
      it.regAreaM2 ?? (it.regError ? `대장 조회 실패: ${it.regError}` : null),
      it.regMainCount ?? null,
      it.regAreaM2 && it.denominatorM2 !== undefined ? it.denominatorM2 / it.regAreaM2 - 1 : null,
      it.regAreaM2 && it.arrayAreaM2 !== undefined ? it.arrayAreaM2 / it.regAreaM2 : null,
      (it.flags ?? []).map((f) => FLAG_LABELS[f] ?? f).join(', '),
      it.reviewed ? '확인함' : '',
      it.analysisId ?? '', it.error ?? '',
      it.arrayAreaM2 !== undefined ? computeEnergy(defaultInputs(it.address), { arrayAreaM2: it.arrayAreaM2, moduleAreaM2: 0 }).array.capacityKw : null,
    ]);
    for (const c of [7, 10, 11, 17, 18]) row.getCell(c).numFmt = '0.0%';
    row.getCell(23).numFmt = '#,##0.0';
    for (const c of [8, 12, 13, 15]) row.getCell(c).numFmt = '#,##0';
  });
  const a = analyzeBatch(b);
  const as = wb.addWorksheet('결과 분석');
  as.addRow([...ANALYSIS_COLUMNS]).font = { bold: true };
  as.columns = ANALYSIS_COLUMNS.map((h) => ({ width: Math.max(12, h.length + 4) }));
  as.getColumn(2).width = 28;
  as.getColumn(17).width = 50;
  for (const r of a.rows) {
    const row = as.addRow([
      r.index + 1, r.name, r.region ?? '', r.households, r.buildingAreaM2, r.arrayAreaM2, r.roofRatio, r.capacityKw, r.floorAreaM2,
      r.change.date, r.change.requiredRate ?? r.change.requiredLabel, r.change.pvRatio, r.change.share,
      r.first.date, r.first.requiredRate ?? r.first.requiredLabel, r.first.pvRatio, r.notes.join(', '),
    ]);
    for (const c of [11, 12, 15, 16]) row.getCell(c).numFmt = '0.00%';
    row.getCell(13).numFmt = '0%';
    row.getCell(7).numFmt = '0.0%';
    row.getCell(8).numFmt = '#,##0.0';
    for (const c of [5, 6, 9]) row.getCell(c).numFmt = '#,##0';
  }
  as.addRow([]);
  for (const [label, s] of [['변경인가 기준', a.summary.change], ['최초 인가 기준', a.summary.first]] as const) {
    as.addRow([null, `${label}: 비교 가능 ${s.compared}곳, 태양광만으로 의무비율 이상 ${s.over}곳`]);
  }
  for (const line of a.notes) as.addRow([null, line]);

  const info = wb.addWorksheet('안내');
  info.columns = [{ width: 100 }];
  for (const line of [
    `목록: ${b.name}`,
    '자동 분석 결과입니다. 사람이 분석 화면에서 윤곽·오인식·누락을 확인한 단지는 "사람 확인"에 표시됩니다.',
    '영상(브이월드 항공영상)은 촬영 시점이 준공보다 이를 수 있어, 최근 준공 단지는 설치비율이 실제보다 낮게 나올 수 있습니다.',
    '대표 비율: 어레이 면적 ÷ 대표 분모. 대표 분모는 목록 건축면적이 있으면 그 값, 없으면 건축물대장, 둘 다 없으면 분석한 윤곽 면적입니다.',
    '대장 건축면적: 국토교통부 건축물대장(총괄표제부, 없으면 동별 표제부 합). "대장 대비 차이"는 분석 분모 ÷ 대장 − 1이며, 크면 윤곽 데이터가 옛것이거나 다른 건물을 잡은 것입니다.',
    `추정 용량: 어레이 외곽 면적을 기본 가정(모듈 ${DEFAULTS.moduleW}W, ${DEFAULTS.moduleLongMm}×${DEFAULTS.moduleShortMm}mm, 점유율 ${DEFAULTS.fillPct}%)으로 환산한 값입니다. 분석 화면에서 단지별로 바꾼 가정값은 반영하지 않습니다.`,
  ]) info.addRow([line]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
