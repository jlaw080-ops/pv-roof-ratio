import { BadRequestException, Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ShadingService, type ShadingView } from './shading.service.js';

const BAD_HEIGHTS_MESSAGE = '높이 값이 올바르지 않습니다. 1~700 m 사이의 숫자로 넣어 주세요.';
const MAX_HEIGHTS = 2000;

/** { heights: { 건물 id: 높이(m) } }. 값이 없는 건물은 자료 값으로 돌아간다. */
export function parseHeights(body: unknown): Record<string, number> {
  const h = typeof body === 'object' && body !== null ? (body as { heights?: unknown }).heights : undefined;
  if (typeof h !== 'object' || h === null || Array.isArray(h)) throw new BadRequestException(BAD_HEIGHTS_MESSAGE);
  const entries = Object.entries(h as Record<string, unknown>);
  if (entries.length > MAX_HEIGHTS) throw new BadRequestException(BAD_HEIGHTS_MESSAGE);
  const out: Record<string, number> = {};
  for (const [k, v] of entries) {
    if (k.length === 0 || k.length > 200 || typeof v !== 'number' || !Number.isFinite(v) || v < 1 || v > 700) {
      throw new BadRequestException(BAD_HEIGHTS_MESSAGE);
    }
    out[k] = Math.round(v * 10) / 10;
  }
  return out;
}

/** 옥상 음영 분석. 저장된 분석 기록의 동 윤곽과 어레이 자리로, 볼 때마다 계산한다. */
@Controller('analyses')
export class ShadingController {
  constructor(private readonly service: ShadingService) {}

  @Get(':id/shading')
  get(@Param('id') id: string): Promise<ShadingView> {
    return this.service.get(id);
  }

  @Put(':id/shading/heights')
  setHeights(@Param('id') id: string, @Body() body: unknown): Promise<ShadingView> {
    return this.service.setHeights(id, parseHeights(body));
  }
}
