import { Module } from '@nestjs/common';
import { ParametrosModule } from '../parametros/parametros.module.js';
import { NotificacionesController } from './notificaciones.controller.js';
import { NotificacionesCron } from './notificaciones.cron.js';
import { NotificacionesService } from './notificaciones.service.js';
import { proveedorTransporteCorreo } from './transporte-correo.js';

/**
 * Notificaciones por correo (REQ-033): reloj de 12 h de la regla R3, adicionales pendientes
 * y fecha límite. Toda notificación queda en la tabla `notificacion` antes de enviarse.
 */
@Module({
  imports: [ParametrosModule],
  controllers: [NotificacionesController],
  providers: [NotificacionesService, NotificacionesCron, proveedorTransporteCorreo],
  exports: [NotificacionesService],
})
export class NotificacionesModule {}

export { NotificacionesService } from './notificaciones.service.js';
export {
  TRANSPORTE_CORREO,
  type MensajeCorreo,
  type TransporteCorreo,
} from './transporte-correo.js';
