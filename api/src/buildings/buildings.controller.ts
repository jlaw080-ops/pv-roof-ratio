import {
  BadGatewayException,
  BadRequestException,
  Controller,
  Get,
  Query,
} from '@nestjs/common';
import type { Building } from '../types.js';
import {
  VworldClient,
  bboxAround,
  pickDefaultSelection,
} from '../vworld/vworld.client.js';

const DEFAULT_RADIUS_M = 300;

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
      const [buildings, parcel] = await Promise.all([
        this.vworld.getBuildings(bboxAround([lon, lat], radiusM)),
        this.vworld.getParcelAt([lon, lat]).catch(() => null),
      ]);
      const defaultSelectedIds =
        buildings.length > 0 && parcel ? pickDefaultSelection(buildings, parcel.rings) : [];
      return { buildings, defaultSelectedIds };
    } catch {
      throw new BadGatewayException(
        '브이월드 건물 정보를 받지 못했습니다. 잠시 후 다시 시도해 주세요.',
      );
    }
  }
}
