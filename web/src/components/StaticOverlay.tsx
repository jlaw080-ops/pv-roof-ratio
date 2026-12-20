import { centroid, pointsAttr } from '../rings';
import type { Pt } from '../types';

export interface OverlayRing {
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
  rings: OverlayRing[];
}

/**
 * 보고서용 합친 그림: 영상 + 판정 결과 + 윤곽을 한 상자에 겹친다.
 * 캔버스로 굽지 않는다(다른 출처 영상이면 캔버스가 오염되어 내보낼 수 없음). 상자 너비에 맞춰 늘고 준다.
 */
export default function StaticOverlay({ imageSrc, maskSrc, width, height, rings }: Props) {
  const fontSize = Math.max(10, Math.max(width, height) / 50);
  return (
    <div className="static-overlay">
      <img className="static-overlay__image" src={imageSrc} width={width} height={height} alt="분석 영상" />
      <img className="static-overlay__layer" src={maskSrc} alt="" />
      <svg className="static-overlay__layer" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        {rings.map((r) => {
          const [cx, cy] = centroid(r.ringPx);
          return (
            <g key={r.id}>
              <polygon
                points={pointsAttr(r.ringPx)}
                fill="none"
                stroke={r.excluded ? '#9aa0a8' : '#ffd600'}
                strokeWidth={2}
                strokeDasharray={r.excluded ? '6 4' : undefined}
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={cx}
                y={cy}
                fontSize={fontSize}
                textAnchor="middle"
                dominantBaseline="middle"
                className={r.excluded ? 'ring-label ring-label--excluded' : 'ring-label'}
                style={{ strokeWidth: fontSize / 5 }}
              >
                {r.name}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
