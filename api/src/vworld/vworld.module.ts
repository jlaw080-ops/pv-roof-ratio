import { Module } from '@nestjs/common';
import { ConfigModule, ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { VworldClient } from './vworld.client.js';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: VworldClient,
      inject: [ENV],
      useFactory: (env: Env) => new VworldClient(env.VWORLD_KEY, env.VWORLD_DOMAIN),
    },
  ],
  exports: [VworldClient],
})
export class VworldModule {}
