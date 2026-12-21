import { Module } from '@nestjs/common';
import { ConfigModule, ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { BatchesController } from './batches.controller.js';
import { BATCHES_REPOSITORY, NeonBatchesRepository } from './batches.repository.js';

@Module({
  imports: [ConfigModule],
  controllers: [BatchesController],
  providers: [
    { provide: BATCHES_REPOSITORY, inject: [ENV], useFactory: (env: Env) => new NeonBatchesRepository(env.DATABASE_URL) },
  ],
})
export class BatchesModule {}
