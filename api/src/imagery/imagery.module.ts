import { Module } from '@nestjs/common';
import { VworldClient } from '../vworld/vworld.client.js';
import { VworldModule } from '../vworld/vworld.module.js';
import { StitchService } from './stitch.service.js';

@Module({
  imports: [VworldModule],
  providers: [
    {
      provide: StitchService,
      inject: [VworldClient],
      useFactory: (vworld: VworldClient) => new StitchService(vworld),
    },
  ],
  exports: [StitchService],
})
export class ImageryModule {}
