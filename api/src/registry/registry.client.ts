/** 국토교통부 건축HUB 건축물대장(공공데이터포털). 키는 서버 환경변수로만 받고 URL을 로그로 남기지 않는다. */
const BASE = 'https://apis.data.go.kr/1613000/BldRgstHubService';

export interface Jibun {
  /** 법정동코드 10자리 */
  bCode: string;
  bun: number;
  ji: number;
  mountain: boolean;
  label: string;
}

/** 연면적과, 거기서 뺄 수 있는 주차장 면적(㎡). */
export interface FloorArea {
  totalM2: number;
  /** 옥내 기계식 + 옥내 자주식 주차장 면적. 대장에 안 적힌 건물은 0이다. */
  parkingM2: number;
  /** 용적률 산정용 연면적(지하층·지상 주차장 등을 뺀 값). */
  farM2: number;
}

export interface TitleRow {
  dongNm: string;
  bldNm: string;
  archAreaM2: number;
  floor: FloorArea;
  purpose: string;
  useAprDay: string;
  /** 주건축물/부속건축물 */
  kind: string;
  /** 높이(m). 대장에 안 적혔으면 0. */
  heightM: number;
  /** 지상 층수. 안 적혔으면 0. */
  floors: number;
}

export interface RecapRow {
  bldNm: string;
  archAreaM2: number;
  floor: FloorArea;
  mainBldCnt: number;
  useAprDay: string;
}

type Item = Record<string, unknown>;

function str(v: unknown): string {
  return v === undefined || v === null ? '' : String(v).trim();
}
function numOf(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function floorOf(it: Item): FloorArea {
  return { totalM2: numOf(it.totArea), parkingM2: numOf(it.indrMechArea) + numOf(it.indrAutoArea), farM2: numOf(it.vlRatEstmTotArea) };
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

export class RegistryError extends Error {}

export class RegistryClient {
  constructor(
    private readonly key: string | undefined,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  get enabled(): boolean {
    return !!this.key;
  }

  private async fetchAll(op: string, j: Jibun): Promise<Item[]> {
    if (!this.key) throw new RegistryError('건축물대장 인증키(DATA_GO_KR_KEY)가 설정되지 않았습니다.');
    const out: Item[] = [];
    for (let page = 1; page <= 10; page++) {
      const q = new URLSearchParams({
        sigunguCd: j.bCode.slice(0, 5),
        bjdongCd: j.bCode.slice(5, 10),
        platGbCd: j.mountain ? '1' : '0',
        bun: String(j.bun).padStart(4, '0'),
        ji: String(j.ji).padStart(4, '0'),
        _type: 'json',
        numOfRows: '100',
        pageNo: String(page),
      });
      // Encoding 키(이미 %xx가 들어 있음)를 넣어도, Decoding 키를 넣어도 되게 한다.
      const key = /%[0-9A-Fa-f]{2}/.test(this.key) ? this.key : encodeURIComponent(this.key);
      const url = `${BASE}/${op}?serviceKey=${key}&${q}`;
      let res: Response | null = null;
      let text = '';
      // 공공데이터포털은 가끔 SERVICETIMEOUT이나 JSON이 아닌 깨진 응답을 돌려준다. 잠깐 쉬고 세 번까지 다시 묻는다.
      for (let attempt = 0; attempt < 4; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 400 * attempt));
        try {
          res = await this.fetchFn(url);
          text = await res.text();
        } catch {
          res = null;
          continue;
        }
        // 키 오류는 다시 물어도 같으므로 바로 끝낸다.
        if (/SERVICE_KEY|서비스키/.test(text)) break;
        if (!/SERVICETIMEOUT|LIMITED_NUMBER/.test(text) && isJson(text)) break;
      }
      if (!res) throw new RegistryError('건축물대장 서비스에 연결하지 못했습니다.');
      let body: any;
      try {
        body = JSON.parse(text);
      } catch {
        // 키 오류·미승인일 때는 JSON 대신 XML/문자열이 온다.
        throw new RegistryError(
          /SERVICE_KEY|키|key/i.test(text)
            ? '건축물대장 인증키가 올바르지 않거나 아직 승인되지 않았습니다.'
            : `건축물대장 응답을 읽지 못했습니다 (HTTP ${res.status}).`,
        );
      }
      const header = body?.response?.header ?? body?.header;
      const code = str(header?.resultCode);
      if (code !== '' && code !== '00' && code !== '000') {
        throw new RegistryError(`건축물대장 오류: ${code} ${str(header?.resultMsg)}`.trim());
      }
      if (!body?.response) {
        // 공공데이터포털 게이트웨이 오류는 다른 모양으로 온다. 키를 담지 않는 짧은 요약만 알린다.
        if (/SERVICE_KEY|서비스키/.test(text)) {
          throw new RegistryError('건축물대장 인증키가 아직 등록(승인 반영)되지 않았습니다. 승인 후 1~2시간 뒤 다시 시도해 주세요.');
        }
        throw new RegistryError(`건축물대장 응답 형식이 예상과 다릅니다: ${text.slice(0, 150)}`);
      }
      const b = body?.response?.body;
      const raw = b?.items?.item;
      const items: Item[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
      out.push(...items);
      const total = numOf(b?.totalCount);
      if (out.length >= total || items.length === 0) break;
    }
    return out;
  }

  async titles(j: Jibun): Promise<TitleRow[]> {
    const items = await this.fetchAll('getBrTitleInfo', j);
    return items.map((it) => ({
      dongNm: str(it.dongNm),
      bldNm: str(it.bldNm),
      archAreaM2: numOf(it.archArea),
      floor: floorOf(it),
      purpose: str(it.mainPurpsCdNm),
      useAprDay: str(it.useAprDay),
      kind: str(it.mainAtchGbCdNm),
      heightM: numOf(it.heit),
      floors: numOf(it.grndFlrCnt),
    }));
  }

  async recaps(j: Jibun): Promise<RecapRow[]> {
    const items = await this.fetchAll('getBrRecapTitleInfo', j);
    return items.map((it) => ({
      bldNm: str(it.bldNm),
      archAreaM2: numOf(it.archArea),
      floor: floorOf(it),
      mainBldCnt: numOf(it.mainBldCnt),
      useAprDay: str(it.useAprDay),
    }));
  }
}
