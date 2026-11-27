import { Controller, Get } from '@nestjs/common';
import { Publico } from '../comun/sesion.js';
import { BASES } from '@citec/shared';

@Publico()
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
