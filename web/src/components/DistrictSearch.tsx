import { useState, type FormEvent } from 'react';
import { ApiError, searchDistricts, type DistrictSummary } from '../api';
import { m2 } from '../format';

interface Props {
  onPick: (d: DistrictSummary) => void;
  busy: boolean;
}

/** 정비구역 이름으로 찾아 고른다. 고르면 그 경계 안의 동을 자동으로 선택한다. */
export default function DistrictSearch({ onPick, busy }: Props) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<DistrictSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = q.trim();
    if (!t) return;
    setLoading(true);
    setErr(null);
    try {
      setList(await searchDistricts(t));
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : '정비구역을 찾지 못했습니다.');
      setList(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="address-search" onSubmit={submit}>
      <div className="address-search__row">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="정비구역 이름 (예: 수색13구역, 은평구 증산)" aria-label="정비구역" />
        <button type="submit" disabled={loading || q.trim() === ''}>{loading ? '찾는 중…' : '구역 찾기'}</button>
      </div>
      {err && <p className="error">{err}</p>}
      {list && list.length === 0 && <p className="muted">맞는 정비구역이 없습니다.</p>}
      {list && list.length > 0 && (
        <ul className="district-list">
          {list.map((d) => (
            <li key={d.id}>
              <button type="button" className="link" disabled={busy || d.hasBoundary === false} onClick={() => onPick(d)}
                title={d.hasBoundary === false ? '경계 정보가 없어 자동 선택을 할 수 없습니다' : ''}>
                {d.gu} {d.name}
              </button>
              <span className="small"> {d.stage}{d.areaM2 ? ` · ${m2(d.areaM2)}` : ''}{d.hasBoundary === false ? ' · 경계 없음' : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
