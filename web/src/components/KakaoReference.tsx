import { useEffect, useRef, useState } from 'react';
import { imageCenterLonLat, ringBounds } from '../geoRef';
import { loadKakao } from '../kakao';
import type { AnalysisView } from '../types';

const TITLE = '카카오 위성지도 (참고용)';
const NOTE = '참고용 화면입니다. 분석에는 브이월드 영상만 사용하며, 촬영 시점과 보정 방식이 달라 위치가 조금 다를 수 있습니다.';
const LOAD_FAIL = '카카오 지도를 불러오지 못했습니다.';

// 카카오 영상은 화면에 보여 주기만 한다. 캔버스로 옮기거나 읽거나 분석하지 않는다.
const RING_STYLE: kakao.maps.PolygonOptions = {
  strokeWeight: 1.5, strokeColor: '#ffd400', strokeOpacity: 1, fillOpacity: 0,
};

type RefView = Pick<AnalysisView, 'geo' | 'buildings'>;

export default function KakaoReference({ view }: { view: RefView }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="kakao-ref no-print">
      <div className="kakao-ref__head">
        <h3 className="kakao-ref__title">{TITLE}</h3>
        <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? '카카오 위성지도 닫기' : '카카오 위성지도 보기'}
        </button>
      </div>
      {open && <KakaoReferenceMap view={view} />}
    </section>
  );
}

/** 패널을 열 때만 만들어지고, 닫거나 페이지를 떠나면 지도와 윤곽을 정리한다. */
function KakaoReferenceMap({ view }: { view: RefView }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  // 재계산 응답마다 view 객체가 바뀌므로, 위치와 윤곽이 실제로 달라질 때만 지도를 다시 만든다.
  const key = JSON.stringify([view.geo, view.buildings.map((b) => b.ring)]);
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  });

  useEffect(() => {
    const { geo, buildings } = viewRef.current;
    let cancelled = false;
    let map: kakao.maps.Map | null = null;
    const overlays: kakao.maps.Polygon[] = [];
    loadKakao()
      .then((k) => {
        if (cancelled || !containerRef.current) return;
        const [lon, lat] = imageCenterLonLat(geo);
        map = new k.maps.Map(containerRef.current, {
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
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      for (const p of overlays) p.setMap(null);
      overlays.length = 0;
      map = null;
    };
  }, [key]);

  if (failed) return <p className="error">{LOAD_FAIL}</p>;
  return (
    <>
      <div className="kakao-ref__map">
        <div ref={containerRef} className="kakao-map__canvas" />
      </div>
      <p className="small-notice">{NOTE}</p>
    </>
  );
}
