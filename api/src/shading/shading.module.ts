import { Module } from '@nestjs/common';
import { AnalysesModule } from '../analyses/analyses.module.js';
import { AnalysesService } from '../analyses/analyses.service.js';
import { RegistryLookup } from '../registry/registry.controller.js';
import { RegistryModule } from '../registry/registry.module.js';
import { VworldClient } from '../vworld/vworld.client.js';
import { VworldModule } from '../vworld/vworld.module.js';
import { ShadingController } from './shading.controller.js';
import { ShadingService } from './shading.service.js';

@Module({
  imports: [AnalysesModule, VworldModule, RegistryModule],
  controllers: [ShadingController],
  providers: [
    {
      provide: ShadingService,
      inject: [AnalysesService, VworldClient, RegistryLookup],
      useFactory: (a: AnalysesService, v: VworldClient, r: RegistryLookup) => new ShadingService(a, v, r),
    },
  ],
})
export class ShadingModule {}
