import { useMemo, useRef, useState } from 'react';
import { ApiError, createAnalysis, geocode, getBuildings, getDistrictBuildings, type District, type DistrictSummary } from '../api';
import { DISCLAIMER, IMAGERY_NOTICE } from '../notices';
import { analysisHash } from '../route';
import { addManual, toggle } from '../selection';
import type { Building, LonLat } from '../types';
import AddressSearch from './AddressSearch';
import BuildingList from './BuildingList';
import DistrictCard from './DistrictCard';
import DistrictSearch from './DistrictSearch';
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
  const [picking, setPicking] = useState(false);
  const [hideUnselected, setHideUnselected] = useState(false);
  const [showDemolished, setShowDemolished] = useState(false);
  // 철거 추정 윤곽은 기본으로 숨긴다(선택한 것은 남긴다).
  const visible = useMemo(
    () => (showDemolished ? buildings : buildings.filter((b) => !b.likelyDemolished || selectedIds.includes(b.id))),
    // 선택이 바뀔 때마다 지도를 다시 그리지 않도록 숨김 대상만 따진다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buildings, showDemolished],
  );
  const demolishedCount = buildings.filter((b) => b.likelyDemolished).length;
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreNote, setMoreNote] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const searchSeq = useRef(0);
  const [district, setDistrict] = useState<District | null>(null);

  /** 정비구역을 고르면 그 경계 안의 동을 불러와 선택한다. 분석 주소에 구역 id를 붙여 결과 화면에서 다시 찾는다. */
  async function pickDistrict(d: DistrictSummary) {
    const seq = ++searchSeq.current;
    setSearching(true);
    setSearchError(null);
    setRunError(null);
    try {
      const res = await getDistrictBuildings(d.id);
      if (seq !== searchSeq.current) return;
      const c = res.district.center;
      if (c) setCenter({ lon: c[0], lat: c[1] });
      setDistrict(res.district);
      setAddress(`${d.gu} ${d.name} [${d.id}]`);
      setAddressName(`정비구역 ${d.gu} ${d.name}`);
      setBuildings(res.buildings);
      setSelectedIds(res.defaultSelectedIds.filter((id) => res.buildings.some((b) => b.id === id)));
      setSearched(true);
    } catch (e) {
      if (seq === searchSeq.current) setSearchError(messageOf(e));
    } finally {
      if (seq === searchSeq.current) setSearching(false);
    }
  }

  async function search(query: string) {
    const seq = ++searchSeq.current;
    setSearching(true);
    setSearchError(null);
    setRunError(null);
    try {
      const hit = await geocode(query);
      if (seq !== searchSeq.current) return;
      setDistrict(null);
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

  /** 누른 자리 주변의 브이월드 건물을 더 불러와 목록에 합친다. 그 자리 필지의 동은 바로 선택한다. */
  async function loadMore(lon: number, lat: number) {
    setPicking(false);
    setMoreBusy(true);
    setMoreNote(null);
    try {
      const res = await getBuildings(lon, lat);
      const have = new Set(buildings.map((b) => b.id));
      const added = res.buildings.filter((b) => !have.has(b.id));
      const pick = res.defaultSelectedIds.filter((id) => added.some((b) => b.id === id));
      setBuildings((bs) => [...bs, ...added.filter((b) => !bs.some((x) => x.id === b.id))]);
      setSelectedIds((s) => [...s, ...pick.filter((id) => !s.includes(id))]);
      setMoreNote(
        added.length === 0
          ? '그 자리에서 새로 찾은 건물이 없습니다. 브이월드 건물 정보에 아직 없는 동이면 [직접 그리기]로 윤곽을 그려 주세요.'
          : `건물 ${added.length}개를 더 불러왔고, 그중 ${pick.length}개를 선택했습니다. 나머지는 지도에서 눌러 고르세요.`,
      );
    } catch (e) {
      setMoreNote(messageOf(e));
    } finally {
      setMoreBusy(false);
    }
  }

  async function run() {
    if (selectedIds.length === 0 || running) return;
    setRunning(true);
    setRunError(null);
    try {
      const chosen = buildings.filter((b) => selectedIds.includes(b.id));
      const view = await createAnalysis(address, chosen);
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
          buildings={visible}
          selectedIds={selectedIds}
          onToggle={onToggle}
          drawing={drawing}
          onDrawn={onDrawn}
          picking={picking}
          hideUnselected={hideUnselected}
          onPicked={(lon, lat) => void loadMore(lon, lat)}
          outlines={district?.rings}
        />
        <p className="small-notice">{IMAGERY_NOTICE}</p>
      </section>
      <aside className="workspace__side">
        <AddressSearch onSearch={search} busy={searching} error={searchError} />
        <DistrictSearch onPick={(d) => void pickDistrict(d)} busy={searching} />
        {district && <DistrictCard d={district} />}
        {district && <p className="muted">파란 선이 구역 경계입니다. 경계 안에 가운데가 있는 동을 자동으로 선택했습니다. 빠지거나 더 들어간 동은 지도에서 눌러 고치세요.</p>}
        {addressName && <p className="muted">검색 위치: {addressName}</p>}
        <div className="side-header">
          <h2>건물 선택 {buildings.length > 0 && <span className="muted">({selectedIds.length}/{buildings.length})</span>}</h2>
          <div>
            <button type="button" className={picking ? 'secondary active' : 'secondary'} disabled={!searched || moreBusy || drawing}
              onClick={() => { setPicking((p) => !p); setMoreNote(null); }}>
              {picking ? '불러오기 취소' : moreBusy ? '불러오는 중…' : '건물 더 불러오기'}
            </button>{' '}
            <button type="button" className={drawing ? 'secondary active' : 'secondary'} disabled={picking} onClick={() => setDrawing((d) => !d)}>
              {drawing ? '그리기 취소' : '직접 그리기'}
            </button>
          </div>
        </div>
        {searched && (
          <label className="muted">
            <input type="checkbox" checked={hideUnselected} onChange={(e) => setHideUnselected(e.target.checked)} />{' '}
            선택 안 한 건물(흰 윤곽) 숨기기
          </label>
        )}
        {searched && demolishedCount > 0 && (
          <label className="muted">
            <input type="checkbox" checked={showDemolished} onChange={(e) => setShowDemolished(e.target.checked)} />{' '}
            철거된 옛 건물로 보이는 윤곽 {demolishedCount}개 보기(최신 도로명주소 건물에 없는 것)
          </label>
        )}
        {picking && <p className="muted">빠진 동이 있는 자리를 지도에서 누르세요. 그 주변(약 300m)과 그 자리 필지의 브이월드 건물을 더 불러옵니다.</p>}
        {moreNote && <p className="muted" role="status">{moreNote}</p>}
        {drawing && <p className="muted">지도에서 건물 모서리를 차례로 누르고, 마지막 점에서 오른쪽 버튼을 눌러 마칩니다.</p>}
        <BuildingList buildings={visible} selectedIds={selectedIds} onToggle={onToggle} searched={searched} />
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
