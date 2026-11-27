import { Controller, Get } from '@nestjs/common';
import { BASES } from '@citec/shared';

@Controller('health')
export class HealthController {
  @Get()
  estado() {
    return {
      estado: 'ok',
      servicio: 'citec-api',
      bases: BASES.map((base) => base.codigo),
      hora: new Date().toISOString(),
    };
  }
}
