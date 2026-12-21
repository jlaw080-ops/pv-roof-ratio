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
import { VworldClient } from '../vworld/vworld.client.js';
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

/** PNU 19자리(법정동10 + 대지/산1 + 본번4 + 부번4) → 지번. 산은 2. */
export function jibunFromPnu(pnu: string, label = pnu): Jibun | null {
  if (!/^\d{19}$/.test(pnu)) return null;
  const bun = Number(pnu.slice(11, 15));
  if (bun <= 0) return null;
  return { bCode: pnu.slice(0, 10), mountain: pnu[10] === '2', bun, ji: Number(pnu.slice(15, 19)), label };
}

function jibunLabel(j: Jibun): string {
  return `${j.mountain ? '산' : ''}${j.bun}${j.ji ? `-${j.ji}` : ''}`;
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
    private readonly vworld: VworldClient,
  ) {}

  /** 지번 후보를 차례로 대장에서 찾고, 처음으로 결과가 있는 지번을 쓴다. */
  private async lookup(cands: Jibun[]): Promise<RegistryView> {
    const seen = new Set<string>();
    let last: RegistryView | null = null;
    for (const j of cands) {
      const k = `${j.bCode}-${j.mountain}-${j.bun}-${j.ji}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const [recaps, titles] = await Promise.all([this.registry.recaps(j), this.registry.titles(j)]);
      last = summarize(j.label, recaps, titles);
      if (last.source !== 'none') return last;
    }
    return last ?? summarize('', [], []);
  }

  /** 여러 주소를 한 번에 확인한다(검증용, 최대 25곳). items = JSON [[주소, 경도|null, 위도|null], ...] */
  @Get('check')
  async check(@Query('items') itemsQ?: string): Promise<Array<Record<string, unknown>>> {
    let items: unknown;
    try {
      items = JSON.parse(itemsQ ?? '');
    } catch {
      throw new BadRequestException('items가 올바르지 않습니다.');
    }
    if (!Array.isArray(items) || items.length === 0 || items.length > 25) throw new BadRequestException('items는 1~25개여야 합니다.');
    const out: Array<Record<string, unknown>> = new Array(items.length);
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const i = next++;
        const [a, lo, la] = (items as unknown[][])[i] ?? [];
        try {
          const v = await this.get(String(a ?? ''), lo == null ? undefined : String(lo), la == null ? undefined : String(la));
          out[i] = { i, jibun: v.jibun, area: v.archAreaM2, titlesSum: v.titlesSumM2, main: v.mainCount, src: v.source, name: v.recap?.bldNm ?? v.titles[0]?.bldNm ?? '' };
        } catch (e) {
          out[i] = { i, err: e instanceof Error ? e.message.slice(0, 120) : 'error' };
        }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    return out;
  }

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

    // 후보 1: 주소의 지번. 후보 2: 좌표가 놓인 연속지적 필지(재개발로 합쳐진 대표 필지일 때가 많다).
    const cands: Jibun[] = [];
    let at: { lon: number; lat: number } | null = lon !== null && lat !== null ? { lon, lat } : null;
    try {
      if (text) {
        const j = await this.kakao.jibun(text);
        if (j) cands.push(j);
        if (!at) {
          const hit = await this.kakao.geocode(text);
          if (hit) at = { lon: hit.lon, lat: hit.lat };
        }
      } else if (at) {
        const j = await this.kakao.jibunAt(at.lon, at.lat);
        if (j) cands.push(j);
      }
    } catch {
      throw new BadGatewayException('주소 검색 서비스에 연결하지 못했습니다.');
    }
    if (at) {
      const parcel = await this.vworld.getParcelAt([at.lon, at.lat]).catch(() => null);
      const pj = parcel ? jibunFromPnu(parcel.pnu) : null;
      if (pj) {
        const base = cands[0]?.label.replace(/\s[산]?\d+(-\d+)?$/, '') ?? '';
        pj.label = `${base} ${jibunLabel(pj)}`.trim();
        cands.push(pj);
      }
    }
    if (cands.length === 0) throw new NotFoundException('지번을 찾지 못했습니다.');

    try {
      return await this.lookup(cands);
    } catch (e) {
      throw new BadGatewayException(e instanceof RegistryError ? e.message : '건축물대장을 받지 못했습니다.');
    }
  }
}
