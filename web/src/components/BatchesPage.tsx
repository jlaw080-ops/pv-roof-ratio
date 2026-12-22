import { useEffect, useState } from 'react';
import { ApiError, createBatch, deleteBatch, listBatches } from '../api';
import { itemsFromCsv, type BatchItem, type BatchSummary } from '../batch';
import { seoulDate } from '../format';
import { batchHash } from '../route';

const UNKNOWN_ERROR = '알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : UNKNOWN_ERROR);

/** 일괄 분석: 목록 CSV 올리기와 지난 목록. */
export default function BatchesPage() {
  const [list, setList] = useState<BatchSummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [items, setItems] = useState<BatchItem[] | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [fileError, setFileError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    listBatches().then(
      (l) => { if (alive) setList(l); },
      (e: unknown) => { if (alive) setListError(messageOf(e)); },
    );
    return () => { alive = false; };
  }, []);

  async function removeBatch(id: string, name: string) {
    if (!window.confirm(`목록 ‘${name}’을 지울까요? 되돌릴 수 없습니다. (단지별 분석 기록은 ‘분석 이력’에 남습니다.)`)) return;
    try {
      await deleteBatch(id);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) {
        setListError(messageOf(e));
        return;
      }
    }
    setList((l) => l?.filter((b) => b.id !== id) ?? null);
  }

  async function onFile(file: File | undefined) {
    setFileError(null);
    setItems(null);
    if (!file) return;
    const text = await file.text();
    const res = itemsFromCsv(text);
    if (res.items.length === 0) {
      setFileError('목록을 읽지 못했습니다. 머리줄에 ‘주소’ 열이 있는 CSV(UTF-8)인지 확인해 주세요.');
      return;
    }
    setItems(res.items);
    setSkipped(res.skipped);
    if (!name) setName(file.name.replace(/\.csv$/i, ''));
  }

  async function onCreate() {
    if (!items || saving) return;
    setSaving(true);
    setFileError(null);
    try {
      const b = await createBatch(name.trim() || '일괄 분석', items);
      window.location.hash = batchHash(b.id);
    } catch (e) {
      setFileError(messageOf(e));
    } finally {
      setSaving(false);
    }
  }

  const precise = items?.filter((x) => x.coordPrecise).length ?? 0;
  return (
    <div className="report-scroll">
      <div className="history batch">
        <h2>일괄 분석</h2>
        <section className="batch__upload">
          <h3>목록 올리기</h3>
          <p className="muted">
            단지 목록 CSV(UTF-8)를 올리면 단지마다 좌표 확인 → 건물 불러오기 → 기본 선택 → 자동 분석을 차례로 합니다.
            필요한 열: 주소(필수), 단지명 또는 구역·조합, 위도·경도·좌표 정밀도, 건축면적(㎡), 준공일, 세대수.
          </p>
          <input type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e.target.files?.[0])} />
          {items && (
            <>
              <p>
                {items.length}개 단지를 읽었습니다
                {skipped > 0 && ` (주소가 없는 ${skipped}줄은 뺌)`}. 단지 좌표 {precise}곳, 주소로 좌표를 다시 찾을 곳 {items.length - precise}곳.
              </p>
              <label className="batch__name">
                목록 이름 <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
              </label>
              <button type="button" className="primary" disabled={saving} onClick={() => void onCreate()}>목록 만들기</button>
            </>
          )}
          {fileError && <p className="error">{fileError}</p>}
        </section>

        <h3>지난 목록</h3>
        {listError && <p className="error">{listError}</p>}
        {list && list.length === 0 && <p className="muted">아직 일괄 분석 목록이 없습니다.</p>}
        {list && list.length > 0 && (
          <table className="results-table history-table">
            <thead><tr><th>목록</th><th>만든 날</th><th>진행</th><th /></tr></thead>
            <tbody>
              {list.map((b) => (
                <tr key={b.id} className="history-row" onClick={(e) => { if ((e.target as HTMLElement).closest('a, button')) return; window.location.hash = batchHash(b.id); }}>
                  <td><a href={batchHash(b.id)}>{b.name}</a></td>
                  <td>{seoulDate(b.createdAt)}</td>
                  <td>{b.done}/{b.total} 완료{b.failed > 0 && ` · 실패 ${b.failed}`}</td>
                  <td><button type="button" className="danger" onClick={() => void removeBatch(b.id, b.name)}>삭제</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
