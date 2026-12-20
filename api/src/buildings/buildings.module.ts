import { Module } from '@nestjs/common';
import { VworldModule } from '../vworld/vworld.module.js';
import { BuildingsController } from './buildings.controller.js';

@Module({
  imports: [VworldModule],
  controllers: [BuildingsController],
})
export class BuildingsModule {}
