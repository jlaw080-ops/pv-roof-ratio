const LOAD_FAIL_MESSAGE = '카카오 지도를 불러오지 못했습니다. 인터넷 연결과 카카오 JavaScript 키 설정을 확인해 주세요.';
const NO_KEY_MESSAGE = '카카오 JavaScript 키가 설정되지 않았습니다. web/.env의 VITE_KAKAO_JS_KEY를 확인해 주세요.';

let loading: Promise<typeof kakao> | null = null;

/** 카카오맵 SDK(drawing 라이브러리 포함)를 한 번만 불러온다. 실패하면 다음 호출에서 다시 시도한다. */
export function loadKakao(): Promise<typeof kakao> {
  if (loading) return loading;
  loading = new Promise<typeof kakao>((resolve, reject) => {
    const key = String(import.meta.env.VITE_KAKAO_JS_KEY ?? '').trim();
    if (!key) {
      reject(new Error(NO_KEY_MESSAGE));
      return;
    }
    const script = document.createElement('script');
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&autoload=false&libraries=drawing`;
    script.async = true;
    script.onload = () => {
      const k = (window as unknown as { kakao?: typeof kakao }).kakao;
      if (!k?.maps) {
        reject(new Error(LOAD_FAIL_MESSAGE));
        return;
      }
      k.maps.load(() => resolve(k));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error(LOAD_FAIL_MESSAGE));
    };
    document.head.appendChild(script);
  }).catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}
