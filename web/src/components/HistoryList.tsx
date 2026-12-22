import { useEffect, useState } from 'react';
import { ApiError, deleteAnalysis, listAnalyses } from '../api';
import { pct, seoulDate } from '../format';
import { analysisHash } from '../route';
import type { AnalysisSummary } from '../types';

const LOADING_MESSAGE = '이력을 불러오는 중입니다';
const EMPTY_MESSAGE = '아직 분석 기록이 없습니다.';
const UNKNOWN_ERROR = '알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';

export default function HistoryList() {
  const [items, setItems] = useState<AnalysisSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function removeChecked() {
    if (checked.length === 0 || deleting) return;
    if (!window.confirm(`선택한 분석 ${checked.length}건을 지울까요? 저장된 영상과 조정 내용도 함께 지워지며 되돌릴 수 없습니다.`)) return;
    setDeleting(true);
    setDeleteError(null);
    const gone: string[] = [];
    let failed = 0;
    for (const id of checked) {
      try {
        await deleteAnalysis(id);
        gone.push(id);
      } catch (e) {
        // 이미 지워진 기록(404)은 지운 것으로 본다.
        if (e instanceof ApiError && e.status === 404) gone.push(id);
        else failed++;
      }
    }
    setItems((list) => list?.filter((a) => !gone.includes(a.id)) ?? null);
    setChecked((c) => c.filter((id) => !gone.includes(id)));
    if (failed > 0) setDeleteError(`${failed}건을 지우지 못했습니다. 잠시 후 다시 시도해 주세요.`);
    setDeleting(false);
  }

  useEffect(() => {
    let alive = true;
    listAnalyses().then(
      (list) => { if (alive) setItems(list); },
      (e: unknown) => { if (alive) setError(e instanceof ApiError ? e.message : UNKNOWN_ERROR); },
    );
    return () => { alive = false; };
  }, []);

  if (error) return <div className="placeholder"><p className="error">{error}</p></div>;
  if (!items) return <div className="placeholder"><p>{LOADING_MESSAGE}</p></div>;
  if (items.length === 0) return <div className="placeholder"><p>{EMPTY_MESSAGE}</p></div>;

  // 서버가 준 순서 그대로 나열한다.
  return (
    <div className="report-scroll">
      <div className="history">
        <h2>분석 이력</h2>
        <div className="history-tools">
          <button type="button" className="danger" disabled={checked.length === 0 || deleting} onClick={() => void removeChecked()}>
            {deleting ? '지우는 중…' : `선택 삭제${checked.length > 0 ? ` (${checked.length})` : ''}`}
          </button>
          {deleteError && <span className="error" role="alert">{deleteError}</span>}
        </div>
        <table className="results-table history-table">
          <thead>
            <tr>
              <th className="history-check">
                <input type="checkbox" aria-label="모두 선택"
                  checked={items.length > 0 && checked.length === items.length}
                  onChange={(e) => setChecked(e.target.checked ? items.map((a) => a.id) : [])} />
              </th>
              <th>주소</th><th>분석일</th><th>어레이 외곽 비율</th></tr>
          </thead>
          <tbody>
            {items.map((a) => {
              const href = analysisHash(a.id);
              return (
                // 행 어디를 눌러도 열린다. 키보드는 주소 칸의 링크로(Tab → Enter).
                <tr key={a.id} className="history-row" onClick={(e) => { if ((e.target as HTMLElement).closest('a, input')) return; window.location.hash = href; }}>
                  <td className="history-check">
                    <input type="checkbox" aria-label={`${a.address} 선택`} checked={checked.includes(a.id)}
                      onChange={() => setChecked((c) => (c.includes(a.id) ? c.filter((x) => x !== a.id) : [...c, a.id]))} />
                  </td>
                  <td><a href={href}>{a.address}</a></td>
                  <td>{seoulDate(a.createdAt)}</td>
                  <td>{pct(a.ratioArray)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
