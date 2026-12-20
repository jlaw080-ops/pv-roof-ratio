import { useRef, useState } from 'react';
import { ApiError, createAnalysis, geocode, getBuildings } from '../api';
import { DISCLAIMER, IMAGERY_NOTICE } from '../notices';
import { analysisHash } from '../route';
import { addManual, toggle } from '../selection';
import type { Building, LonLat } from '../types';
import AddressSearch from './AddressSearch';
import BuildingList from './BuildingList';
import KakaoMap from './KakaoMap';

const RUNNING_MESSAGE = '브이월드 영상을 받아 분석하는 중입니다';
const UNKNOWN_ERROR = '알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : UNKNOWN_ERROR);

export default function NewAnalysis() {
  const [address, setAddress] = useState('');
  const [center, setCenter] = useState<{ lon: number; lat: number } | null>(null);
  const [addressName, setAddressName] = useState<string | null>(null);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const searchSeq = useRef(0);

  async function search(query: string) {
    const seq = ++searchSeq.current;
    setSearching(true);
    setSearchError(null);
    setRunError(null);
    try {
      const hit = await geocode(query);
      if (seq !== searchSeq.current) return;
      setCenter({ lon: hit.lon, lat: hit.lat });
      setAddressName(hit.addressName);
      setAddress(query);
      setBuildings([]);
      setSelectedIds([]);
      setSearched(false);
      const res = await getBuildings(hit.lon, hit.lat);
      if (seq !== searchSeq.current) return;
      setBuildings(res.buildings);
      setSelectedIds(res.defaultSelectedIds.filter((id) => res.buildings.some((b) => b.id === id)));
      setSearched(true);
    } catch (e) {
      if (seq === searchSeq.current) setSearchError(messageOf(e));
    } finally {
      if (seq === searchSeq.current) setSearching(false);
    }
  }

  function onToggle(id: string) {
    setSelectedIds((s) => toggle(s, id));
  }

  function onDrawn(ring: LonLat[]) {
    setDrawing(false);
    const next = addManual(buildings, ring);
    setBuildings(next);
    setSelectedIds((s) => [...s, next[next.length - 1].id]);
  }

  async function run() {
    if (selectedIds.length === 0 || running) return;
    setRunning(true);
    setRunError(null);
    try {
      const chosen = buildings.filter((b) => selectedIds.includes(b.id));
      const view = await createAnalysis(address || addressName || '', chosen);
      window.location.hash = analysisHash(view.id);
    } catch (e) {
      setRunError(messageOf(e)); // 선택은 그대로 둔다.
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="workspace">
      <section className="workspace__map">
        <KakaoMap
          center={center}
          buildings={buildings}
          selectedIds={selectedIds}
          onToggle={onToggle}
          drawing={drawing}
          onDrawn={onDrawn}
        />
        <p className="small-notice">{IMAGERY_NOTICE}</p>
      </section>
      <aside className="workspace__side">
        <AddressSearch onSearch={search} busy={searching} error={searchError} />
        {addressName && <p className="muted">검색 위치: {addressName}</p>}
        <div className="side-header">
          <h2>건물 선택 {buildings.length > 0 && <span className="muted">({selectedIds.length}/{buildings.length})</span>}</h2>
          <button type="button" className={drawing ? 'secondary active' : 'secondary'} onClick={() => setDrawing((d) => !d)}>
            {drawing ? '그리기 취소' : '직접 그리기'}
          </button>
        </div>
        {drawing && <p className="muted">지도에서 건물 모서리를 차례로 누르고, 마지막 점에서 오른쪽 버튼을 눌러 마칩니다.</p>}
        <BuildingList buildings={buildings} selectedIds={selectedIds} onToggle={onToggle} searched={searched} />
        <div className="run-area">
          <button type="button" className="primary" disabled={selectedIds.length === 0 || running} onClick={run}>
            분석 실행
          </button>
          {running && <p className="progress" role="status">{RUNNING_MESSAGE}</p>}
          {runError && <p className="error" role="alert">{runError}</p>}
        </div>
        <p className="small-notice">{DISCLAIMER}</p>
      </aside>
    </div>
  );
}
