export interface GeocodeHit {
  lon: number;
  lat: number;
  addressName: string;
}

interface KakaoJibunAddress {
  address_name: string;
  b_code?: string;
  main_address_no?: string;
  sub_address_no?: string;
  mountain_yn?: string;
}

interface KakaoAddressResponse {
  documents?: { x: string; y: string; address_name: string; address?: KakaoJibunAddress | null }[];
}

interface KakaoCoordResponse {
  documents?: { address?: KakaoJibunAddress | null }[];
}

export interface JibunHit {
  bCode: string;
  bun: number;
  ji: number;
  mountain: boolean;
  label: string;
}

function toJibun(a: KakaoJibunAddress | null | undefined): JibunHit | null {
  if (!a?.b_code || !/^\d{10}$/.test(a.b_code)) return null;
  const bun = Number(a.main_address_no);
  if (!Number.isFinite(bun) || bun <= 0) return null;
  const ji = Number(a.sub_address_no || 0);
  return { bCode: a.b_code, bun, ji: Number.isFinite(ji) ? ji : 0, mountain: a.mountain_yn === 'Y', label: a.address_name };
}

const COORD_URL = 'https://dapi.kakao.com/v2/local/geo/coord2address.json';
const ADDRESS_URL = 'https://dapi.kakao.com/v2/local/search/address.json';

export class KakaoClient {
  constructor(
    private readonly restKey: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  /** 주소 → 좌표. 결과가 없으면 null. 응답은 저장하지 않는다. */
  async geocode(query: string): Promise<GeocodeHit | null> {
    const res = await this.fetchFn(
      `${ADDRESS_URL}?query=${encodeURIComponent(query)}`,
      { headers: { Authorization: `KakaoAK ${this.restKey}` } },
    );
    if (!res.ok) {
      throw new Error(`Kakao address search failed: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 120)}`);
    }
    const body = (await res.json()) as KakaoAddressResponse;
    const doc = body.documents?.[0];
    if (!doc) return null;
    return {
      lon: Number(doc.x),
      lat: Number(doc.y),
      addressName: doc.address_name,
    };
  }

  private async get<T>(url: string): Promise<T> {
    let res = await this.fetchFn(url, { headers: { Authorization: `KakaoAK ${this.restKey}` } });
    for (let attempt = 1; res.status === 429 && attempt <= 2; attempt++) {
      await new Promise((r) => setTimeout(r, 500 * attempt));
      res = await this.fetchFn(url, { headers: { Authorization: `KakaoAK ${this.restKey}` } });
    }
    if (!res.ok) throw new Error(`Kakao request failed: HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  /** 주소 → 지번(법정동코드·본번·부번). 건축물대장 조회용이며 저장하지 않는다. */
  async jibun(query: string): Promise<JibunHit | null> {
    const body = await this.get<KakaoAddressResponse>(`${ADDRESS_URL}?query=${encodeURIComponent(query)}`);
    const a = body.documents?.[0]?.address;
    let hit = toJibun(a);
    // 좌표→지번 응답에는 법정동코드가 없을 수 있어, 지번 주소로 한 번 더 찾는다.
    if (!hit && a?.address_name && a.address_name !== query) {
      const again = await this.get<KakaoAddressResponse>(`${ADDRESS_URL}?query=${encodeURIComponent(a.address_name)}`);
      hit = toJibun(again.documents?.[0]?.address);
    }
    return hit;
  }

  /** 좌표 → 지번. */
  async jibunAt(lon: number, lat: number): Promise<JibunHit | null> {
    const body = await this.get<KakaoCoordResponse>(`${COORD_URL}?x=${lon}&y=${lat}`);
    const name = body.documents?.[0]?.address?.address_name;
    return name ? this.jibun(name) : null;
  }
}
