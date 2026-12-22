import {
  BadGatewayException,
  BadRequestException,
  Controller,
  Get,
  Query,
} from '@nestjs/common';
import type { LonLat } from '../geo/tile-math.js';
import type { Building } from '../types.js';
import {
  VworldClient,
  bboxAround,
  bboxIntersect,
  bboxOfRings,
  bboxUnion,
  markDemolished,
  pickDefaultSelection,
} from '../vworld/vworld.client.js';

const DEFAULT_RADIUS_M = 300;
/** 필지(단지)를 덮도록 범위를 넓힐 때의 여유와 상한(주소 지점에서 이 거리까지). */
const PARCEL_MARGIN_M = 30;
const MAX_REACH_M = 800;

function num(v: unknown): number | null {
  if (typeof v !== 'string' || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

@Controller('buildings')
export class BuildingsController {
  constructor(private readonly vworld: VworldClient) {}

  @Get()
  async list(
    @Query('lon') lonQ?: string,
    @Query('lat') latQ?: string,
    @Query('radiusM') radiusQ?: string,
  ): Promise<{ buildings: Building[]; defaultSelectedIds: string[] }> {
    const lon = num(lonQ);
    const lat = num(latQ);
    if (lon === null || lat === null || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
      throw new BadRequestException('좌표가 올바르지 않습니다.');
    }
    const r = num(radiusQ) ?? DEFAULT_RADIUS_M;
    const radiusM = Math.min(500, Math.max(50, r));

    try {
      // 주소 지점이 단지 한쪽 끝에 있으면 반경만으로는 반대쪽 동이 빠진다(올림픽로 393의 107·108동).
      // 그래서 주소가 속한 필지(단지)를 먼저 찾아, 그 필지 전체를 덮도록 범위를 넓힌다.
      const parcel = await this.vworld.getParcelAt([lon, lat]).catch(() => null);
      let box = bboxAround([lon, lat], radiusM);
      const parcelBox = parcel ? bboxOfRings(parcel.rings, PARCEL_MARGIN_M) : null;
      if (parcelBox) box = bboxIntersect(bboxUnion(box, parcelBox), bboxAround([lon, lat], MAX_REACH_M));
      const [all, current] = await Promise.all([
        this.vworld.getBuildings(box),
        // 최신 윤곽을 못 받아도 건물 목록은 그대로 준다.
        this.vworld.getCurrentRings(box).catch(() => [] as LonLat[][]),
      ]);
      const buildings = markDemolished(all, current);
      const defaultSelectedIds =
        buildings.length > 0 && parcel
          ? pickDefaultSelection(buildings.filter((b) => !b.likelyDemolished), parcel.rings)
          : [];
      return { buildings, defaultSelectedIds };
    } catch {
      throw new BadGatewayException(
        '브이월드 건물 정보를 받지 못했습니다. 잠시 후 다시 시도해 주세요.',
      );
    }
  }
}
