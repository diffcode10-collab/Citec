import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Roles, ROLES_ADMIN, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { EstadoNotificacion } from '../generated/prisma/enums.js';
import { NotificacionesService } from './notificaciones.service.js';

const dia = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato AAAA-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'La fecha no existe');

const consultaNotificaciones = z
  .object({
    estado: z.enum(EstadoNotificacion, 'Estado no válido').optional(),
    tipo: z.string().trim().max(60).optional(),
    desde: dia.optional(),
    hasta: dia.optional(),
    pagina: z.coerce.number().int().min(1).default(1),
    porPagina: z.coerce.number().int().min(1).max(200).default(50),
  })
  .refine((c) => !c.desde || !c.hasta || c.desde <= c.hasta, {
    path: ['hasta'],
    message: '«desde» no puede ser posterior a «hasta»',
  });

const PROCESOS = [
  'plazos-12h',
  'adicionales-pendientes',
  'fechas-limite',
  'stock-bajo-minimo',
  'reintentos',
] as const;
const proceso = z.enum(PROCESOS, `Proceso no válido. Usa: ${PROCESOS.join(', ')}`);

const prueba = z.object({
  correo: z.email('Indica un correo válido').max(160),
});

@Controller('notificaciones')
@Roles(...ROLES_ADMIN)
export class NotificacionesController {
  constructor(private readonly notificaciones: NotificacionesService) {}

  @Get()
  listar(
    @Query(new ZodPipe(consultaNotificaciones)) consulta: z.infer<typeof consultaNotificaciones>,
  ) {
    return this.notificaciones.listar(consulta);
  }

  /** Ejecuta a pedido uno de los procesos programados. */
  @Post('ejecutar/:proceso')
  @HttpCode(200)
  ejecutar(@Param('proceso', new ZodPipe(proceso)) nombre: z.infer<typeof proceso>) {
    switch (nombre) {
      case 'plazos-12h':
        return this.notificaciones.revisarPlazos12h();
      case 'adicionales-pendientes':
        return this.notificaciones.avisarAdicionalesPendientes();
      case 'fechas-limite':
        return this.notificaciones.avisarFechasLimite();
      case 'stock-bajo-minimo':
        return this.notificaciones.avisarStockBajoMinimo();
      case 'reintentos':
        return this.notificaciones.reintentarFallidas();
    }
  }

  /** Envía un correo de prueba con el SMTP configurado y devuelve cómo quedó. */
  @Post('prueba')
  @HttpCode(200)
  prueba(
    @Body(new ZodPipe(prueba)) datos: z.infer<typeof prueba>,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.notificaciones.enviarPrueba(datos.correo, usuario);
  }
}
