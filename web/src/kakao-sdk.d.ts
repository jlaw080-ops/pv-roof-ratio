// 카카오맵 JavaScript SDK 중 이 화면이 쓰는 부분만 적은 최소 타입 선언.
declare namespace kakao.maps {
  function load(callback: () => void): void;

  class LatLng {
    constructor(lat: number, lng: number);
    getLat(): number;
    getLng(): number;
  }
  class LatLngBounds {
    constructor();
    extend(latlng: LatLng): void;
    isEmpty(): boolean;
  }
  const MapTypeId: { ROADMAP: number; SKYVIEW: number; HYBRID: number };

  interface MapOptions { center: LatLng; level?: number; mapTypeId?: number }
  class Map {
    constructor(container: HTMLElement, options: MapOptions);
    setCenter(latlng: LatLng): void;
    setLevel(level: number): void;
    setBounds(bounds: LatLngBounds): void;
    setMapTypeId(id: number): void;
    relayout(): void;
    setCursor(style: string): void;
  }

  interface PolygonOptions {
    map?: Map | null;
    path?: LatLng[];
    strokeWeight?: number;
    strokeColor?: string;
    strokeOpacity?: number;
    strokeStyle?: string;
    fillColor?: string;
    fillOpacity?: number;
    zIndex?: number;
  }
  interface PolylineOptions {
    map?: Map | null;
    path?: LatLng[];
    strokeWeight?: number;
    strokeColor?: string;
    strokeOpacity?: number;
    strokeStyle?: string;
    zIndex?: number;
  }
  class Polyline {
    constructor(options: PolylineOptions);
    setMap(map: Map | null): void;
  }
  interface MouseEvent { latLng: LatLng }
  class Polygon {
    constructor(options: PolygonOptions);
    setMap(map: Map | null): void;
    setOptions(options: PolygonOptions): void;
    getPath(): LatLng[];
  }

  namespace event {
    function addListener(target: object, type: string, handler: (...args: unknown[]) => void): void;
    function removeListener(target: object, type: string, handler: (...args: unknown[]) => void): void;
  }

  namespace drawing {
    const OverlayType: { POLYGON: string; POLYLINE: string; RECTANGLE: string; CIRCLE: string; MARKER: string; ELLIPSE: string; ARROW: string };
    interface DrawingManagerOptions {
      map: Map;
      drawingMode: string[];
      guideTooltip?: string[];
      polygonOptions?: PolygonOptions & { draggable?: boolean; removable?: boolean; editable?: boolean };
    }
    interface DrawEndEvent { overlayType: string; target: Polygon }
    class DrawingManager {
      constructor(options: DrawingManagerOptions);
      select(type: string): void;
      cancel(): void;
      remove(overlay: object): void;
      addListener(type: 'drawend', handler: (e: DrawEndEvent) => void): void;
    }
  }
}
