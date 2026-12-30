import { Module } from '@nestjs/common';
import { ConfigModule, ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { VworldClient } from '../vworld/vworld.client.js';
import { VworldModule } from '../vworld/vworld.module.js';
import { RegistryClient } from './registry.client.js';
import { RegistryController, RegistryLookup } from './registry.controller.js';

@Module({
  imports: [ConfigModule, VworldModule],
  controllers: [RegistryController],
  providers: [
    {
      provide: RegistryClient,
      inject: [ENV],
      useFactory: (env: Env) => new RegistryClient(env.DATA_GO_KR_KEY),
    },
    {
      provide: RegistryLookup,
      inject: [RegistryClient, VworldClient],
      useFactory: (registry: RegistryClient, vworld: VworldClient) => new RegistryLookup(registry, vworld),
    },
  ],
  exports: [RegistryLookup],
})
export class RegistryModule {}
