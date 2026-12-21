import {
  BadGatewayException,
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Query,
} from '@nestjs/common';
import { KakaoClient, type GeocodeHit } from '../kakao/kakao.client.js';

@Controller('geocode')
export class GeocodeController {
  constructor(private readonly kakao: KakaoClient) {}

  @Get()
  async geocode(@Query('query') query?: string): Promise<GeocodeHit> {
    const text = typeof query === 'string' ? query.trim() : '';
    if (!text) throw new BadRequestException('주소를 입력해 주세요.');

    let hit: GeocodeHit | null;
    try {
      hit = await this.kakao.geocode(text);
    } catch (e) {
      // 키는 메시지에 들어가지 않는다(HTTP 상태만).
      console.warn('kakao geocode failed:', e instanceof Error ? e.message : e);
      throw new BadGatewayException(
        '주소 검색 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      );
    }
    if (!hit) {
      throw new NotFoundException(
        '주소를 찾지 못했습니다. 도로명이나 지번 주소로 다시 입력해 주세요.',
      );
    }
    return hit;
  }
}
