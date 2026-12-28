import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { documentosPorVencer, semaforoFechaLimite } from '@citec/shared';
import { z } from 'zod';
import { filtroBase, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { Prisma } from '../generated/prisma/client.js';
import { leerVencimientosInstalacion } from '../instalaciones/vencimientos.js';
import { ParametrosModule, ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { leerAtencion } from './atencion.js';

// Estados en los que el trabajo aún no se concluye: la fecha límite sigue en juego.
// «Ejecutado» ya cumplió y «Cancelado» queda fuera.
const ESTADOS_ABIERTOS = ['PENDIENTE', 'PROGRAMADO', 'REPROGRAMADO', 'OBSERVADO'] as const;

const filtroAlertas = z.object({
  baseId: z.coerce.number().int().positive().optional(),
  /** Lote de importación de Solgas (REQ-042), para el panel de inicio. */
  loteId: z.coerce.number().int().positive().optional(),
  /** `true` para incluir también los servicios sin alerta (semáforo en verde). */
  todos: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
type FiltroAlertas = z.infer<typeof filtroAlertas>;

const seleccion = {
  id: true,
  codigoActa: true,
  estado: true,
  fechaLimite: true,
  fechaProgramada: true,
  cuadrillaId: true,
  requiereHomologacion: true,
  estadoHomologacion: true,
  instalacion: { select: { id: true, numero: true, razonSocial: true } },
  base: { select: { id: true, codigo: true, nombre: true } },
  actividad: { select: { codigo: true, nombre: true } },
  cuadrilla: { select: { id: true, codigo: true, nombre: true } },
} as const satisfies Prisma.ServicioSelect;

const filtroDocumentos = z.object({ baseId: z.coerce.number().int().positive().optional() });

/**
 * Personal activo con SCTR, examen médico o inducción vencidos o por vencer (REQ-111), del más
 * urgente al menos urgente. Lo usan el panel de inicio y el aviso por correo.
 */
export async function leerDocumentosPorVencer(
  prisma: PrismaService,
  where: Prisma.PersonaWhereInput,
  hoy: string,
  umbrales: number[],
) {
  const personas = await prisma.persona.findMany({
    where: { AND: [where, { activo: true }] },
    select: {
      id: true,
      nombres: true,
      apellidos: true,
      baseId: true,
      base: { select: { id: true, codigo: true, nombre: true } },
      sctrVence: true,
      examenMedicoVence: true,
      induccionVence: true,
    },
    orderBy: [{ apellidos: 'asc' }, { nombres: 'asc' }],
  });
  return personas
    .flatMap(({ sctrVence, examenMedicoVence, induccionVence, ...persona }) => {
      const fechas = { sctrVence, examenMedicoVence, induccionVence };
      const documentos = documentosPorVencer(fechas, hoy, umbrales).map((d) => ({
        ...d,
        vence: fechas[d.campo]!.toISOString().slice(0, 10),
      }));
      return documentos.length > 0 ? [{ ...persona, documentos }] : [];
    })
    .sort((a, b) => a.documentos[0]!.dias - b.documentos[0]!.dias);
}

@Injectable()
export class AlertasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  /**
   * Semáforo de fecha límite de los servicios abiertos. Por defecto solo los que tienen alerta
   * (vencidos o dentro de los días de anticipación configurados), ordenados del más urgente al
   * menos urgente. Respeta las bases del usuario.
   */
  async listar(filtro: FiltroAlertas, usuario: UsuarioSesion) {
    const umbrales = await this.parametros.listaNumeros('DIAS_ALERTA_FECHA_LIMITE');
    const hoy = hoyEnLima();
    const servicios = await this.prisma.servicio.findMany({
      where: {
        AND: [
          filtroBase(usuario),
          {
            baseId: filtro.baseId,
            loteId: filtro.loteId,
            anuladoEn: null,
            estado: { in: [...ESTADOS_ABIERTOS] },
          },
          // Sin fecha límite no hay semáforo (REQ-054): esos servicios no generan alertas.
          { fechaLimite: { not: null } },
        ],
      },
      select: seleccion,
      orderBy: { fechaLimite: 'asc' },
    });

    const conSemaforo = servicios.flatMap((servicio) => {
      const semaforo = semaforoFechaLimite(servicio.fechaLimite, hoy, umbrales);
      return semaforo ? [{ ...servicio, semaforo }] : [];
    });
    const resultado = filtro.todos
      ? conSemaforo
      : conSemaforo.filter((s) => s.semaforo.nivel !== 'NORMAL');
    // Más urgente primero: los vencidos (días negativos) encabezan la lista.
    resultado.sort((a, b) => a.semaforo.dias - b.semaforo.dias);
    return resultado;
  }

  /** Sin inicio, sin evidencias y acta pendiente, en las bases del usuario (REQ-120). */
  atencion(baseId: number | undefined, usuario: UsuarioSesion, ahora = new Date()) {
    return leerAtencion(
      this.prisma,
      this.parametros,
      { AND: [filtroBase(usuario), { baseId }] },
      ahora,
    );
  }

  /** Preventivos, recertificaciones e inspecciones por vencer (REQ-121). */
  async instalaciones(baseId: number | undefined, usuario: UsuarioSesion) {
    return leerVencimientosInstalacion(
      this.prisma,
      { AND: [filtroBase(usuario), { baseId }] },
      hoyEnLima(),
      await this.parametros.listaNumeros('DIAS_AVISO_INSTALACIONES'),
    );
  }

  /** Documentos del personal vencidos o por vencer, en las bases del usuario (REQ-111). */
  async documentos(baseId: number | undefined, usuario: UsuarioSesion) {
    const umbrales = await this.parametros.listaNumeros('DIAS_AVISO_DOCUMENTOS');
    return leerDocumentosPorVencer(
      this.prisma,
      { AND: [filtroBase(usuario), { baseId }] },
      hoyEnLima(),
      umbrales,
    );
  }
}

@Controller('alertas')
export class AlertasController {
  constructor(private readonly alertas: AlertasService) {}

  @Get()
  listar(
    @Query(new ZodPipe(filtroAlertas)) filtro: FiltroAlertas,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.alertas.listar(filtro, usuario);
  }

  @Get('atencion')
  atencion(
    @Query(new ZodPipe(filtroDocumentos)) filtro: z.infer<typeof filtroDocumentos>,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.alertas.atencion(filtro.baseId, usuario);
  }

  @Get('instalaciones')
  instalaciones(
    @Query(new ZodPipe(filtroDocumentos)) filtro: z.infer<typeof filtroDocumentos>,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.alertas.instalaciones(filtro.baseId, usuario);
  }

  @Get('documentos')
  documentos(
    @Query(new ZodPipe(filtroDocumentos)) filtro: z.infer<typeof filtroDocumentos>,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.alertas.documentos(filtro.baseId, usuario);
  }
}

@Module({
  imports: [ParametrosModule],
  controllers: [AlertasController],
  providers: [AlertasService],
  exports: [AlertasService],
})
export class AlertasModule {}
