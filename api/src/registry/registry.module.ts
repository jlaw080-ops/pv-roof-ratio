import { Module } from '@nestjs/common';
import { ConfigModule, ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { KakaoModule } from '../kakao/kakao.module.js';
import { VworldModule } from '../vworld/vworld.module.js';
import { RegistryClient } from './registry.client.js';
import { RegistryController } from './registry.controller.js';

@Module({
  imports: [ConfigModule, KakaoModule, VworldModule],
  controllers: [RegistryController],
  providers: [
    {
      provide: RegistryClient,
      inject: [ENV],
      useFactory: (env: Env) => new RegistryClient(env.DATA_GO_KR_KEY),
    },
  ],
})
export class RegistryModule {}
