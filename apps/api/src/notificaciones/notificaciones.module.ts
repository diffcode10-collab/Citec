import { Module } from '@nestjs/common';
import { ParametrosModule } from '../parametros/parametros.module.js';
import { NotificacionesController } from './notificaciones.controller.js';
import { NotificacionesCron } from './notificaciones.cron.js';
import { NotificacionesService } from './notificaciones.service.js';
import { ConfiguracionCorreoService } from './configuracion.service.js';
import { ConfiguracionServidorCorreo, proveedorTransporteCorreo } from './transporte-correo.js';

/**
 * Notificaciones por correo (REQ-033): reloj de 12 h de la regla R3, adicionales pendientes
 * y fecha límite. El servidor y los avisos se configuran desde el sistema (REQ-110). Toda notificación queda en la tabla `notificacion` antes de enviarse.
 */
@Module({
  imports: [ParametrosModule],
  controllers: [NotificacionesController],
  providers: [
    NotificacionesService,
    NotificacionesCron,
    ConfiguracionCorreoService,
    ConfiguracionServidorCorreo,
    proveedorTransporteCorreo,
  ],
  exports: [NotificacionesService, proveedorTransporteCorreo],
})
export class NotificacionesModule {}

export { NotificacionesService } from './notificaciones.service.js';
export {
  TRANSPORTE_CORREO,
  type MensajeCorreo,
  type TransporteCorreo,
} from './transporte-correo.js';
