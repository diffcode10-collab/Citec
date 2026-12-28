import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { Roles, ROLES_ADMIN, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { EstadoNotificacion } from '../generated/prisma/enums.js';
import {
  ConfiguracionCorreoService,
  EditarAviso,
  editarAviso,
  EditarSupervisor,
  editarSupervisor,
  GuardarServidor,
  guardarServidor,
} from './configuracion.service.js';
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
  'documentos-personal',
  'sin-inicio',
  'sin-evidencias',
  'cierre-documentario',
  'vencimientos-instalacion',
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
  constructor(
    private readonly notificaciones: NotificacionesService,
    private readonly configuracion: ConfiguracionCorreoService,
  ) {}

  // ───────────── Configuración (REQ-110) ─────────────

  @Get('servidor')
  servidor() {
    return this.configuracion.leer();
  }

  @Put('servidor')
  guardarServidor(
    @Body(new ZodPipe(guardarServidor)) datos: GuardarServidor,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.configuracion.guardar(datos, autor);
  }

  @Get('avisos')
  avisos() {
    return this.configuracion.avisos();
  }

  @Patch('avisos/:tipo')
  editarAviso(
    @Param('tipo') tipo: string,
    @Body(new ZodPipe(editarAviso)) datos: EditarAviso,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.configuracion.editarAviso(tipo, datos, autor);
  }

  /** Correo del supervisor de Solgas de una base: recibe el escalamiento. */
  @Patch('supervisores/:baseId')
  editarSupervisor(
    @Param('baseId', ParseIntPipe) baseId: number,
    @Body(new ZodPipe(editarSupervisor)) datos: EditarSupervisor,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.configuracion.editarSupervisor(baseId, datos, autor);
  }

  // ───────────── Registro y procesos ─────────────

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
      case 'documentos-personal':
        return this.notificaciones.avisarDocumentosPersonal();
      case 'sin-inicio':
        return this.notificaciones.avisarSinInicio();
      case 'sin-evidencias':
        return this.notificaciones.avisarSinEvidencias();
      case 'cierre-documentario':
        return this.notificaciones.avisarCierreDocumentario();
      case 'vencimientos-instalacion':
        return this.notificaciones.avisarVencimientosInstalacion();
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
