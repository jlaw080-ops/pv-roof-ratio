# api

옥상 태양광 설치비율 분석 도구의 서버(NestJS)입니다.

## 시작하기

```bash
npm install
cp .env.example .env   # .env 에 키를 직접 입력합니다 (GitHub 에 올라가지 않음)
npm test
npm run start:dev
```

## 외부 API 확인 (작업 1)

브이월드·카카오 키를 `.env` 에 채운 뒤 실행합니다. Node 22.18 이상이 필요합니다.

```bash
node scripts/probe-vworld.ts "서울 송파구 올림픽로 393"
```

응답 표본은 `test/fixtures/` 에 저장됩니다. 키 값은 출력되지 않습니다.
