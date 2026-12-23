import { useEffect, useRef, useState } from 'react';
import { loadKakao } from '../kakao';
import type { Building, LonLat } from '../types';

interface Props {
  center: { lon: number; lat: number } | null;
  buildings: Building[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  drawing: boolean;
  onDrawn: (ring: LonLat[]) => void;
  /** 켜져 있으면 지도를 누른 자리를 onPicked로 알린다(건물 더 불러오기). */
  picking?: boolean;
  /** 켜면 선택하지 않은 건물 윤곽(옛 건물 등)을 지도에서 숨긴다. */
  hideUnselected?: boolean;
  onPicked?: (lon: number, lat: number) => void;
  /** 정비구역 경계 등 참고 테두리(누를 수 없음). */
  outlines?: LonLat[][];
}

const DEFAULT_CENTER = { lon: 126.978, lat: 37.5665 }; // 서울시청

const SELECTED_STYLE: kakao.maps.PolygonOptions = {
  strokeWeight: 3, strokeColor: '#ff5a1f', strokeOpacity: 1, fillColor: '#ff5a1f', fillOpacity: 0.25,
};
const UNSELECTED_STYLE: kakao.maps.PolygonOptions = {
  strokeWeight: 1.5, strokeColor: '#ffffff', strokeOpacity: 0.7, fillColor: '#ffffff', fillOpacity: 0.01,
};

export default function KakaoMap({ center, buildings, selectedIds, onToggle, drawing, onDrawn, picking = false, onPicked, hideUnselected = false, outlines }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<kakao.maps.Map | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const polygonsRef = useRef(new Map<string, kakao.maps.Polygon>());
  const managerRef = useRef<kakao.maps.drawing.DrawingManager | null>(null);
  // 지도 이벤트 처리기 안에서도 최신 함수를 부르도록 ref에 둔다.
  const onToggleRef = useRef(onToggle);
  const onDrawnRef = useRef(onDrawn);
  const pickRef = useRef({ picking, onPicked });
  useEffect(() => {
    onToggleRef.current = onToggle;
    onDrawnRef.current = onDrawn;
    pickRef.current = { picking, onPicked };
  });
  useEffect(() => {
    map?.setCursor(picking ? 'crosshair' : '');
  }, [map, picking]);

  // SDK를 불러와 지도와 그리기 도구를 만든다.
  useEffect(() => {
    let cancelled = false;
    loadKakao()
      .then((k) => {
        if (cancelled || !containerRef.current) return;
        const m = new k.maps.Map(containerRef.current, {
          center: new k.maps.LatLng(DEFAULT_CENTER.lat, DEFAULT_CENTER.lon),
          level: 3,
          mapTypeId: k.maps.MapTypeId.SKYVIEW,
        });
        const manager = new k.maps.drawing.DrawingManager({
          map: m,
          drawingMode: [k.maps.drawing.OverlayType.POLYGON],
          guideTooltip: ['draw', 'drag'],
          polygonOptions: { ...SELECTED_STYLE, strokeColor: '#ffd400', fillColor: '#ffd400' },
        });
        manager.addListener('drawend', (e) => {
          const ring: LonLat[] = e.target.getPath().map((p) => [p.getLng(), p.getLat()]);
          manager.remove(e.target); // 그린 도형은 목록의 건물 다각형으로 다시 그린다.
          if (ring.length >= 3) onDrawnRef.current(ring);
        });
        managerRef.current = manager;
        k.maps.event.addListener(m, 'click', (e) => {
          const { picking: on, onPicked: cb } = pickRef.current;
          if (!on || !cb) return;
          const ll = (e as kakao.maps.MouseEvent).latLng;
          cb(ll.getLng(), ll.getLat());
        });
        setMap(m);
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 검색한 위치로 이동한다.
  useEffect(() => {
    if (map && center) {
      map.setCenter(new kakao.maps.LatLng(center.lat, center.lon));
      map.setLevel(3);
    }
  }, [map, center]);

  // 건물 목록이 바뀌면 다각형을 새로 그린다.
  useEffect(() => {
    if (!map) return;
    const polygons = polygonsRef.current;
    for (const p of polygons.values()) p.setMap(null);
    polygons.clear();
    for (const b of buildings) {
      const polygon = new kakao.maps.Polygon({
        map,
        path: b.ring.map(([lon, lat]) => new kakao.maps.LatLng(lat, lon)),
        ...UNSELECTED_STYLE,
      });
      kakao.maps.event.addListener(polygon, 'click', () => onToggleRef.current(b.id));
      polygons.set(b.id, polygon);
    }
    return () => {
      for (const p of polygons.values()) p.setMap(null);
      polygons.clear();
    };
  }, [map, buildings]);

  // 참고 테두리(정비구역 경계)를 그리고, 처음 그릴 때 경계가 다 보이게 맞춘다.
  useEffect(() => {
    if (!map || !outlines || outlines.length === 0) return;
    const lines = outlines.map((r) => new kakao.maps.Polygon({
      map,
      path: r.map(([lon, lat]) => new kakao.maps.LatLng(lat, lon)),
      strokeWeight: 3, strokeColor: '#1e90ff', strokeOpacity: 0.95, strokeStyle: 'dash', fillColor: '#1e90ff', fillOpacity: 0, zIndex: -1,
    }));
    const bounds = new kakao.maps.LatLngBounds();
    for (const r of outlines) for (const [lon, lat] of r) bounds.extend(new kakao.maps.LatLng(lat, lon));
    map.setBounds(bounds);
    return () => { for (const l of lines) l.setMap(null); };
  }, [map, outlines]);

  // 선택 상태에 맞춰 모양을 바꾼다.
  useEffect(() => {
    for (const [id, polygon] of polygonsRef.current) {
      const on = selectedIds.includes(id);
      polygon.setOptions(on ? SELECTED_STYLE : UNSELECTED_STYLE);
      polygon.setMap(on || !hideUnselected ? map : null);
    }
  }, [map, buildings, selectedIds, hideUnselected]);

  // 직접 그리기 모드를 켜고 끈다.
  useEffect(() => {
    const manager = managerRef.current;
    if (!map || !manager) return;
    if (drawing) manager.select(kakao.maps.drawing.OverlayType.POLYGON);
    else manager.cancel();
  }, [map, drawing]);

  return (
    <div className="kakao-map">
      <div ref={containerRef} className="kakao-map__canvas" />
      {loadError && <div className="kakao-map__error">{loadError}</div>}
    </div>
  );
}
