import {
  BadGatewayException,
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Query,
  ServiceUnavailableException,
} from '@nestjs/common';
import { KakaoClient } from '../kakao/kakao.client.js';
import { RegistryClient, RegistryError, type Jibun, type RecapRow, type TitleRow } from './registry.client.js';

export interface RegistryView {
  jibun: string;
  recap: RecapRow | null;
  titles: TitleRow[];
  /** 표제부(동별) 건축면적 합계 */
  titlesSumM2: number;
  /** 주건축물 개수 */
  mainCount: number;
  /** 분모로 쓸 값: 총괄표제부가 있으면 그 값, 없으면 동별 합계 */
  archAreaM2: number;
  source: 'recap' | 'titles' | 'none';
}

export function summarize(jibun: string, recaps: RecapRow[], titles: TitleRow[]): RegistryView {
  const recap = recaps.length > 0 ? recaps.reduce((a, b) => (b.archAreaM2 > a.archAreaM2 ? b : a)) : null;
  const titlesSumM2 = Math.round(titles.reduce((s, t) => s + t.archAreaM2, 0) * 100) / 100;
  const mainCount = titles.filter((t) => t.kind === '' || t.kind.startsWith('주')).length;
  const source = recap && recap.archAreaM2 > 0 ? 'recap' : titlesSumM2 > 0 ? 'titles' : 'none';
  const archAreaM2 = source === 'recap' ? recap!.archAreaM2 : titlesSumM2;
  return { jibun, recap, titles, titlesSumM2, mainCount, archAreaM2, source };
}

function num(v: unknown): number | null {
  if (typeof v !== 'string' || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

@Controller('registry')
export class RegistryController {
  constructor(
    private readonly kakao: KakaoClient,
    private readonly registry: RegistryClient,
  ) {}

  @Get()
  async get(
    @Query('address') address?: string,
    @Query('lon') lonQ?: string,
    @Query('lat') latQ?: string,
  ): Promise<RegistryView> {
    if (!this.registry.enabled) {
      throw new ServiceUnavailableException('건축물대장 인증키(DATA_GO_KR_KEY)가 설정되지 않았습니다.');
    }
    const text = typeof address === 'string' ? address.trim() : '';
    const lon = num(lonQ);
    const lat = num(latQ);
    if (!text && (lon === null || lat === null)) throw new BadRequestException('주소나 좌표를 주세요.');

    let jibun: Jibun | null;
    try {
      jibun = text ? await this.kakao.jibun(text) : null;
      if (!jibun && lon !== null && lat !== null) jibun = await this.kakao.jibunAt(lon, lat);
    } catch {
      throw new BadGatewayException('주소 검색 서비스에 연결하지 못했습니다.');
    }
    if (!jibun) throw new NotFoundException('지번을 찾지 못했습니다.');

    try {
      const [recaps, titles] = await Promise.all([this.registry.recaps(jibun), this.registry.titles(jibun)]);
      return summarize(jibun.label, recaps, titles);
    } catch (e) {
      throw new BadGatewayException(e instanceof RegistryError ? e.message : '건축물대장을 받지 못했습니다.');
    }
  }
}
