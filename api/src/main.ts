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
await bootstrap();
