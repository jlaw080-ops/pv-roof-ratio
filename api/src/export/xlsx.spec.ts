import ExcelJS from 'exceljs';
import { DISCLAIMER, NOTICE } from '../notices.js';
import { computeEnergy, defaultInputs } from '../energy/energy.js';
import { DEFAULT_PARAMS } from '../pv/classify.js';
import type { AnalysisView } from '../types.js';
import { BUILDING_COLUMNS, buildWorkbook } from './xlsx.js';

function view(): AnalysisView {
  return {
    id: '12345678-aaaa-bbbb-cccc-1234567890ab',
    createdAt: '2026-12-16T15:30:00.000Z', // 서울 기준 2026-12-17
    address: '테스트 주소',
    geo: { zoom: 19, originX: 0, originY: 0, width: 20, height: 20, mPerPx: 1 },
    imageUrl: '/api/analyses/x/image',
    maskPng: 'data:image/png;base64,',
    params: DEFAULT_PARAMS,
    state: { sensitivity: 2, globalOffset: [0, 0], offsets: {}, excludedIds: ['b'] },
    buildings: [],
    results: [
      { id: 'a', name: '101동', denominatorM2: 100, denominatorSource: 'official', included: true,
        roofAreaM2: 110.5, moduleAreaM2: 25, manualAreaM2: 0, erasedAreaM2: 0, arrayAreaM2: 49, ratioModule: 0.25, ratioArray: 0.49, shadowShare: 0.1, lowConfidence: false },
      { id: 'b', name: '102동', denominatorM2: 80, denominatorSource: 'footprint', included: false,
        roofAreaM2: 90, moduleAreaM2: 0, manualAreaM2: 0, erasedAreaM2: 0, arrayAreaM2: 0, ratioModule: null, ratioArray: null, shadowShare: null, lowConfidence: true },
    ],
    totals: { denominatorM2: 100, moduleAreaM2: 25, manualAreaM2: 0, erasedAreaM2: 0, detectAreaM2: 0, arrayAreaM2: 49, ratioModule: 0.25, ratioArray: 0.49 },
    autoOffsets: {},
    imageCheck: { notVisibleIds: [], uncertainIds: [] },
    pvOutlines: {}, detectResults: [],
    manualAssignedIds: [],
    energy: computeEnergy({ ...defaultInputs('서울', new Date('2026-12-24T00:00:00Z')), floorAreaM2: 1000, floorSource: 'manual' }, { arrayAreaM2: 49, moduleAreaM2: 25 }),
    notice: NOTICE,
    disclaimer: DISCLAIMER,
  };
}

async function load(v = view()) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildWorkbook(v));
  return wb;
}

describe('buildWorkbook', () => {
  it('writes capacity and renewable ratio as formulas with cached results', async () => {
    const v = view();
    const ws = (await load(v)).getWorksheet('용량·신재생비율')!;
    expect(ws.getCell('A7').value).toBe('추정 설치 용량(kW)');
    expect(ws.getCell('B7').value).toMatchObject({ formula: 'B2*B3/COS(RADIANS(B6))*B4/B5/1000', result: v.energy.array.capacityKw });
    expect(ws.getCell('A16').value).toBe('신재생에너지 설치비율(태양광만)');
    expect(ws.getCell('B16').result).toBeCloseTo(v.energy.array.ratio!, 9);
    expect(ws.getCell('D12').value).toContain('공동주택');
  });

  it('writes the 동별 sheet', async () => {
    const wb = await load();
    const ws = wb.getWorksheet('동별')!;
    expect((ws.getRow(1).values as unknown[]).slice(1)).toEqual([...BUILDING_COLUMNS]);
    expect(ws.getCell('G2').value).toBeCloseTo(0.25, 5);
    expect(ws.getCell('G2').numFmt).toBe('0.0%');
    expect(ws.getCell('D2').value).toBe('건축물대장');
    expect(wb.getWorksheet('요약')).toBeDefined();
    expect(ws.getCell('A2').value).toBe('101동');
    expect(ws.getCell('B2').value).toBe('예');
    expect(ws.getCell('C2').value).toBe(100);
    expect(ws.getCell('C2').numFmt).toBe('#,##0.0');
    expect(ws.getCell('I2').value).toBe(0);
    expect(ws.getCell('J2').value).toBe(0);
    expect(ws.getCell('K2').value).toBeCloseTo(0.49, 5);
    expect(ws.getCell('L2').numFmt).toBe('0.0%');
    expect(ws.getCell('M2').value).toBe('보통');
    // 제외 + 값 없음
    expect(ws.getCell('A3').value).toBe('102동');
    expect(ws.getCell('B3').value).toBe('아니오');
    expect(ws.getCell('D3').value).toBe('윤곽 도형');
    expect(ws.getCell('G3').value).toBeNull();
    expect(ws.getCell('K3').value).toBeNull();
    expect(ws.getCell('L3').value).toBeNull();
    expect(ws.getCell('M3').value).toBe('낮음');
  });

  it('writes the 요약 sheet as label/value rows', async () => {
    const wb = await load();
    const ws = wb.getWorksheet('요약')!;
    const rows = new Map<string, ExcelJS.CellValue>();
    ws.eachRow((r) => rows.set(String(r.getCell(1).value), r.getCell(2).value));
    expect(rows.get('주소')).toBe('테스트 주소');
    expect(rows.get('분석일')).toBe('2026-12-17');
    expect(rows.get('분모 합(㎡)')).toBe(100);
    expect(rows.get('모듈 픽셀 면적 합(㎡)')).toBe(25);
    expect(rows.get('모듈 픽셀 비율(하한)')).toBeCloseTo(0.25, 5);
    expect(rows.get('어레이 외곽 면적 합(㎡)')).toBe(49);
    expect(rows.get('어레이 외곽 비율(대표값)')).toBeCloseTo(0.49, 5);
    expect(rows.get('청색−적색 기준')).toBe(DEFAULT_PARAMS.blueMinusRed);
    expect(rows.get('녹색−적색 기준')).toBe(DEFAULT_PARAMS.greenMinusRed);
    expect(rows.get('밝기 하한')).toBe(DEFAULT_PARAMS.brightnessMin);
    expect(rows.get('밝기 상한')).toBe(DEFAULT_PARAMS.brightnessMax);
    expect(rows.get('최소 덩어리(㎡)')).toBe(DEFAULT_PARAMS.minBlobM2);
    expect(rows.get('그림자 밝기 기준')).toBe(DEFAULT_PARAMS.shadowBrightnessMax);
    expect(rows.get('판정 민감도')).toBe(2);
    expect(rows.get('영상 안내')).toBe(NOTICE);
    expect(rows.get('유의 사항')).toBe(DISCLAIMER);
    const fmt = (label: string) => {
      let f = '';
      ws.eachRow((r) => { if (r.getCell(1).value === label) f = r.getCell(2).numFmt; });
      return f;
    };
    expect(fmt('어레이 외곽 비율(대표값)')).toBe('0.0%');
  });

  it('leaves null total ratios empty', async () => {
    const v = view();
    v.totals = { denominatorM2: 0, moduleAreaM2: 0, manualAreaM2: 0, erasedAreaM2: 0, detectAreaM2: 0, arrayAreaM2: 0, ratioModule: null, ratioArray: null };
    const ws = (await load(v)).getWorksheet('요약')!;
    let val: ExcelJS.CellValue = 'x';
    ws.eachRow((r) => { if (r.getCell(1).value === '어레이 외곽 비율(대표값)') val = r.getCell(2).value; });
    expect(val).toBeNull();
  });
});
