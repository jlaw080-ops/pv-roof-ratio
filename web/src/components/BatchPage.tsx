import { useEffect, useRef, useState } from 'react';
import { ApiError, batchXlsxUrl, createAnalysis, geocode, getAnalysis, getBatch, getBuildings, getRegistry, saveBatchItem } from '../api';
import { FLAG_LABELS, refreshFromView, runOne, type Batch, type BatchItem } from '../batch';
import { m2, pct } from '../format';
import { analysisHash } from '../route';
import BatchAnalysisView from './BatchAnalysisView';

const UNKNOWN_ERROR = '알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : UNKNOWN_ERROR);
/** 동시에 분석하는 단지 수. 서버와 브이월드에 부담을 주지 않게 작게 둔다. */
const WORKERS = 2;
const DEPS = { geocode, getBuildings, createAnalysis, registry: getRegistry };

type Filter = 'all' | 'review' | 'failed' | 'pending';

export default function BatchPage({ id }: { id: string }) {
  const [batch, setBatch] = useState<Batch | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [active, setActive] = useState<number[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [tab, setTab] = useState<'list' | 'analysis'>('list');
  const batchRef = useRef<Batch | null>(null);
  const stopRef = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    getBatch(id).then(
      (b) => { if (alive.current) { batchRef.current = b; setBatch(b); } },
      (e: unknown) => { if (alive.current) setLoadError(messageOf(e)); },
    );
    return () => { alive.current = false; stopRef.current = true; };
  }, [id]);

  function setItem(i: number, item: BatchItem) {
    const b = batchRef.current;
    if (!b) return;
    const next = { ...b, items: b.items.map((x, j) => (j === i ? item : x)) };
    batchRef.current = next;
    if (alive.current) setBatch(next);
  }

  async function save(i: number, item: BatchItem) {
    setItem(i, item);
    try {
      await saveBatchItem(id, i, item);
    } catch (e) {
      if (alive.current) setSaveError(`결과를 저장하지 못했습니다: ${messageOf(e)}`);
    }
  }

  /** 확인 표시할 때 분석 화면에서 고친 결과(찾을 범위·그리기·지우기)를 다시 읽어 비율을 새로 적는다. */
  async function markReviewed(i: number, x: BatchItem, reviewed: boolean) {
    let next: BatchItem = { ...x, reviewed };
    if (reviewed && x.analysisId) {
      try {
        next = { ...refreshFromView(x, await getAnalysis(x.analysisId)), reviewed };
      } catch {
        // 못 읽어도 확인 표시는 남긴다
      }
    }
    await save(i, next);
  }

  async function start() {
    if (running || !batchRef.current) return;
    stopRef.current = false;
    setSaveError(null);
    setRunning(true);
    const taken = new Set<number>();
    const next = () => batchRef.current!.items.findIndex((x, i) => x.status === 'pending' && !taken.has(i));
    const worker = async () => {
      for (;;) {
        if (stopRef.current) return;
        const i = next();
        if (i < 0) return;
        taken.add(i);
        if (alive.current) setActive((a) => [...a, i]);
        const out = await runOne(batchRef.current!.items[i], DEPS);
        await save(i, out);
        if (alive.current) setActive((a) => a.filter((x) => x !== i));
      }
    };
    await Promise.all(Array.from({ length: WORKERS }, worker));
    if (alive.current) setRunning(false);
  }

  async function retryFailed() {
    const b = batchRef.current;
    if (!b || running) return;
    for (let i = 0; i < b.items.length; i++) {
      if (b.items[i].status === 'failed') await save(i, { ...b.items[i], status: 'pending' });
    }
  }

  if (loadError) return <div className="placeholder"><p className="error">{loadError}</p></div>;
  if (!batch) return <div className="placeholder"><p>목록을 불러오는 중입니다</p></div>;

  const items = batch.items;
  const done = items.filter((x) => x.status === 'done').length;
  const failed = items.filter((x) => x.status === 'failed').length;
  const pending = items.length - done - failed;
  const needsReview = (x: BatchItem) => x.status === 'done' && !x.reviewed && (x.flags?.length ?? 0) > 0;
  const reviewCount = items.filter(needsReview).length;
  const shown = items
    .map((x, i) => ({ x, i }))
    .filter(({ x }) =>
      filter === 'all' ? true : filter === 'review' ? needsReview(x) : filter === 'failed' ? x.status === 'failed' : x.status === 'pending');

  return (
    <div className="report-scroll">
      <div className="history batch">
        <p><a href="#/batches">← 일괄 분석 목록</a></p>
        <h2>{batch.name}</h2>
        <div className="toolbar tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'list'} className={tab === 'list' ? 'secondary active' : 'secondary'} onClick={() => setTab('list')}>단지 목록</button>
          <button type="button" role="tab" aria-selected={tab === 'analysis'} className={tab === 'analysis' ? 'secondary active' : 'secondary'} onClick={() => setTab('analysis')}>결과 분석</button>
        </div>
        {saveError && tab === 'analysis' && <p className="error">{saveError}</p>}
        {tab === 'analysis' && <BatchAnalysisView id={id} items={items} busy={running} save={save} />}
        {tab === 'list' && <>
        <div className="toolbar">
          {!running && pending > 0 && (
            <button type="button" className="primary" onClick={() => void start()}>
              {done + failed > 0 ? `이어서 분석 (남은 ${pending}곳)` : `일괄 분석 시작 (${pending}곳)`}
            </button>
          )}
          {running && <button type="button" className="secondary" onClick={() => { stopRef.current = true; }}>멈추기(진행 중인 단지는 마침)</button>}
          {!running && failed > 0 && <button type="button" className="secondary" onClick={() => void retryFailed()}>실패한 단지 다시 대기로</button>}
          <span className="toolbar__spacer" />
          <a className="button-link" href={batchXlsxUrl(id)} download>엑셀</a>
        </div>
        <p>
          완료 {done} · 실패 {failed} · 대기 {pending} / 전체 {items.length}
          {reviewCount > 0 && <> · <strong>검토 필요 {reviewCount}</strong></>}
          {running && <span className="progress"> 분석 중… 이 창을 열어 두세요(닫으면 멈추고, 다시 열어 이어서 할 수 있습니다).</span>}
        </p>
        <p className="small-notice">
          자동 결과입니다. 단지 이름을 눌러 분석 화면에서 동 선택·윤곽·오인식·누락을 확인하고 ‘확인’에 표시하세요. 윤곽이 어긋난 단지는 카카오 지도에서 ‘태양광 찾을 범위 지정’으로 범위를 그리면 되고, ‘확인’을 누를 때 고친 결과가 목록에 다시 반영됩니다.
          최근 준공 단지는 항공영상이 준공 전에 찍혔을 수 있어 비율이 낮게 나올 수 있습니다.
        </p>
        {saveError && <p className="error">{saveError}</p>}
        <div className="toolbar">
          {(['all', 'review', 'failed', 'pending'] as const).map((f) => (
            <button key={f} type="button" className={filter === f ? 'secondary active' : 'secondary'} onClick={() => setFilter(f)}>
              {f === 'all' ? '전체' : f === 'review' ? `검토 필요 (${reviewCount})` : f === 'failed' ? `실패 (${failed})` : `대기 (${pending})`}
            </button>
          ))}
        </div>
        <div className="table-wrap">
          <table className="results-table">
            <thead>
              <tr><th>#</th><th>단지</th><th>준공일</th><th>상태</th><th>대표 비율</th><th>어레이 비율(윤곽)</th><th>분모 합 / 대장 / 목록 건축면적</th><th>검토 필요</th><th>확인</th></tr>
            </thead>
            <tbody>
              {shown.map(({ x, i }) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>
                    {x.analysisId ? <a href={analysisHash(x.analysisId)} target="_blank" rel="noreferrer">{x.name}</a> : x.name}
                    <div className="muted small">{x.address}</div>
                  </td>
                  <td>{x.completionDate ?? '—'}</td>
                  <td>
                    {active.includes(i) ? <span className="progress">분석 중</span>
                      : x.status === 'done' ? '완료' : x.status === 'failed' ? <span className="error">실패</span> : '대기'}
                    {x.error && <div className="muted small">{x.error}</div>}
                  </td>
                  <td title={x.refSource === 'list' ? '분모: 목록 건축면적' : x.refSource === 'registry' ? '분모: 건축물대장' : x.refSource === 'outline' ? '분모: 윤곽 면적' : ''}>
                    {x.status === 'done' ? <>{pct(x.ratioRef ?? null)}<span className="small"> {x.refSource === 'list' ? '목록' : x.refSource === 'registry' ? '대장' : x.refSource === 'outline' ? '윤곽' : ''}</span></> : '—'}
                  </td>
                  <td>{x.status === 'done' ? pct(x.ratioArray ?? null) : '—'}</td>
                  <td>
                    {x.denominatorM2 !== undefined ? m2(x.denominatorM2) : '—'} / {x.regAreaM2 ? m2(x.regAreaM2) : x.regError ? '조회 실패' : '—'} / {x.listedAreaM2 !== null ? m2(x.listedAreaM2) : '—'}
                    {x.buildingCount !== undefined && <div className="muted small">{x.buildingCount}개 동</div>}
                  </td>
                  <td>{(x.flags ?? []).map((f) => <span key={f} className="badge badge--warn">{FLAG_LABELS[f] ?? f}</span>)}</td>
                  <td>
                    {x.status === 'done' && (
                      <input
                        type="checkbox"
                        aria-label={`${x.name} 확인`}
                        checked={x.reviewed === true}
                        onChange={(e) => void markReviewed(i, x, e.target.checked)}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>}
      </div>
    </div>
  );
}
