import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ConfigModule } from './config/config.module.js';
import { GeocodeModule } from './geocode/geocode.module.js';

@Module({
  imports: [ConfigModule, GeocodeModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
