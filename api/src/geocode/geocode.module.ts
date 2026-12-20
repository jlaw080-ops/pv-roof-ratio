import { Module } from '@nestjs/common';
import { KakaoModule } from '../kakao/kakao.module.js';
import { GeocodeController } from './geocode.controller.js';

@Module({
  imports: [KakaoModule],
  controllers: [GeocodeController],
})
export class GeocodeModule {}
