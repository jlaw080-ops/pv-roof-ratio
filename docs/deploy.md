# Vercel 배포 순서 (작업 14, 직접 하실 일)

키는 채팅에 붙여 넣지 말고 Vercel 설정 화면에만 입력합니다.

1. **api 프로젝트**: Vercel → Add New → Project → 저장소 `pv-roof-ratio` 선택 → Root Directory `api` → Framework Preset이 NestJS로 잡히는지 확인 → Deploy.
2. **web 프로젝트**: 같은 저장소로 한 번 더 → Root Directory `web` → Framework Preset Vite → Deploy.
3. **api 환경변수** (Settings → Environment Variables):
   - `VWORLD_KEY`, `VWORLD_DOMAIN`(브이월드 키에 등록한 서비스 주소와 같게), `KAKAO_REST_KEY`
   - `DATABASE_URL`: Storage 탭에서 Neon을 연결하면 자동 입력
   - Blob: Storage 탭에서 Blob 저장소(Private)를 api 프로젝트에 연결하면 `BLOB_STORE_ID`가 자동 입력됩니다(Vercel이 임시 인증서로 접속하므로 `BLOB_READ_WRITE_TOKEN`은 없어도 됨). 내 PC에서 실행할 때만 `api/.env`에 `BLOB_READ_WRITE_TOKEN`을 넣습니다.
   - `WEB_ORIGIN`: web 프로젝트 주소(예: `https://pv-roof-ratio-web.vercel.app`, 끝에 `/` 없이)
     - CORS는 이 production web 주소 하나만 허용하므로, web의 미리보기(Preview) 배포 주소에서는 api 호출이 막힙니다. 끝의 `/`와 앞뒤 공백은 코드에서도 잘라 내지만 처음부터 `/` 없이 넣어 주세요.
4. **web 환경변수**: `VITE_API_BASE_URL`(api 프로젝트 주소, 끝에 `/` 없이), `VITE_KAKAO_JS_KEY`.
5. 두 프로젝트 모두 Deployments → 최신 배포 → Redeploy (환경변수는 다시 배포해야 반영됨).
6. 카카오 디벨로퍼스 → 앱 → 플랫폼 → Web → 사이트 도메인에 web 주소 추가.
7. Neon SQL Editor에서 `db/migrations/0001_analyses.sql` 내용을 한 번 실행.
8. web 주소에서 '서울 송파구 올림픽로 393'으로 검색부터 엑셀까지 해 보고 `docs/validation.md`에 기록.

함수 최대 실행 시간은 Vercel 기본값을 씁니다(api 프로젝트 Settings → Functions에서 확인, 60초 이상이면 충분). NestJS 방식에서는 vercel.json의 functions 설정을 쓰면 빌드가 실패합니다.

**주의:** 화면은 반드시 `https://pv-roof-ratio-web.vercel.app`(WEB_ORIGIN과 같은 주소)으로 엽니다. Vercel 배포 화면의 Visit 버튼이 여는 긴 주소(`pv-roof-ratio-xxxx-...vercel.app`)에서는 "서버에 연결하지 못했습니다"가 나옵니다.
