import type { DistrictSummary } from '../api';
import { m2 } from '../format';

const num = (v: number | null, unit = '') => (v && v > 0 ? `${v.toLocaleString('en-US')}${unit}` : '—');

/** 정비구역 DB의 구역 정보. */
export default function DistrictCard({ d }: { d: DistrictSummary }) {
  return (
    <div className="district-card">
      <strong>정비구역: {d.gu} {d.name}</strong> <span className="small">({d.id})</span>
      <table><tbody>
        <tr><td>사업유형</td><td>{d.bizType || '—'}{d.owner ? ` · ${d.owner}` : ''}</td></tr>
        <tr><td>진행단계</td><td>{d.stage || '—'}</td></tr>
        <tr><td>구역 면적</td><td>{d.areaM2 ? m2(d.areaM2) : '—'}</td></tr>
        <tr><td>대표지번</td><td>{d.lotAddress || '—'}</td></tr>
        <tr><td>계획 세대수</td><td>{num(d.householdsPlanned, '세대')}</td></tr>
        <tr><td>계획 층수 · 용적률</td><td>{num(d.planFloorsAbove, '층')} · {num(d.planFarPct, '%')}</td></tr>
        <tr><td>시공사</td><td>{d.contractors || '—'}</td></tr>
      </tbody></table>
      <p className="small">출처: 정비구역 DB(서울시 공개 원천 등). 참고자료이며 법적 효력이 없습니다.</p>
    </div>
  );
}
