import { useEffect, useRef, useState } from 'react';
import { flattenOutlines, imageCenterLonLat, ringBounds } from '../geoRef';
import { loadKakao } from '../kakao';
import type { AnalysisView, LonLat, ManualArray } from '../types';

const TITLE = '카카오 위성지도 (참고용)';
const NOTE = '참고용 화면입니다. 분석에는 브이월드 영상만 사용하며, 촬영 시점과 보정 방식이 달라 위치가 조금 다를 수 있습니다.';
const PV_NOTE = '빨간 테두리는 브이월드 영상에서 판정한 태양광 어레이를 바닥 윤곽 자리로 옮겨 그린 것입니다. 카카오 사진과 비교해 빠지거나 잘못 잡힌 곳을 눈으로 확인하는 데만 쓰세요.';
const PV_OLD = '이 기록에는 태양광 테두리가 저장되어 있지 않습니다. 민감도나 윤곽을 한 번 조정하면 다시 계산되어 표시됩니다.';
const LOAD_FAIL = '카카오 지도를 불러오지 못했습니다.';
const DRAW_HELP = '지도를 클릭해 어레이 꼭짓점을 찍고, 마지막 점에서 오른쪽 클릭(또는 처음 점 클릭)으로 닫습니다. 확대해서 그리면 더 정확합니다. 파란 도형을 클릭하면 지울 수 있습니다.';
const MANUAL_NOTE = '파란 도형은 카카오 위성지도를 보고 직접 그린 어레이입니다. 그 동의 어레이 외곽 면적에 더해지고(자동 판정과 겹친 곳은 한 번만), 모듈 픽셀 기준에는 더하지 않습니다. 보고서에 출처를 따로 표시합니다.';
const CONFIRM_REMOVE = '이 직접 그린 어레이를 지울까요?';

// 카카오 영상은 화면에 보여 주기만 한다. 캔버스로 옮기거나 읽거나 분석하지 않는다.
// 그 위에는 우리 데이터(건물 윤곽, 브이월드 영상으로 판정한 태양광 테두리)만 얹는다.
const RING_STYLE: kakao.maps.PolygonOptions = {
  strokeWeight: 1.5, strokeColor: '#ffd400', strokeOpacity: 1, fillOpacity: 0,
};
const PV_STYLE: kakao.maps.PolygonOptions = {
  strokeWeight: 2, strokeColor: '#ff2d2d', strokeOpacity: 1, fillColor: '#ff2d2d', fillOpacity: 0.15,
};
const MANUAL_STYLE: kakao.maps.PolygonOptions = {
  strokeWeight: 2, strokeColor: '#1e7bff', strokeOpacity: 1, fillColor: '#1e7bff', fillOpacity: 0.3, zIndex: 3,
};
const MANUAL_OUTSIDE_STYLE: kakao.maps.PolygonOptions = {
  ...MANUAL_STYLE, strokeStyle: 'dash', strokeColor: '#7a8aa0', fillColor: '#7a8aa0',
};

type RefView = Pick<AnalysisView, 'geo' | 'buildings' | 'pvOutlines' | 'totals' | 'manualAssignedIds'>;

/** 직접 그리기를 쓰지 않는 화면(보고서 등)에서는 manual을 넘기지 않는다. */
interface ManualProps {
  arrays: ManualArray[];
  onAdd: (ring: LonLat[]) => void;
  onRemove: (index: number) => void;
}

export default function KakaoReference({ view, manual }: { view: RefView; manual?: ManualProps }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="kakao-ref no-print">
      <div className="kakao-ref__head">
        <h3 className="kakao-ref__title">{TITLE}</h3>
        <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? '카카오 위성지도 닫기' : '카카오 위성지도 보기'}
        </button>
      </div>
      {open && <KakaoReferenceMap view={view} manual={manual} />}
    </section>
  );
}

/** 패널을 열 때만 만들어지고, 닫거나 페이지를 떠나면 지도와 윤곽을 정리한다. */
function KakaoReferenceMap({ view, manual }: { view: RefView; manual?: ManualProps }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<kakao.maps.Map | null>(null);
  const managerRef = useRef<kakao.maps.drawing.DrawingManager | null>(null);
  const [drawing, setDrawing] = useState(false);
  // 지도 이벤트 처리기 안에서도 최신 함수를 부르도록 ref에 둔다.
  const manualRef = useRef(manual);
  useEffect(() => {
    manualRef.current = manual;
  });
  const manualArrays = manual?.arrays ?? [];
  const assigned = view.manualAssignedIds ?? [];
  const manualKey = JSON.stringify([manualArrays, assigned]);
  const outsideCount = manualArrays.filter((_, i) => assigned[i] === null).length;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [showPv, setShowPv] = useState(true);
  // 재계산 응답마다 view 객체가 바뀌므로, 위치와 윤곽이 실제로 달라질 때만 지도를 다시 만든다.
  const key = JSON.stringify([view.geo, view.buildings.map((b) => b.ring)]);
  const pvRings = flattenOutlines(view.pvOutlines);
  // 태양광 테두리는 민감도·윤곽 조정마다 바뀐다. 지도는 그대로 두고 테두리만 다시 그린다.
  const pvKey = showPv ? JSON.stringify(pvRings) : '';
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  });

  useEffect(() => {
    const { geo, buildings } = viewRef.current;
    let cancelled = false;
    const overlays: kakao.maps.Polygon[] = [];
    loadKakao()
      .then((k) => {
        if (cancelled || !containerRef.current) return;
        const [lon, lat] = imageCenterLonLat(geo);
        const map = new k.maps.Map(containerRef.current, {
          center: new k.maps.LatLng(lat, lon),
          level: 3,
          mapTypeId: k.maps.MapTypeId.SKYVIEW,
        });
        const b = ringBounds(buildings.map((x) => x.ring));
        if (b) {
          const bounds = new k.maps.LatLngBounds();
          bounds.extend(new k.maps.LatLng(b.minLat, b.minLon));
          bounds.extend(new k.maps.LatLng(b.maxLat, b.maxLon));
          map.setBounds(bounds);
        }
        // 영상 좌표 이동(ringPx)은 카카오 지도와 무관하므로 원래 경위도 윤곽을 그린다.
        for (const bld of buildings) {
          overlays.push(new k.maps.Polygon({
            map,
            path: bld.ring.map(([x, y]) => new k.maps.LatLng(y, x)),
            ...RING_STYLE,
          }));
        }
        // 직접 그리기 도구. 그린 도형은 바로 지우고, 상태에 더한 뒤 파란 도형으로 다시 그린다.
        const manager = new k.maps.drawing.DrawingManager({
          map,
          drawingMode: [k.maps.drawing.OverlayType.POLYGON],
          guideTooltip: ['draw', 'drag'],
          polygonOptions: { ...MANUAL_STYLE },
        });
        manager.addListener('drawend', (e) => {
          const ring: LonLat[] = e.target.getPath().map((p) => [p.getLng(), p.getLat()]);
          manager.remove(e.target);
          setDrawing(false);
          if (ring.length >= 3) manualRef.current?.onAdd(ring);
        });
        managerRef.current = manager;
        mapRef.current = map;
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      for (const p of overlays) p.setMap(null);
      overlays.length = 0;
      managerRef.current?.cancel();
      managerRef.current = null;
      mapRef.current = null;
      setReady(false);
      setDrawing(false);
    };
  }, [key]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const [arrays, ids] = JSON.parse(manualKey) as [ManualArray[], Array<string | null>];
    let cancelled = false;
    const overlays: kakao.maps.Polygon[] = [];
    loadKakao().then((k) => {
      if (cancelled) return;
      arrays.forEach((m, i) => {
        const poly = new k.maps.Polygon({
          map,
          path: m.ring.map(([x, y]) => new k.maps.LatLng(y, x)),
          ...(ids[i] === null ? MANUAL_OUTSIDE_STYLE : MANUAL_STYLE),
        });
        k.maps.event.addListener(poly, 'click', () => {
          if (window.confirm(CONFIRM_REMOVE)) manualRef.current?.onRemove(i);
        });
        overlays.push(poly);
      });
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      for (const p of overlays) p.setMap(null);
      overlays.length = 0;
    };
  }, [ready, manualKey]);

  function toggleDrawing() {
    const m = managerRef.current;
    if (!m) return;
    if (drawing) {
      m.cancel();
      setDrawing(false);
    } else {
      m.select(kakao.maps.drawing.OverlayType.POLYGON);
      setDrawing(true);
    }
  }

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !pvKey) return;
    const rings = flattenOutlines(viewRef.current.pvOutlines);
    let cancelled = false;
    const overlays: kakao.maps.Polygon[] = [];
    loadKakao().then((k) => {
      if (cancelled) return;
      for (const ring of rings) {
        overlays.push(new k.maps.Polygon({
          map,
          path: ring.map(([x, y]) => new k.maps.LatLng(y, x)),
          ...PV_STYLE,
        }));
      }
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      for (const p of overlays) p.setMap(null);
      overlays.length = 0;
    };
  }, [ready, pvKey]);

  if (failed) return <p className="error">{LOAD_FAIL}</p>;
  const missingPv = pvRings.length === 0 && view.totals.arrayAreaM2 > 0;
  return (
    <>
      <div className="kakao-ref__tools">
        <label className="kakao-ref__toggle">
          <input type="checkbox" checked={showPv} onChange={(e) => setShowPv(e.target.checked)} />
          판정한 태양광 어레이 겹쳐 보기 <span className="kakao-ref__swatch" aria-hidden="true" />
        </label>
        {manual && (
          <button type="button" className={drawing ? 'secondary active' : 'secondary'} aria-pressed={drawing} disabled={!ready} onClick={toggleDrawing}>
            {drawing ? '그리기 취소' : '어레이 직접 그리기'}
          </button>
        )}
        {manual && manualArrays.length > 0 && (
          <span className="kakao-ref__count">
            직접 그린 어레이 {manualArrays.length}개 <span className="kakao-ref__swatch kakao-ref__swatch--manual" aria-hidden="true" />
          </span>
        )}
      </div>
      {drawing && <p className="small-notice">{DRAW_HELP}</p>}
      <div className="kakao-ref__map">
        <div ref={containerRef} className="kakao-map__canvas" />
      </div>
      {showPv && <p className="small-notice">{missingPv ? PV_OLD : PV_NOTE}</p>}
      {manual && manualArrays.length > 0 && <p className="small-notice">{MANUAL_NOTE}</p>}
      {outsideCount > 0 && (
        <p className="small-notice warn-notice">
          직접 그린 어레이 중 {outsideCount}개는 어느 동 윤곽에도 들지 않아(회색 점선) 계산에 넣지 않았습니다. 해당 동 윤곽 안에 다시 그려 주세요.
        </p>
      )}
      <p className="small-notice">{NOTE}</p>
    </>
  );
}
