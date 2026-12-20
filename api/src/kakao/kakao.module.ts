import { Module } from '@nestjs/common';
import { ConfigModule, ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { KakaoClient } from './kakao.client.js';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: KakaoClient,
      inject: [ENV],
      useFactory: (env: Env) => new KakaoClient(env.KAKAO_REST_KEY),
    },
  ],
  exports: [KakaoClient],
})
export class KakaoModule {}
