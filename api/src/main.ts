import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { loadEnv } from './config/env.js';

async function bootstrap() {
  const env = loadEnv(process.env);
  const app = await NestFactory.create(AppModule);
  configureApp(app, env.WEB_ORIGIN);
  await app.listen(process.env.PORT ?? 3000);
}
// 최상위 await를 쓰지 않는다: Vercel은 이 파일을 require()로 불러오는데,
// 최상위 await가 있으면 ERR_REQUIRE_ASYNC_MODULE로 서버가 켜지지 않는다.
bootstrap().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
