import { Module } from '@nestjs/common';
import { ConfigModule, ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { ImageryModule } from '../imagery/imagery.module.js';
import { StitchService } from '../imagery/stitch.service.js';
import { AnalysesController } from './analyses.controller.js';
import {
  ANALYSES_REPOSITORY,
  NeonBlobAnalysesRepository,
  type AnalysesRepository,
} from './analyses.repository.js';
import { AnalysesService } from './analyses.service.js';

@Module({
  imports: [ConfigModule, ImageryModule],
  controllers: [AnalysesController],
  providers: [
    {
      provide: ANALYSES_REPOSITORY,
      inject: [ENV],
      useFactory: (env: Env) => new NeonBlobAnalysesRepository(env.DATABASE_URL, env.BLOB_READ_WRITE_TOKEN),
    },
    {
      provide: AnalysesService,
      inject: [StitchService, ANALYSES_REPOSITORY],
      useFactory: (stitch: StitchService, repo: AnalysesRepository) => new AnalysesService(stitch, repo),
    },
  ],
  exports: [AnalysesService],
})
export class AnalysesModule {}
