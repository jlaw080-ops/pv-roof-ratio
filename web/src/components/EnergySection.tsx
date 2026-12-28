import { useEffect, useRef, useState } from 'react';
import { ApiError, getEnergyBasis, saveEnergy, type EnergyBasis, type RegistryView } from '../api';
import { kw, kwh, m2, pct2 } from '../format';
import { floorFromRegistry } from '../energy';
import type { EnergyInputs, EnergyView } from '../types';

const DEBOUNCE_MS = 500;
const SAVE_ERROR = '가정값을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.';

interface Props {
  analysisId: string;
  energy: EnergyView;
  registry: { loading: boolean; data: RegistryView | null };
  onEnergy: (e: EnergyView) => void;
}

/** 설치 용량(kW)과 신재생에너지 설치비율. 가정값을 바꾸면 서버가 다시 계산해 저장한다. */
export default function EnergySection({ analysisId, energy, registry, onEnergy }: Props) {
  const [inputs, setInputs] = useState<EnergyInputs>(energy.inputs);
  const [basis, setBasis] = useState<EnergyBasis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(inputs);
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const filled = useRef(false);

  useEffect(() => {
    alive.current = true;
    getEnergyBasis().then((b) => { if (alive.current) setBasis(b); }, () => { if (alive.current) setError('용도·지역 목록을 불러오지 못했습니다.'); });
    return () => {
      alive.current = false;
      // 화면을 떠나기 직전에 바꾼 값도 저장한다.
      if (timer.current) { clearTimeout(timer.current); void saveEnergy(analysisId, latest.current).catch(() => undefined); timer.current = null; }
    };
  }, [analysisId]);

  function change(patch: Partial<EnergyInputs>) {
    latest.current = { ...latest.current, ...patch };
    setInputs(latest.current);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      const n = ++seq.current;
      saveEnergy(analysisId, latest.current).then(
        (e) => { if (alive.current && n === seq.current) { setError(null); onEnergy(e); } },
        (e: unknown) => { if (alive.current && n === seq.current) setError(e instanceof ApiError ? e.message : SAVE_ERROR); },
      );
    }, DEBOUNCE_MS);
  }

  // 연면적을 아직 정하지 않은 분석이면 대장 값을 처음 한 번 채운다.
  const regFloor = floorFromRegistry(registry.data);
  useEffect(() => {
    if (filled.current || regFloor === null || latest.current.floorAreaM2 !== null) return;
    filled.current = true;
    change({ floorAreaM2: regFloor, floorSource: 'registry' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regFloor]);

  const floor = registry.data?.floor ?? null;
  const a = energy.array;
  const mo = energy.module;
  const custom = basis?.customUse ?? 'custom';
  const missing = [
    inputs.floorAreaM2 === null && '연면적',
    inputs.regionKey === null && '지역',
    inputs.useKey === custom && inputs.customKwh === null && '단위 에너지사용량',
  ].filter(Boolean).join(', ');

  return (
    <section className="energy">
      <h3>설치 용량과 신재생에너지 설치비율</h3>
      <EnergyTable energy={energy} />
      {missing && <p className="small-notice warn-notice">설치비율을 계산하려면 {missing}을(를) 넣어 주세요{registry.loading ? ' (건축물대장 조회 중)' : ''}.</p>}
      {error && <p className="error">{error}</p>}

      <details className="energy__inputs" open>
        <summary>가정값 바꾸기</summary>
        <div className="energy__grid">
          <Num id="e-w" label="모듈 1장 출력" unit="W" value={inputs.moduleW} min={50} max={1500} onChange={(v) => change({ moduleW: v })} />
          <Num id="e-l" label="모듈 긴 변" unit="mm" value={inputs.moduleLongMm} min={300} max={4000} onChange={(v) => change({ moduleLongMm: v })} />
          <Num id="e-s" label="모듈 짧은 변" unit="mm" value={inputs.moduleShortMm} min={300} max={4000} onChange={(v) => change({ moduleShortMm: v })} />
          <Num id="e-f" label="모듈 점유율(외곽 면적 중)" unit="%" value={inputs.fillPct} min={10} max={100} onChange={(v) => change({ fillPct: v })} />
          <Num id="e-t" label="모듈 경사각(0 = 보정 안 함)" unit="°" value={inputs.tiltDeg} min={0} max={60} onChange={(v) => change({ tiltDeg: v })} />
          <Num id="e-a" label="연면적(주차장 제외)" unit="㎡" value={inputs.floorAreaM2} min={1} max={1e8} onChange={(v) => change({ floorAreaM2: v, floorSource: 'manual' })} />
          {basis && (
            <>
              <label htmlFor="e-u">건물 용도</label>
              <select id="e-u" value={inputs.useKey} onChange={(e) => change({ useKey: e.target.value })}>
                {basis.uses.map((u) => <option key={u.key} value={u.key}>{u.label} {u.kwh}</option>)}
                <option value={custom}>직접 입력</option>
              </select>
              {inputs.useKey === custom && (
                <Num id="e-c" label="단위 에너지사용량" unit="kWh/㎡·yr" value={inputs.customKwh} min={1} max={5000} onChange={(v) => change({ customKwh: v })} />
              )}
              <label htmlFor="e-r">지역(지역계수)</label>
              <select id="e-r" value={inputs.regionKey ?? ''} onChange={(e) => change({ regionKey: e.target.value || null })}>
                <option value="">고르세요</option>
                {basis.regions.map((r) => <option key={r.key} value={r.key}>{r.key} {r.factor.toFixed(2)}</option>)}
              </select>
              <label htmlFor="e-d">기준일(사업시행인가 신청일)</label>
              <span className="energy__num">
                <DateInput id="e-d" value={inputs.baseDate ?? null} onChange={(d) => change(d === null ? { baseDate: null, year: new Date().getFullYear() } : { baseDate: d, year: Number(d.slice(0, 4)) })} />
                <span className="muted">{inputs.baseDate ? '그때의 계수 적용' : '비우면 현행 계수'}</span>
              </span>
              {!inputs.baseDate && (
                <>
                  <label htmlFor="e-y">비교할 연도(인허가 신청)</label>
                  <select id="e-y" value={inputs.year} onChange={(e) => change({ year: Number(e.target.value) })}>
                    {years(inputs.year).map((y) => <option key={y} value={y}>{y}년</option>)}
                  </select>
                </>
              )}
            </>
          )}
        </div>
        {floor && regFloor !== null && (
          <p className="small-notice">
            건축물대장 연면적 {m2(floor.totalM2)}
            {floor.parkingM2 > 0 ? ` − 옥내 주차장 ${m2(floor.parkingM2)} = ${m2(regFloor)}` : ' (대장에 주차장 면적이 없어 주차장이 포함됐을 수 있습니다)'}{' '}
            <button type="button" className="link" onClick={() => change({ floorAreaM2: regFloor, floorSource: 'registry' })}>이 값 쓰기</button>
            {floor.farM2 > 0 && (
              <> · 용적률 산정용 연면적 {m2(floor.farM2)}{' '}
                <button type="button" className="link" onClick={() => change({ floorAreaM2: floor.farM2, floorSource: 'registry' })}>이 값 쓰기</button>
              </>
            )}
            <br />대장은 필지 하나로 찾으므로 단지가 여러 필지면 실제보다 작을 수 있습니다. 제외한 동의 연면적도 들어 있습니다.
          </p>
        )}
        {!registry.loading && regFloor === null && <p className="small-notice">건축물대장에서 연면적을 찾지 못했습니다. 직접 넣어 주세요.</p>}
      </details>

      <details>
        <summary>계산식과 출처</summary>
        <p className="small-notice">
          용량 {kw(a.capacityKw)} = {m2(a.areaM2)} × 점유율 {energy.inputs.fillPct}% × {energy.wattPerM2.toFixed(1)} W/㎡{energy.inputs.tiltDeg > 0 ? ` ÷ cos ${energy.inputs.tiltDeg}°` : ''}. 하한 {kw(mo.capacityKw)}은 모듈 픽셀 면적에 점유율 없이 곱한 값입니다.
          {basis && <><br />생산량 = 용량 × {basis.pvYield.toLocaleString('en-US')} kWh/kW·yr × 보정계수 {energy.pvFactor ?? '자료 없음'}(태양광 고정식)</>}
          <br />예상 에너지사용량 = 연면적 × 단위 에너지사용량 {energy.unitUseKwh ?? ''}{energy.useFactor !== 1 ? ` × 용도별 보정계수 ${energy.useFactor}` : ''} × 지역계수
        </p>
        {basis && (
          <ul className="report__list small-notice">
            {basis.sources.map((s) => <li key={s.url}>{s.covers}: <a href={s.url} target="_blank" rel="noreferrer">{s.label}</a></li>)}
          </ul>
        )}
      </details>
      {energy.notes.map((n) => <p key={n} className="small-notice">{n}</p>)}
    </section>
  );
}

/** 용량·생산량·설치비율 표(분석 화면과 보고서가 함께 쓴다). */
export function EnergyTable({ energy }: { energy: EnergyView }) {
  const a = energy.array;
  const b = energy.module;
  return (
    <table className="ratio-table">
      <thead><tr><th>항목</th><th>어레이 외곽 기준</th><th>모듈 픽셀 기준(하한)</th></tr></thead>
      <tbody>
        <tr><td>추정 설치 용량</td><td><strong>{kw(a.capacityKw)}</strong></td><td>{kw(b.capacityKw)}</td></tr>
        <tr><td>신재생에너지 생산량(보정 후)</td><td>{prod(a.productionKwh)}</td><td>{prod(b.productionKwh)}</td></tr>
        <tr><td>예상 에너지사용량</td><td colSpan={2}>{energy.demandKwh === null ? '—' : kwh(energy.demandKwh)}</td></tr>
        <tr><td>신재생에너지 설치비율(태양광만)</td><td><strong>{pct2(a.ratio)}</strong></td><td>{pct2(b.ratio)}</td></tr>
        {energy.compare.map((c) => (
          <tr key={c.label}><td>(비교) {c.label}</td><td colSpan={2}>{c.rate === null ? '' : `${Number((c.rate * 100).toFixed(1))}% · `}{c.note}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

const prod = (v: number | null) => (v === null ? '계산 불가' : kwh(v));

function years(selected: number): number[] {
  const list = Array.from({ length: 11 }, (_, i) => 2020 + i);
  return list.includes(selected) ? list : [...list, selected];
}

/** 날짜 칸. 연도를 치는 중의 값(0201년 등)은 알리지 않는다. */
function DateInput({ id, value, onChange }: { id: string; value: string | null; onChange: (d: string | null) => void }) {
  const [text, setText] = useState(value ?? '');
  return (
    <input
      id={id}
      type="date"
      min="2000-01-01"
      max="2100-12-31"
      value={text}
      onChange={(e) => {
        const v = e.target.value;
        setText(v);
        if (v === '') { if (!e.target.validity.badInput) onChange(null); } else if (v >= '2000-01-01' && v <= '2100-12-31') onChange(v);
      }}
    />
  );
}

/** 숫자 칸. 범위 안의 숫자일 때만 알리고, 고치는 중의 빈 칸·범위 밖 값은 화면에만 둔다. */
function Num({ id, label, unit, value, min, max, onChange }: { id: string; label: string; unit: string; value: number | null; min: number; max: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  const [shown, setShown] = useState(value);
  // 바깥에서 값이 바뀌면(대장 값 넣기 등) 칸도 맞춘다.
  if (shown !== value) {
    setShown(value);
    if (value === null || Number(text) !== value) setText(value === null ? '' : String(value));
  }
  const n = Number(text);
  const bad = text.trim() === '' ? value !== null : !(Number.isFinite(n) && n >= min && n <= max);
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <span className="energy__num">
        <input
          id={id}
          type="number"
          min={min}
          max={max}
          step="any"
          value={text}
          aria-invalid={bad}
          onChange={(e) => {
            setText(e.target.value);
            const v = Number(e.target.value);
            if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= min && v <= max) onChange(v);
          }}
        />
        <span className="muted">{unit}</span>
        {bad && <span className="error small">{min.toLocaleString('en-US')}~{max.toLocaleString('en-US')} 사이로 넣어 주세요</span>}
      </span>
    </>
  );
}
