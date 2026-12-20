import { useEffect, useState } from 'react';
import { ApiError, listAnalyses } from '../api';
import { pct, seoulDate } from '../format';
import { analysisHash } from '../route';
import type { AnalysisSummary } from '../types';

const LOADING_MESSAGE = '이력을 불러오는 중입니다';
const EMPTY_MESSAGE = '아직 분석 기록이 없습니다.';
const UNKNOWN_ERROR = '알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';

export default function HistoryList() {
  const [items, setItems] = useState<AnalysisSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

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
        <table className="results-table history-table">
          <thead>
            <tr><th>주소</th><th>분석일</th><th>어레이 외곽 비율</th></tr>
          </thead>
          <tbody>
            {items.map((a) => {
              const href = analysisHash(a.id);
              return (
                // 행 어디를 눌러도 열린다. 키보드는 주소 칸의 링크로(Tab → Enter).
                <tr key={a.id} className="history-row" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) return; window.location.hash = href; }}>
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
