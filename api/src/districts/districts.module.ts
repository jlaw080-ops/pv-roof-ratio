import { Module } from '@nestjs/common';
import { ConfigModule, ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { VworldModule } from '../vworld/vworld.module.js';
import { DistrictsController } from './districts.controller.js';
import { DistrictsStore } from './districts.store.js';

@Module({
  imports: [ConfigModule, VworldModule],
  controllers: [DistrictsController],
  providers: [{ provide: DistrictsStore, inject: [ENV], useFactory: (env: Env) => new DistrictsStore(env.JEONGBI_GITHUB_TOKEN) }],
})
export class DistrictsModule {}
