import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificacionesService } from './notificaciones.service.js';
import { EN_PRUEBAS } from './transporte-correo.js';

const ZONA = 'America/Lima';

/**
 * Tareas programadas de las notificaciones (hora de Lima). Requieren `ScheduleModule.forRoot()`.
 * No corren en pruebas: allí se llama directamente a los métodos de `NotificacionesService`.
 * Ninguna lanza: los errores quedan en el log.
 */
@Injectable()
export class NotificacionesCron {
  private readonly logger = new Logger(NotificacionesCron.name);

  constructor(private readonly notificaciones: NotificacionesService) {}

  /** Regla R3: cada 10 minutos. */
  @Cron('0 */10 * * * *', {
    name: 'notificaciones-plazo-12h',
    timeZone: ZONA,
    disabled: EN_PRUEBAS,
  })
  plazos12h() {
    return this.ejecutar('reloj de 12 h', () => this.notificaciones.revisarPlazos12h());
  }

  /** Lunes a viernes a las 08:00. */
  @Cron('0 0 8 * * 1-5', {
    name: 'notificaciones-adicionales-pendientes',
    timeZone: ZONA,
    disabled: EN_PRUEBAS,
  })
  adicionalesPendientes() {
    return this.ejecutar('adicionales pendientes', () =>
      this.notificaciones.avisarAdicionalesPendientes(),
    );
  }

  /** Todos los días a las 07:30. */
  @Cron('0 30 7 * * *', {
    name: 'notificaciones-fecha-limite',
    timeZone: ZONA,
    disabled: EN_PRUEBAS,
  })
  fechasLimite() {
    return this.ejecutar('fecha límite', () => this.notificaciones.avisarFechasLimite());
  }

  /** REQ-111: todos los días a las 07:35. */
  @Cron('0 35 7 * * *', {
    name: 'notificaciones-documentos-personal',
    timeZone: ZONA,
    disabled: EN_PRUEBAS,
  })
  documentosPersonal() {
    return this.ejecutar('documentos del personal', () =>
      this.notificaciones.avisarDocumentosPersonal(),
    );
  }

  /** REQ-120: cada 15 minutos. Los trabajos nocturnos también cuentan. */
  @Cron('0 3,18,33,48 * * * *', {
    name: 'notificaciones-sin-inicio',
    timeZone: ZONA,
    disabled: EN_PRUEBAS,
  })
  sinInicio() {
    return this.ejecutar('sin inicio', () => this.notificaciones.avisarSinInicio());
  }

  /** REQ-147: cada 15 minutos, por si la grúa no entró desde la ficha. */
  @Cron('0 8,23,38,53 * * * *', {
    name: 'notificaciones-grua-solicitada',
    timeZone: ZONA,
    disabled: EN_PRUEBAS,
  })
  gruaSolicitada() {
    return this.ejecutar('grúa solicitada', () => this.notificaciones.avisarGruasSolicitadas());
  }

  /** REQ-120: todos los días a las 07:50. */
  @Cron('0 50 7 * * *', {
    name: 'notificaciones-sin-evidencias',
    timeZone: ZONA,
    disabled: EN_PRUEBAS,
  })
  sinEvidencias() {
    return this.ejecutar('sin evidencias', () => this.notificaciones.avisarSinEvidencias());
  }

  /** REQ-121: todos los días a las 07:55. */
  @Cron('0 55 7 * * *', {
    name: 'notificaciones-vencimientos-instalacion',
    timeZone: ZONA,
    disabled: EN_PRUEBAS,
  })
  vencimientosInstalacion() {
    return this.ejecutar('vencimientos de instalaciones', () =>
      this.notificaciones.avisarVencimientosInstalacion(),
    );
  }

  /** REQ-119: todos los días a las 07:40. */
  @Cron('0 40 7 * * *', {
    name: 'notificaciones-cierre-documentario',
    timeZone: ZONA,
    disabled: EN_PRUEBAS,
  })
  cierreDocumentario() {
    return this.ejecutar('cierre documentario', () =>
      this.notificaciones.avisarCierreDocumentario(),
    );
  }

  /** REQ-067: lunes a viernes a las 07:45. */
  @Cron('0 45 7 * * 1-5', {
    name: 'notificaciones-stock-bajo-minimo',
    timeZone: ZONA,
    disabled: EN_PRUEBAS,
  })
  stockBajoMinimo() {
    return this.ejecutar('stock bajo el mínimo', () => this.notificaciones.avisarStockBajoMinimo());
  }

  /** REQ-122: cada 5 minutos. No hace nada mientras ninguna etapa esté activa. */
  @Cron('30 */5 * * * *', {
    name: 'notificaciones-clientes',
    timeZone: ZONA,
    disabled: EN_PRUEBAS,
  })
  clientes() {
    return this.ejecutar('avisos al cliente', () => this.notificaciones.avisarClientes());
  }

  /** Reintento de los envíos fallidos: a los minutos 5 y 35 de cada hora. */
  @Cron('0 5,35 * * * *', {
    name: 'notificaciones-reintentos',
    timeZone: ZONA,
    disabled: EN_PRUEBAS,
  })
  reintentos() {
    return this.ejecutar('reintentos', () => this.notificaciones.reintentarFallidas());
  }

  private async ejecutar(nombre: string, proceso: () => Promise<unknown>): Promise<void> {
    if (EN_PRUEBAS) return;
    try {
      const resultado = await proceso();
      this.logger.log(`Notificaciones, ${nombre}: ${JSON.stringify(resultado)}`);
    } catch (error) {
      this.logger.error(
        `Falló el proceso de notificaciones «${nombre}»: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
