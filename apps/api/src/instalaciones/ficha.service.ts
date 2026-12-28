import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ejecutadoATiempo,
  NOMBRE_VENCIMIENTO_INSTALACION,
  porcentaje,
  semaforoFechaLimite,
  TIPOS_VENCIMIENTO_INSTALACION,
} from '@citec/shared';
import { z } from 'zod';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { filtroBase, ROLES_CON_MONTOS, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { aDia, fechaDia } from '../tarifario/utiles.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { InstalacionesService } from './instalaciones.service.js';
import { VENCIMIENTO_VIGENTE } from './vencimientos.js';

/** Documentos que se listan: los más recientes de todos sus servicios. */
const MAXIMO_DOCUMENTOS = 100;

const nota = z
  .string()
  .trim()
  .max(300, 'Máximo 300 caracteres')
  .transform((v) => v || null)
  .nullish();

export const registrarVencimiento = z.object({
  tipo: z.enum(TIPOS_VENCIMIENTO_INSTALACION, { error: 'Elige qué vence' }),
  tanqueId: z.number().int().positive().nullish(),
  vence: fechaDia,
  nota,
});
export type RegistrarVencimiento = z.infer<typeof registrarVencimiento>;

export const realizarVencimiento = z
  .object({
    realizadoEn: fechaDia,
    /** Fecha del siguiente; sin ella no se programa otro. */
    proximoVence: fechaDia.nullish(),
  })
  .refine((d) => !d.proximoVence || d.proximoVence > d.realizadoEn, {
    path: ['proximoVence'],
    message: 'El siguiente debe ser posterior al día en que se realizó',
  });
export type RealizarVencimiento = z.infer<typeof realizarVencimiento>;

const seleccionVencimiento = {
  id: true,
  tipo: true,
  vence: true,
  nota: true,
  realizadoEn: true,
  tanque: { select: { id: true, serie: true } },
} as const satisfies Prisma.VencimientoInstalacionSelect;

/** Ficha de la instalación: datos, historial de servicios, documentos y vencimientos (REQ-121). */
@Injectable()
export class FichaInstalacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly instalaciones: InstalacionesService,
    private readonly parametros: ParametrosService,
  ) {}

  async leer(id: number, usuario: UsuarioSesion) {
    // Aplica las bases del usuario: 404 si la instalación no es suya.
    const instalacion = await this.instalaciones.obtener(id, usuario);
    const verMontos = ROLES_CON_MONTOS.includes(usuario.rol);
    // Un servicio puede haberse atendido desde otra base: el usuario solo ve los de las suyas.
    const susServicios = { instalacionId: id, anuladoEn: null, ...filtroBase(usuario) };
    const [servicios, documentos, vencimientos, umbrales] = await Promise.all([
      this.prisma.servicio.findMany({
        where: susServicios,
        orderBy: [{ fechaAsignacion: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          codigoActa: true,
          estado: true,
          fechaAsignacion: true,
          fechaLimite: true,
          fechaProgramada: true,
          culminadoEn: true,
          reprogramaciones: true,
          montoPreliminar: true,
          montoFinal: true,
          actividad: { select: { nombre: true } },
          tanque: { select: { serie: true } },
        },
      }),
      this.prisma.archivo.findMany({
        where: { anuladoEn: null, servicio: susServicios },
        orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
        take: MAXIMO_DOCUMENTOS,
        select: {
          id: true,
          nombreOriginal: true,
          creadoEn: true,
          tipoDocumento: { select: { nombre: true } },
          servicio: { select: { id: true, codigoActa: true } },
        },
      }),
      this.prisma.vencimientoInstalacion.findMany({
        where: { instalacionId: id, anuladoEn: null },
        orderBy: [{ vence: 'asc' }, { id: 'asc' }],
        select: seleccionVencimiento,
      }),
      this.parametros.listaNumeros('DIAS_AVISO_INSTALACIONES'),
    ]);

    const hoy = hoyEnLima();
    const aTiempo = servicios.map((s) => ejecutadoATiempo({ ...s, diasDelPlan: null }));
    const ejecutados = aTiempo.filter((v) => v !== null).length;
    const total = servicios.reduce(
      (suma, s) => suma.plus(s.montoFinal ?? s.montoPreliminar ?? 0),
      new Prisma.Decimal(0),
    );
    return {
      ...instalacion,
      indicadores: {
        servicios: servicios.length,
        ejecutados,
        reprogramaciones: servicios.reduce((suma, s) => suma + s.reprogramaciones, 0),
        /** Ejecutados hasta su fecha límite, sobre los ejecutados. */
        cumplimiento: porcentaje(aTiempo.filter(Boolean).length, ejecutados),
        ...(verMontos && { montoTotal: total }),
      },
      servicios: servicios.map(({ montoPreliminar, montoFinal, ...s }) => ({
        ...s,
        ...(verMontos && {
          monto: montoFinal ?? montoPreliminar,
          montoEsFinal: montoFinal !== null,
        }),
      })),
      documentos,
      vencimientos: vencimientos.map((v) => ({
        ...v,
        vence: aDia(v.vence),
        realizadoEn: v.realizadoEn && aDia(v.realizadoEn),
        semaforo: v.realizadoEn ? null : semaforoFechaLimite(v.vence, hoy, umbrales),
      })),
    };
  }

  // ───────────── Vencimientos ─────────────

  async registrar(id: number, datos: RegistrarVencimiento, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      await this.bloquear(tx, id, autor);
      await this.crear(tx, id, datos, autor);
    });
    return this.leer(id, autor);
  }

  /** Se hizo el trabajo: cierra el vencimiento y, si se indica, registra el siguiente. */
  async realizar(
    id: number,
    vencimientoId: number,
    datos: RealizarVencimiento,
    autor: UsuarioSesion,
  ) {
    if (aDia(datos.realizadoEn) > hoyEnLima()) {
      throw new BadRequestException('El día en que se realizó no puede ser futuro');
    }
    await this.prisma.$transaction(async (tx) => {
      await this.bloquear(tx, id, autor);
      const vigente = await this.exigirVigente(tx, id, vencimientoId);
      await tx.vencimientoInstalacion.update({
        where: { id: vencimientoId },
        data: { realizadoEn: datos.realizadoEn },
      });
      await this.anotar(
        tx,
        vencimientoId,
        'REALIZAR',
        {
          antes: { vence: aDia(vigente.vence) },
          despues: { realizadoEn: aDia(datos.realizadoEn) },
        },
        autor,
      );
      if (datos.proximoVence) {
        await this.crear(
          tx,
          id,
          { tipo: vigente.tipo, tanqueId: vigente.tanque?.id, vence: datos.proximoVence },
          autor,
        );
      }
    });
    return this.leer(id, autor);
  }

  async anular(id: number, vencimientoId: number, motivo: string, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      await this.bloquear(tx, id, autor);
      const antes = await this.exigirVigente(tx, id, vencimientoId);
      await tx.vencimientoInstalacion.update({
        where: { id: vencimientoId },
        data: { anuladoEn: new Date(), motivoAnulacion: motivo },
      });
      await this.anotar(tx, vencimientoId, 'ANULAR', { antes, motivo }, autor);
    });
    return this.leer(id, autor);
  }

  private async crear(
    tx: Tx,
    instalacionId: number,
    datos: { tipo: string; tanqueId?: number | null; vence: Date; nota?: string | null },
    autor: UsuarioSesion,
  ) {
    const tanqueId = datos.tanqueId ?? null;
    if (
      tanqueId !== null &&
      !(await tx.tanque.findFirst({ where: { id: tanqueId, instalacionId, activo: true } }))
    ) {
      throw new BadRequestException('El tanque no es de esta instalación o está inactivo');
    }
    const repetido = await tx.vencimientoInstalacion.findFirst({
      where: { ...VENCIMIENTO_VIGENTE, instalacionId, tanqueId, tipo: datos.tipo },
      select: { vence: true },
    });
    if (repetido) {
      const nombre =
        NOMBRE_VENCIMIENTO_INSTALACION[datos.tipo as keyof typeof NOMBRE_VENCIMIENTO_INSTALACION];
      throw new ConflictException(
        `Ya hay un vencimiento de «${nombre}» pendiente (${aDia(repetido.vence)}). ` +
          'Márcalo como realizado o anúlalo antes de registrar otro',
      );
    }
    const creado = await tx.vencimientoInstalacion.create({
      data: {
        instalacionId,
        tanqueId,
        tipo: datos.tipo,
        vence: datos.vence,
        nota: datos.nota ?? null,
        registradoPorId: autor.id,
      },
      select: seleccionVencimiento,
    });
    await this.anotar(tx, creado.id, 'CREAR', { despues: { instalacionId, ...creado } }, autor);
  }

  /** Revisa el acceso y bloquea la instalación: dos registros a la vez no duplican. */
  private async bloquear(tx: Tx, id: number, usuario: UsuarioSesion) {
    const instalacion = await tx.instalacion.findFirst({
      where: { id, ...filtroBase(usuario) },
      select: { activo: true },
    });
    if (!instalacion) throw new NotFoundException('No se encontró la instalación');
    if (!instalacion.activo) throw new ConflictException('La instalación está inactiva');
    await tx.$queryRaw`SELECT "id" FROM "instalacion" WHERE "id" = ${id} FOR UPDATE`;
  }

  private async exigirVigente(tx: Tx, instalacionId: number, id: number) {
    const vencimiento = await tx.vencimientoInstalacion.findFirst({
      where: { id, instalacionId },
      select: { ...seleccionVencimiento, anuladoEn: true },
    });
    if (!vencimiento) throw new NotFoundException('No se encontró el vencimiento');
    if (vencimiento.anuladoEn) throw new ConflictException('El vencimiento está anulado');
    if (vencimiento.realizadoEn) throw new ConflictException('El vencimiento ya se realizó');
    return vencimiento;
  }

  private anotar(
    tx: Tx,
    id: number,
    accion: string,
    cambio: { antes?: unknown; despues?: unknown; motivo?: string },
    autor: UsuarioSesion,
  ) {
    return this.bitacora.registrar(
      { entidad: 'VencimientoInstalacion', entidadId: id, accion, ...cambio, usuarioId: autor.id },
      tx,
    );
  }
}
