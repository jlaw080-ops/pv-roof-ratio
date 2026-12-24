import { Controller, Get } from '@nestjs/common';
import { CUSTOM_USE, DUTY_RATES, PV_FACTOR, PV_YIELD, REGIONS, SOURCES, USES } from './energy.js';

/** 화면이 고르는 목록과 출처. 숫자를 웹에 또 적어 두지 않으려고 서버에서 준다. */
@Controller('energy')
export class EnergyController {
  @Get('basis')
  basis() {
    return { uses: USES, customUse: CUSTOM_USE, regions: REGIONS, dutyRates: DUTY_RATES, pvYield: PV_YIELD, pvFactor: PV_FACTOR, sources: Object.values(SOURCES) };
  }
}
