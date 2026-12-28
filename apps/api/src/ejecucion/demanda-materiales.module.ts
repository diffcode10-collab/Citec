import { Module } from '@nestjs/common';
import { ActividadesModule } from '../actividades/actividades.module.js';
import { DemandaMaterialesService } from './demanda-materiales.service.js';

/** Aparte de `EjecucionModule`: también lo usan los documentos, que ese módulo importa. */
@Module({
  imports: [ActividadesModule],
  providers: [DemandaMaterialesService],
  exports: [DemandaMaterialesService],
})
export class DemandaMaterialesModule {}
