import { Module } from '@nestjs/common';
import { AnalysesModule } from './analyses/analyses.module.js';
import { BatchesModule } from './batches/batches.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { BuildingsModule } from './buildings/buildings.module.js';
import { ConfigModule } from './config/config.module.js';
import { ImageryModule } from './imagery/imagery.module.js';
import { GeocodeModule } from './geocode/geocode.module.js';
import { DistrictsModule } from './districts/districts.module.js';
import { EnergyModule } from './energy/energy.module.js';
import { RegistryModule } from './registry/registry.module.js';
import { ShadingModule } from './shading/shading.module.js';

@Module({
  imports: [ConfigModule, GeocodeModule, BuildingsModule, ImageryModule, AnalysesModule, BatchesModule, RegistryModule, DistrictsModule, EnergyModule, ShadingModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
