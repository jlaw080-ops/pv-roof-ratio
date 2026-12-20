export interface GeocodeHit {
  lon: number;
  lat: number;
  addressName: string;
}

interface KakaoAddressResponse {
  documents?: { x: string; y: string; address_name: string }[];
}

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
      throw new Error(`Kakao address search failed: HTTP ${res.status}`);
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
}
