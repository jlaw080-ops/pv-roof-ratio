import { BadGatewayException, BadRequestException, Controller, Get, NotFoundException, Param, Query, ServiceUnavailableException } from '@nestjs/common';
import type { LonLat } from '../geo/tile-math.js';
import type { Building } from '../types.js';
import { VworldClient, bboxOfRings, markDemolished, pickDefaultSelection } from '../vworld/vworld.client.js';
import { DistrictsStore, DistrictsUnavailableError, searchDistricts, type District } from './districts.store.js';

export type DistrictSummary = Omit<District, 'rings'> & { hasBoundary: boolean };
const summary = ({ rings, ...d }: District): DistrictSummary => ({ ...d, hasBoundary: rings.length > 0 });

/** 경계 둘레 여유(경계에 걸친 동까지 불러온다). */
const DISTRICT_MARGIN_M = 30;

@Controller('districts')
export class DistrictsController {
  constructor(
    private readonly store: DistrictsStore,
    private readonly vworld: VworldClient,
  ) {}

  private async list(): Promise<District[]> {
    try {
      return await this.store.all();
    } catch (e) {
      if (e instanceof DistrictsUnavailableError) throw new ServiceUnavailableException(e.message);
      throw new BadGatewayException('정비구역 DB를 받지 못했습니다.');
    }
  }

  @Get('search')
  async search(@Query('q') q?: string): Promise<DistrictSummary[]> {
    const text = typeof q === 'string' ? q.trim() : '';
    if (text.length < 1 || text.length > 50) throw new BadRequestException('검색어를 1~50자로 주세요.');
    return searchDistricts(await this.list(), text).map(summary);
  }

  @Get(':id')
  async one(@Param('id') id: string): Promise<District> {
    const d = (await this.list()).find((x) => x.id === id);
    if (!d) throw new NotFoundException('정비구역을 찾지 못했습니다.');
    return d;
  }

  /** 구역 경계 안팎의 브이월드 건물을 불러와, 가운데가 경계 안에 있는 동을 선택해 준다. */
  @Get(':id/buildings')
  async buildings(@Param('id') id: string): Promise<{ district: District; buildings: Building[]; defaultSelectedIds: string[] }> {
    const district = (await this.list()).find((x) => x.id === id);
    if (!district) throw new NotFoundException('정비구역을 찾지 못했습니다.');
    if (district.rings.length === 0) throw new NotFoundException('이 구역은 경계 정보가 없어 건물을 자동으로 고를 수 없습니다. 주소로 검색해 주세요.');
    const box = bboxOfRings(district.rings, DISTRICT_MARGIN_M)!;
    try {
      const [all, current] = await Promise.all([
        this.vworld.getBuildings(box),
        this.vworld.getCurrentRings(box).catch(() => [] as LonLat[][]),
      ]);
      const buildings = markDemolished(all, current);
      const defaultSelectedIds = pickDefaultSelection(buildings.filter((b) => !b.likelyDemolished), district.rings);
      return { district, buildings, defaultSelectedIds };
    } catch {
      throw new BadGatewayException('브이월드 건물 정보를 받지 못했습니다. 잠시 후 다시 시도해 주세요.');
    }
  }
}
