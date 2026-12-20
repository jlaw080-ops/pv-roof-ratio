import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent } from 'react';
import type { Pt } from '../types';

export interface CanvasRing {
  id: string;
  name: string;
  ringPx: Pt[];
  excluded: boolean;
}

interface Props {
  imageSrc: string;
  maskSrc: string;
  width: number;
  height: number;
  rings: CanvasRing[];
  showMask: boolean;
  adjustMode: boolean;
  truthDrawing: boolean;
  truthPolygons: Pt[][];
  /** 놓을 때 한 번. id가 null이면 전체 이동. dx, dy는 영상 픽셀. */
  onDragEnd: (id: string | null, dx: number, dy: number) => void;
  onTruthPolygon: (pts: Pt[]) => void;
}

interface View { k: number; tx: number; ty: number }

type Gesture =
  | { kind: 'pan'; pointerId: number; startX: number; startY: number; tx0: number; ty0: number; moved: boolean }
  | { kind: 'ring'; pointerId: number; id: string | null; startX: number; startY: number; k: number };

const MIN_K = 0.05;
const MAX_K = 20;
const CLICK_SLOP = 4; // 화면 픽셀. 이보다 덜 움직이면 클릭으로 본다.

function centroid(pts: Pt[]): Pt {
  let sx = 0;
  let sy = 0;
  for (const [x, y] of pts) { sx += x; sy += y; }
  const n = Math.max(1, pts.length);
  return [sx / n, sy / n];
}

const pointsAttr = (pts: Pt[], dx = 0, dy = 0) => pts.map(([x, y]) => `${x + dx},${y + dy}`).join(' ');

export default function ImageryCanvas(props: Props) {
  const { width, height, rings, showMask, adjustMode, truthDrawing, truthPolygons, onDragEnd, onTruthPolygon } = props;
  const boxRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ k: 1, tx: 0, ty: 0 });
  const viewRef = useRef(view);
  useLayoutEffect(() => {
    viewRef.current = view;
  });
  const gesture = useRef<Gesture | null>(null);
  const [drag, setDrag] = useState<{ id: string | null; dx: number; dy: number } | null>(null);
  const [draft, setDraft] = useState<Pt[]>([]);

  // 처음에 영상 전체가 보이도록 맞춘다.
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el || width <= 0 || height <= 0) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const k = Math.min(r.width / width, r.height / height);
    setView({ k, tx: (r.width - width * k) / 2, ty: (r.height - height * k) / 2 });
  }, [width, height]);

  // 휠 확대·축소(커서 기준). React의 onWheel은 passive라 preventDefault가 안 되므로 직접 단다.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const cx = e.clientX - r.left;
      const cy = e.clientY - r.top;
      const v = viewRef.current;
      const k = Math.min(MAX_K, Math.max(MIN_K, v.k * Math.exp(-e.deltaY * 0.0015)));
      const ix = (cx - v.tx) / v.k;
      const iy = (cy - v.ty) / v.k;
      setView({ k, tx: cx - ix * k, ty: cy - iy * k });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // 참값 그리기를 끄면 그리던 다각형은 버린다(렌더 중 상태 맞추기).
  const [prevTruthDrawing, setPrevTruthDrawing] = useState(truthDrawing);
  if (prevTruthDrawing !== truthDrawing) {
    setPrevTruthDrawing(truthDrawing);
    if (!truthDrawing) setDraft([]);
  }

  function toImage(clientX: number, clientY: number): Pt {
    const r = boxRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return [(clientX - r.left - v.tx) / v.k, (clientY - r.top - v.ty) / v.k];
  }

  function onPointerDown(e: RPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || gesture.current) return;
    const target = e.target as Element;
    const ringId = target.getAttribute?.('data-ring-id');
    e.currentTarget.setPointerCapture(e.pointerId);
    // 윤곽 위치 맞추기: 윤곽을 끌면 그 동만, Shift를 누르고 끌면(빈 곳이어도) 전체.
    if (adjustMode && !truthDrawing && (ringId || e.shiftKey)) {
      const id = e.shiftKey ? null : ringId!;
      gesture.current = { kind: 'ring', pointerId: e.pointerId, id, startX: e.clientX, startY: e.clientY, k: viewRef.current.k };
      setDrag({ id, dx: 0, dy: 0 });
    } else {
      const v = viewRef.current;
      gesture.current = { kind: 'pan', pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, tx0: v.tx, ty0: v.ty, moved: false };
    }
  }

  function onPointerMove(e: RPointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    const sx = e.clientX - g.startX;
    const sy = e.clientY - g.startY;
    if (g.kind === 'pan') {
      if (!g.moved && Math.hypot(sx, sy) < CLICK_SLOP) return;
      g.moved = true;
      setView((v) => ({ ...v, tx: g.tx0 + sx, ty: g.ty0 + sy }));
    } else {
      setDrag({ id: g.id, dx: sx / g.k, dy: sy / g.k });
    }
  }

  function finish(e: RPointerEvent<HTMLDivElement>, cancelled: boolean) {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (g.kind === 'ring') {
      setDrag(null);
      if (cancelled) return;
      const dx = Math.round((e.clientX - g.startX) / g.k);
      const dy = Math.round((e.clientY - g.startY) / g.k);
      if (dx !== 0 || dy !== 0) onDragEnd(g.id, dx, dy);
      return;
    }
    if (!cancelled && !g.moved && truthDrawing) {
      const p = toImage(e.clientX, e.clientY);
      setDraft((d) => [...d, p]);
    }
  }

  function onDoubleClick(e: RMouseEvent<HTMLDivElement>) {
    if (!truthDrawing) return;
    e.preventDefault();
    // 더블클릭의 두 번 클릭이 같은 자리에 꼭짓점을 겹쳐 넣으므로 가까운 연속 점을 합친다.
    const tol = CLICK_SLOP / viewRef.current.k;
    const pts: Pt[] = [];
    for (const p of draft) {
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > tol) pts.push(p);
    }
    setDraft([]);
    if (pts.length >= 3) onTruthPolygon(pts);
  }

  const cursor = truthDrawing ? 'crosshair' : drag ? 'grabbing' : 'grab';
  const labelSize = 14 / view.k;
  const stroke = 2 / view.k;

  return (
    <div
      ref={boxRef}
      className="imagery-canvas"
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e, false)}
      onPointerCancel={(e) => finish(e, true)}
      onDoubleClick={onDoubleClick}
    >
      <div
        className="imagery-canvas__layer"
        style={{ width, height, transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.k})` }}
      >
        <img src={props.imageSrc} width={width} height={height} alt="분석 영상" draggable={false} />
        {showMask && <img className="imagery-canvas__mask" src={props.maskSrc} width={width} height={height} alt="" draggable={false} />}
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
          {rings.map((r) => {
            const moving = drag && (drag.id === null || drag.id === r.id);
            const dx = moving ? drag.dx : 0;
            const dy = moving ? drag.dy : 0;
            const [cx, cy] = centroid(r.ringPx);
            return (
              <g key={r.id}>
                <polygon
                  data-ring-id={r.id}
                  points={pointsAttr(r.ringPx, dx, dy)}
                  fill={adjustMode ? 'rgba(255, 214, 0, 0.08)' : 'none'}
                  stroke={r.excluded ? '#9aa0a8' : '#ffd600'}
                  strokeWidth={stroke}
                  strokeDasharray={r.excluded ? `${6 / view.k} ${4 / view.k}` : undefined}
                  style={{ pointerEvents: adjustMode && !truthDrawing ? 'all' : 'none', cursor: adjustMode ? 'move' : undefined }}
                />
                <text
                  x={cx + dx}
                  y={cy + dy}
                  fontSize={labelSize}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  className={r.excluded ? 'ring-label ring-label--excluded' : 'ring-label'}
                  style={{ strokeWidth: 3 / view.k }}
                >
                  {r.name}
                </text>
              </g>
            );
          })}
          {truthPolygons.map((p, i) => (
            <polygon key={i} points={pointsAttr(p)} fill="rgba(0, 200, 255, 0.2)" stroke="#00c8ff" strokeWidth={stroke} style={{ pointerEvents: 'none' }} />
          ))}
          {draft.length > 0 && (
            <polyline points={pointsAttr(draft)} fill="none" stroke="#00c8ff" strokeWidth={stroke} strokeDasharray={`${4 / view.k} ${3 / view.k}`} style={{ pointerEvents: 'none' }} />
          )}
          {draft.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={3 / view.k} fill="#00c8ff" style={{ pointerEvents: 'none' }} />
          ))}
        </svg>
      </div>
    </div>
  );
}
