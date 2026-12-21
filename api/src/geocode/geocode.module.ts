import { Module } from '@nestjs/common';
import { KakaoModule } from '../kakao/kakao.module.js';
import { VworldModule } from '../vworld/vworld.module.js';
import { GeocodeController } from './geocode.controller.js';

@Module({
  imports: [KakaoModule, VworldModule],
  controllers: [GeocodeController],
})
export class GeocodeModule {}
