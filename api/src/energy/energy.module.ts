import { Module } from '@nestjs/common';
import { EnergyController } from './energy.controller.js';

@Module({ controllers: [EnergyController] })
export class EnergyModule {}
