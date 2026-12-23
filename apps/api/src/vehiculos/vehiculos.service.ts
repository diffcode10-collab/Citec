import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { alertasVehiculo, errorLecturaOdometro, estadoMantenimiento } from '@citec/shared';
import type { ArchivoRecibido } from '../archivos/almacenamiento.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { OrigenLecturaOdometro } from '../generated/prisma/enums.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { hoyEnPeru, soloFecha } from '../personal/habilitacion.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import {
  CrearVehiculo,
  EditarVehiculo,
  FiltroVehiculos,
  RegistrarMantenimiento,
  RegistrarOdometro,
} from './esquemas.js';

const seleccionVehiculo = {
  id: true,
  placa: true,
  marca: true,
  modelo: true,
  anio: true,
  baseId: true,
  soat: true,
  soatVence: true,
  revisionTecnica: true,
  revisionTecnicaVence: true,
  odometroKm: true,
  ultimoMantenimientoFecha: true,
  ultimoMantenimientoKm: true,
  frecuenciaMantenimientoKm: true,
  activo: true,
  creadoEn: true,
  actualizadoEn: true,
  base: { select: { id: true, codigo: true, nombre: true } },
  soatArchivo: { select: { id: true, nombreOriginal: true, creadoEn: true } },
  revisionTecnicaArchivo: { select: { id: true, nombreOriginal: true, creadoEn: true } },
  cuadrillas: {
    where: { activo: true },
    select: { id: true, codigo: true, nombre: true },
    orderBy: { codigo: 'asc' },
  },
} as const satisfies Prisma.VehiculoSelect;

type VehiculoFila = Prisma.VehiculoGetPayload<{ select: typeof seleccionVehiculo }>;

const seleccionLectura = {
  id: true,
  km: true,
  kmAnterior: true,
  origen: true,
  nota: true,
  registradoEn: true,
  servicio: { select: { id: true, codigoActa: true } },
  usuario: { select: { id: true, nombre: true } },
} as const satisfies Prisma.LecturaOdometroSelect;

interface Umbrales {
  avisoKm: number;
  avisoDias: number;
}

/** Solo lo propio del vehículo, para la bitácora. */
function paraBitacora({
  base: _base,
  cuadrillas: _cuadrillas,
  soatArchivo: _soat,
  revisionTecnicaArchivo: _revision,
  ...resto
}: VehiculoFila) {
  return resto;
}

/** Documentos del vehículo que se adjuntan como archivo (REQ-092). */
export const DOCUMENTOS_VEHICULO = {
  soat: { campo: 'soatArchivoId', nombre: 'SOAT' },
  'revision-tecnica': { campo: 'revisionTecnicaArchivoId', nombre: 'revisión técnica' },
} as const;
export type DocumentoVehiculo = keyof typeof DOCUMENTOS_VEHICULO;

/**
 * Registra una lectura del odómetro dentro de una transacción (REQ-083): no acepta un valor menor
 * que el anterior, actualiza el vehículo y deja el historial y la bitácora. La usa también la
 * culminación del servicio.
 */
export async function registrarLecturaEnTx(
  tx: Tx,
  bitacora: BitacoraService,
  datos: {
    vehiculoId: number;
    km: number;
    origen: OrigenLecturaOdometro;
    servicioId?: number | null;
    nota?: string | null;
    usuarioId: number;
  },
) {
  const vehiculo = await tx.vehiculo.findUnique({
    where: { id: datos.vehiculoId },
    select: { id: true, placa: true, odometroKm: true, activo: true },
  });
  if (!vehiculo) throw new NotFoundException('No se encontró el vehículo');
  if (!vehiculo.activo) throw new ConflictException(`El vehículo ${vehiculo.placa} está inactivo`);
  const error = errorLecturaOdometro(datos.km, vehiculo.odometroKm);
  if (error) throw new BadRequestException({ message: error, errores: { odometroKm: [error] } });
  // Condición sobre el valor leído: dos lecturas a la vez no dejan el odómetro hacia atrás.
  const { count } = await tx.vehiculo.updateMany({
    where: { id: vehiculo.id, odometroKm: vehiculo.odometroKm },
    data: { odometroKm: datos.km },
  });
  if (count === 0) {
    throw new ConflictException('El odómetro cambió mientras se registraba: vuelve a intentarlo');
  }
  const lectura = await tx.lecturaOdometro.create({
    data: {
      vehiculoId: vehiculo.id,
      km: datos.km,
      kmAnterior: vehiculo.odometroKm,
      origen: datos.origen,
      servicioId: datos.servicioId ?? null,
      nota: datos.nota ?? null,
      usuarioId: datos.usuarioId,
    },
    select: seleccionLectura,
  });
  await bitacora.registrar(
    {
      entidad: 'Vehiculo',
      entidadId: vehiculo.id,
      accion: 'ODOMETRO',
      antes: { odometroKm: vehiculo.odometroKm },
      despues: {
        odometroKm: datos.km,
        origen: datos.origen,
        ...(datos.servicioId != null && { servicioId: datos.servicioId }),
      },
      motivo: datos.nota ?? null,
      usuarioId: datos.usuarioId,
    },
    tx,
  );
  return lectura;
}

@Injectable()
export class VehiculosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly parametros: ParametrosService,
    private readonly archivos: ArchivosService,
  ) {}

  /**
   * Adjunta el SOAT o la revisión técnica (REQ-092). Si ya había un archivo, el anterior queda
   * anulado (no se borra) y el nuevo lo reemplaza.
   */
  async subirDocumento(
    id: number,
    tipo: DocumentoVehiculo,
    archivo: ArchivoRecibido | undefined,
    autor: UsuarioSesion,
  ) {
    const { campo, nombre } = DOCUMENTOS_VEHICULO[tipo];
    const vehiculo = await this.prisma.vehiculo.findUnique({
      where: { id },
      select: { baseId: true },
    });
    if (!vehiculo) throw new NotFoundException('No se encontró el vehículo');
    exigirBase(autor, vehiculo.baseId);
    await this.archivos.subirSuelto(archivo, autor, async (tx, archivoId) => {
      const antes = await tx.vehiculo.findUniqueOrThrow({
        where: { id },
        select: { soatArchivoId: true, revisionTecnicaArchivoId: true },
      });
      const anterior = antes[campo];
      await tx.vehiculo.update({ where: { id }, data: { [campo]: archivoId } });
      if (anterior !== null) {
        await tx.archivo.update({
          where: { id: anterior },
          data: {
            anuladoEn: new Date(),
            motivoAnulacion: `Reemplazado por otro archivo de ${nombre}`,
          },
        });
      }
      await this.bitacora.registrar(
        {
          entidad: 'Vehiculo',
          entidadId: id,
          accion: 'ADJUNTAR_DOCUMENTO',
          antes: { [campo]: anterior },
          despues: { [campo]: archivoId },
          usuarioId: autor.id,
        },
        tx,
      );
    });
    return this.obtener(id, autor);
  }

  /** Abre el archivo del SOAT o de la revisión técnica para descargarlo. */
  async abrirDocumento(id: number, tipo: DocumentoVehiculo, usuario: UsuarioSesion) {
    const { campo, nombre } = DOCUMENTOS_VEHICULO[tipo];
    const vehiculo = await this.prisma.vehiculo.findFirst({
      where: { id, ...filtroBase(usuario) },
      select: { soatArchivoId: true, revisionTecnicaArchivoId: true },
    });
    if (!vehiculo) throw new NotFoundException('No se encontró el vehículo');
    const archivoId = vehiculo[campo];
    if (archivoId === null) {
      throw new NotFoundException(`El vehículo no tiene adjunto el archivo de ${nombre}`);
    }
    return this.archivos.abrirSuelto(archivoId);
  }

  /** Umbrales de aviso (parámetros): kilómetros antes del mantenimiento y días antes de vencer. */
  private async umbrales(): Promise<Umbrales> {
    const [avisoKm, avisoDias] = await Promise.all([
      this.parametros.numero('VEHICULO_AVISO_KM_MANTENIMIENTO'),
      this.parametros.numero('VEHICULO_AVISO_DIAS_VENCIMIENTO'),
    ]);
    return { avisoKm: avisoKm.toNumber(), avisoDias: avisoDias.toNumber() };
  }

  /** Vehículo con sus fechas como `AAAA-MM-DD`, el estado del mantenimiento y sus alertas. */
  private presentar(vehiculo: VehiculoFila, umbrales: Umbrales, hoy: string) {
    const fechas = {
      soatVence: soloFecha(vehiculo.soatVence),
      revisionTecnicaVence: soloFecha(vehiculo.revisionTecnicaVence),
      ultimoMantenimientoFecha: soloFecha(vehiculo.ultimoMantenimientoFecha),
    };
    return {
      ...vehiculo,
      ...fechas,
      mantenimiento: estadoMantenimiento({
        odometroKm: vehiculo.odometroKm,
        ultimoMantenimientoKm: vehiculo.ultimoMantenimientoKm,
        frecuenciaKm: vehiculo.frecuenciaMantenimientoKm,
        avisoKm: umbrales.avisoKm,
      }),
      // Un vehículo inactivo no avisa.
      alertas: vehiculo.activo ? alertasVehiculo({ ...vehiculo, ...fechas }, hoy, umbrales) : [],
    };
  }

  async listar(filtro: FiltroVehiculos, usuario: UsuarioSesion) {
    const texto = filtro.q?.trim();
    const [filas, umbrales] = await Promise.all([
      this.prisma.vehiculo.findMany({
        where: {
          AND: [
            filtroBase(usuario),
            { baseId: filtro.baseId, activo: filtro.activo },
            texto
              ? {
                  OR: [
                    { placa: { contains: texto, mode: 'insensitive' } },
                    { marca: { contains: texto, mode: 'insensitive' } },
                    { modelo: { contains: texto, mode: 'insensitive' } },
                  ],
                }
              : {},
          ],
        },
        select: seleccionVehiculo,
        orderBy: [{ baseId: 'asc' }, { placa: 'asc' }],
      }),
      this.umbrales(),
    ]);
    const hoy = hoyEnPeru();
    const lista = filas.map((v) => this.presentar(v, umbrales, hoy));
    return filtro.conAlerta ? lista.filter((v) => v.alertas.length > 0) : lista;
  }

  async obtener(id: number, usuario: UsuarioSesion) {
    const [vehiculo, umbrales] = await Promise.all([
      this.prisma.vehiculo.findFirst({
        where: { id, ...filtroBase(usuario) },
        select: {
          ...seleccionVehiculo,
          lecturas: {
            select: seleccionLectura,
            orderBy: [{ registradoEn: 'desc' }, { id: 'desc' }],
            take: 50,
          },
        },
      }),
      this.umbrales(),
    ]);
    if (!vehiculo) throw new NotFoundException('No se encontró el vehículo');
    const { lecturas, ...resto } = vehiculo;
    return { ...this.presentar(resto, umbrales, hoyEnPeru()), lecturas };
  }

  async crear(datos: CrearVehiculo, autor: UsuarioSesion) {
    exigirBase(autor, datos.baseId);
    return this.prisma.$transaction(async (tx) => {
      const base = await tx.base.findFirst({ where: { id: datos.baseId, activo: true } });
      if (!base) throw new BadRequestException('La base indicada no existe o está inactiva');
      await this.validarPlaca(tx, datos.placa);
      this.validarMantenimiento(datos.odometroKm, datos.ultimoMantenimientoKm ?? null);
      const creado = await tx.vehiculo.create({
        data: {
          placa: datos.placa,
          marca: datos.marca,
          modelo: datos.modelo,
          anio: datos.anio ?? null,
          baseId: datos.baseId,
          soat: datos.soat ?? null,
          soatVence: datos.soatVence ?? null,
          revisionTecnica: datos.revisionTecnica ?? null,
          revisionTecnicaVence: datos.revisionTecnicaVence ?? null,
          odometroKm: datos.odometroKm,
          ultimoMantenimientoFecha: datos.ultimoMantenimientoFecha ?? null,
          ultimoMantenimientoKm: datos.ultimoMantenimientoKm ?? null,
          frecuenciaMantenimientoKm: datos.frecuenciaMantenimientoKm ?? null,
        },
        select: seleccionVehiculo,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Vehiculo',
          entidadId: creado.id,
          accion: 'CREAR',
          despues: paraBitacora(creado),
          usuarioId: autor.id,
        },
        tx,
      );
      return this.presentar(creado, await this.umbrales(), hoyEnPeru());
    });
  }

  /** Datos del vehículo y de sus documentos. El odómetro y el mantenimiento tienen su acción. */
  async editar(id: number, datos: EditarVehiculo, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.vehiculo.findUnique({ where: { id }, select: seleccionVehiculo });
      if (!antes) throw new NotFoundException('No se encontró el vehículo');
      exigirBase(autor, antes.baseId);
      if (datos.placa !== undefined && datos.placa !== antes.placa) {
        await this.validarPlaca(tx, datos.placa);
      }
      const despues = await tx.vehiculo.update({
        where: { id },
        data: datos,
        select: seleccionVehiculo,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Vehiculo',
          entidadId: id,
          accion: 'EDITAR',
          antes: paraBitacora(antes),
          despues: paraBitacora(despues),
          usuarioId: autor.id,
        },
        tx,
      );
      return this.presentar(despues, await this.umbrales(), hoyEnPeru());
    });
  }

  /** Nada se borra: el vehículo se inactiva con motivo (y deja de estar en sus cuadrillas). */
  async cambiarEstado(id: number, activo: boolean, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.vehiculo.findUnique({
        where: { id },
        select: { baseId: true, cuadrillas: { select: { id: true } } },
      });
      if (!antes) throw new NotFoundException('No se encontró el vehículo');
      exigirBase(autor, antes.baseId);
      if (!activo && antes.cuadrillas.length > 0) {
        await tx.cuadrilla.updateMany({ where: { vehiculoId: id }, data: { vehiculoId: null } });
      }
      const despues = await tx.vehiculo.update({
        where: { id },
        data: { activo },
        select: seleccionVehiculo,
      });
      await this.bitacora.registrar(
        {
          entidad: 'Vehiculo',
          entidadId: id,
          accion: activo ? 'ACTIVAR' : 'INACTIVAR',
          motivo,
          ...(!activo &&
            antes.cuadrillas.length > 0 && {
              despues: { cuadrillasSinVehiculo: antes.cuadrillas.map((c) => c.id) },
            }),
          usuarioId: autor.id,
        },
        tx,
      );
      return this.presentar(despues, await this.umbrales(), hoyEnPeru());
    });
  }

  async registrarOdometro(id: number, datos: RegistrarOdometro, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      const vehiculo = await tx.vehiculo.findUnique({ where: { id }, select: { baseId: true } });
      if (!vehiculo) throw new NotFoundException('No se encontró el vehículo');
      exigirBase(autor, vehiculo.baseId);
      await registrarLecturaEnTx(tx, this.bitacora, {
        vehiculoId: id,
        km: datos.km,
        origen: 'MANUAL',
        nota: datos.nota ?? null,
        usuarioId: autor.id,
      });
    });
    return this.obtener(id, autor);
  }

  /**
   * Registra un mantenimiento: fecha, odómetro en que se hizo y, si cambia, cada cuántos
   * kilómetros toca el siguiente. Si el odómetro del mantenimiento es mayor que el actual, queda
   * como lectura.
   */
  async registrarMantenimiento(id: number, datos: RegistrarMantenimiento, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      const antes = await tx.vehiculo.findUnique({
        where: { id },
        select: {
          baseId: true,
          activo: true,
          odometroKm: true,
          ultimoMantenimientoFecha: true,
          ultimoMantenimientoKm: true,
          frecuenciaMantenimientoKm: true,
        },
      });
      if (!antes) throw new NotFoundException('No se encontró el vehículo');
      exigirBase(autor, antes.baseId);
      if (!antes.activo) throw new ConflictException('El vehículo está inactivo');
      if (antes.ultimoMantenimientoKm !== null && datos.km < antes.ultimoMantenimientoKm) {
        const mensaje = `El odómetro del mantenimiento no puede ser menor que el del anterior (${antes.ultimoMantenimientoKm} km)`;
        throw new BadRequestException({ message: mensaje, errores: { km: [mensaje] } });
      }
      if (soloFecha(datos.fecha)! > hoyEnPeru()) {
        const mensaje = 'La fecha del mantenimiento no puede ser futura';
        throw new BadRequestException({ message: mensaje, errores: { fecha: [mensaje] } });
      }
      if (datos.km > antes.odometroKm) {
        await registrarLecturaEnTx(tx, this.bitacora, {
          vehiculoId: id,
          km: datos.km,
          origen: 'MANTENIMIENTO',
          nota: datos.nota ?? null,
          usuarioId: autor.id,
        });
      }
      const cambios = {
        ultimoMantenimientoFecha: datos.fecha,
        ultimoMantenimientoKm: datos.km,
        ...(datos.frecuenciaKm !== undefined && { frecuenciaMantenimientoKm: datos.frecuenciaKm }),
      };
      await tx.vehiculo.update({ where: { id }, data: cambios });
      await this.bitacora.registrar(
        {
          entidad: 'Vehiculo',
          entidadId: id,
          accion: 'MANTENIMIENTO',
          antes: {
            ultimoMantenimientoFecha: soloFecha(antes.ultimoMantenimientoFecha),
            ultimoMantenimientoKm: antes.ultimoMantenimientoKm,
            frecuenciaMantenimientoKm: antes.frecuenciaMantenimientoKm,
          },
          despues: { ...cambios, ultimoMantenimientoFecha: soloFecha(datos.fecha) },
          motivo: datos.nota ?? null,
          usuarioId: autor.id,
        },
        tx,
      );
    });
    return this.obtener(id, autor);
  }

  private async validarPlaca(tx: Tx, placa: string) {
    const repetido = await tx.vehiculo.findUnique({ where: { placa }, select: { id: true } });
    if (repetido) {
      const mensaje = `Ya existe un vehículo con la placa ${placa}`;
      throw new ConflictException({ message: mensaje, errores: { placa: [mensaje] } });
    }
  }

  private validarMantenimiento(odometroKm: number, ultimoMantenimientoKm: number | null) {
    if (ultimoMantenimientoKm !== null && ultimoMantenimientoKm > odometroKm) {
      const mensaje = 'El odómetro del último mantenimiento no puede ser mayor que el actual';
      throw new BadRequestException({
        message: mensaje,
        errores: { ultimoMantenimientoKm: [mensaje] },
      });
    }
  }
}
