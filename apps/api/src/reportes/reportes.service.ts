import { BadRequestException, Injectable } from '@nestjs/common';
import { TEXTO_SIN_FECHA_LIMITE } from '@citec/shared';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { aHoraLima, D, inicioDiaLima, redondear } from '../documentos/formato.js';
import { Prisma } from '../generated/prisma/client.js';
import { TipoDiferencia } from '../generated/prisma/enums.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { fechaDia, hoy } from '../tarifario/utiles.js';
import { agregarHojaTabla, Columna, libroABuffer } from './excel-tabla.js';

export const filtroReporte = z.object({
  baseId: z.coerce.number().int().positive('Base no válida').optional(),
  desde: fechaDia.optional(),
  hasta: fechaDia.optional(),
});
export type FiltroReporte = z.infer<typeof filtroReporte>;

export interface ReporteDisponible {
  codigo: string;
  nombre: string;
  descripcion: string;
  ruta: string;
  /** Fecha sobre la que filtran `desde` y `hasta`. */
  fechaFiltro: string;
}

export const REPORTES: ReporteDisponible[] = [
  {
    codigo: 'servicios',
    nombre: 'Servicios',
    descripcion: 'Bolsa de servicios con estado, programación, culminación y montos de control.',
    ruta: '/reportes/servicios.xlsx',
    fechaFiltro: 'Fecha de asignación',
  },
  {
    codigo: 'servicios-pendientes',
    nombre: 'Servicios pendientes',
    descripcion:
      'Servicios que aún no se ejecutan (pendientes, programados y reprogramados), ordenados por fecha límite, con los días que faltan o el atraso.',
    ruta: '/reportes/servicios-pendientes.xlsx',
    fechaFiltro: 'Fecha de asignación',
  },
  {
    codigo: 'valorizaciones',
    nombre: 'Valorizaciones',
    descripcion: 'Versiones de valorización con sus parámetros congelados y totales en USD.',
    ruta: '/reportes/valorizaciones.xlsx',
    fechaFiltro: 'Fecha de creación de la versión',
  },
  {
    codigo: 'diferencias',
    nombre: 'Diferencias',
    descripcion: 'Diferencias Δ1, Δ2 y Δ3 registradas, con su motivo y comentario.',
    ruta: '/reportes/diferencias.xlsx',
    fechaFiltro: 'Fecha de registro de la diferencia',
  },
  {
    codigo: 'cumplimiento-12h',
    nombre: 'Cumplimiento de valorización en plazo',
    descripcion:
      'Por analista (quien registró la culminación): servicios culminados, valorizados dentro del plazo, fuera de plazo y % de cumplimiento.',
    ruta: '/reportes/cumplimiento-12h.xlsx',
    fechaFiltro: 'Fecha de culminación',
  },
];

const NOMBRE_DIFERENCIA: Record<TipoDiferencia, string> = {
  D1: 'Δ1 final − preliminar',
  D2: 'Δ2 presentado − final',
  D3: 'Δ3 aprobado − presentado',
};

const UN_DIA_MS = 24 * 60 * 60 * 1000;
const UNA_HORA_MS = 60 * 60 * 1000;

const fechaHora = (fecha: Date | null) => (fecha ? aHoraLima(fecha) : null);

@Injectable()
export class ReportesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  listar(): ReporteDisponible[] {
    return REPORTES;
  }

  // ───────────── Servicios ─────────────

  async servicios(filtro: FiltroReporte, usuario: UsuarioSesion): Promise<Buffer> {
    this.validar(filtro, usuario);
    const filas = await this.prisma.servicio.findMany({
      where: {
        AND: [
          filtroBase(usuario),
          { baseId: filtro.baseId, anuladoEn: null },
          { fechaAsignacion: this.rangoDia(filtro) },
        ],
      },
      select: {
        codigoActa: true,
        estado: true,
        fechaAsignacion: true,
        fechaLimite: true,
        fechaProgramada: true,
        horaProgramada: true,
        reprogramaciones: true,
        culminadoEn: true,
        valorizadoEn: true,
        fueraDePlazo: true,
        montoPreliminar: true,
        montoFinal: true,
        montoPresentado: true,
        montoAprobado: true,
        instalacion: { select: { numero: true, razonSocial: true, distrito: true } },
        base: { select: { codigo: true } },
        actividad: { select: { nombre: true } },
        cuadrilla: { select: { codigo: true } },
        culminadoPor: { select: { nombre: true } },
      },
      orderBy: [{ fechaAsignacion: 'asc' }, { id: 'asc' }],
    });
    type Fila = (typeof filas)[number];
    const columnas: Columna<Fila>[] = [
      { titulo: 'Código de acta', tipo: 'texto', valor: (f) => f.codigoActa },
      { titulo: 'N.° instalación', tipo: 'texto', valor: (f) => f.instalacion.numero },
      { titulo: 'Razón social', tipo: 'texto', valor: (f) => f.instalacion.razonSocial },
      { titulo: 'Distrito', tipo: 'texto', valor: (f) => f.instalacion.distrito },
      { titulo: 'Base', tipo: 'texto', valor: (f) => f.base.codigo },
      { titulo: 'Actividad principal', tipo: 'texto', valor: (f) => f.actividad.nombre },
      { titulo: 'Estado', tipo: 'texto', valor: (f) => f.estado },
      { titulo: 'Fecha de asignación', tipo: 'fecha', valor: (f) => f.fechaAsignacion },
      {
        titulo: 'Fecha límite',
        tipo: 'fecha',
        valor: (f) => f.fechaLimite ?? TEXTO_SIN_FECHA_LIMITE,
      },
      { titulo: 'Fecha programada', tipo: 'fecha', valor: (f) => f.fechaProgramada },
      { titulo: 'Hora programada', tipo: 'texto', valor: (f) => f.horaProgramada },
      { titulo: 'Cuadrilla', tipo: 'texto', valor: (f) => f.cuadrilla?.codigo },
      { titulo: 'Reprogramaciones', tipo: 'entero', valor: (f) => f.reprogramaciones },
      { titulo: 'Culminado en', tipo: 'fechaHora', valor: (f) => fechaHora(f.culminadoEn) },
      { titulo: 'Culminado por', tipo: 'texto', valor: (f) => f.culminadoPor?.nombre },
      { titulo: 'Valorizado en', tipo: 'fechaHora', valor: (f) => fechaHora(f.valorizadoEn) },
      { titulo: 'Fuera de plazo', tipo: 'texto', valor: (f) => f.fueraDePlazo },
      { titulo: 'Monto preliminar USD', tipo: 'dinero', valor: (f) => f.montoPreliminar },
      { titulo: 'Monto final USD', tipo: 'dinero', valor: (f) => f.montoFinal },
      { titulo: 'Monto presentado USD', tipo: 'dinero', valor: (f) => f.montoPresentado },
      { titulo: 'Monto aprobado USD', tipo: 'dinero', valor: (f) => f.montoAprobado },
    ];
    return this.libro('Servicios', columnas, filas);
  }

  // ───────────── Servicios pendientes (REQ-095) ─────────────

  /**
   * Lo que falta ejecutar: servicios pendientes, programados y reprogramados (no anulados), del
   * más urgente al menos urgente. «Días para el límite» es negativo cuando ya venció.
   */
  async serviciosPendientes(filtro: FiltroReporte, usuario: UsuarioSesion): Promise<Buffer> {
    this.validar(filtro, usuario);
    const filas = await this.prisma.servicio.findMany({
      where: {
        AND: [
          filtroBase(usuario),
          {
            baseId: filtro.baseId,
            anuladoEn: null,
            estado: { in: ['PENDIENTE', 'PROGRAMADO', 'REPROGRAMADO'] },
          },
          { fechaAsignacion: this.rangoDia(filtro) },
        ],
      },
      select: {
        codigoActa: true,
        estado: true,
        prioridad: true,
        fechaAsignacion: true,
        fechaLimite: true,
        fechaProgramada: true,
        horaProgramada: true,
        reprogramaciones: true,
        requiereHomologacion: true,
        estadoHomologacion: true,
        montoPreliminar: true,
        instalacion: {
          select: { numero: true, razonSocial: true, direccion: true, distrito: true },
        },
        base: { select: { codigo: true } },
        actividad: { select: { nombre: true } },
        cuadrilla: { select: { codigo: true } },
      },
      orderBy: [{ fechaLimite: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
    });
    type Fila = (typeof filas)[number];
    const hoyDia = hoy().getTime();
    const diasParaLimite = (f: Fila) =>
      f.fechaLimite ? Math.round((f.fechaLimite.getTime() - hoyDia) / UN_DIA_MS) : null;
    const situacion = (f: Fila) => {
      const dias = diasParaLimite(f);
      if (dias === null) return TEXTO_SIN_FECHA_LIMITE;
      if (dias < 0) return 'Vencido';
      return dias === 0 ? 'Vence hoy' : 'En plazo';
    };
    const columnas: Columna<Fila>[] = [
      { titulo: 'Código de acta', tipo: 'texto', valor: (f) => f.codigoActa },
      { titulo: 'N.° instalación', tipo: 'texto', valor: (f) => f.instalacion.numero },
      { titulo: 'Razón social', tipo: 'texto', valor: (f) => f.instalacion.razonSocial },
      { titulo: 'Dirección', tipo: 'texto', valor: (f) => f.instalacion.direccion },
      { titulo: 'Distrito', tipo: 'texto', valor: (f) => f.instalacion.distrito },
      { titulo: 'Base', tipo: 'texto', valor: (f) => f.base.codigo },
      { titulo: 'Actividad principal', tipo: 'texto', valor: (f) => f.actividad.nombre },
      { titulo: 'Estado', tipo: 'texto', valor: (f) => f.estado },
      { titulo: 'Prioridad', tipo: 'texto', valor: (f) => f.prioridad },
      { titulo: 'Fecha de asignación', tipo: 'fecha', valor: (f) => f.fechaAsignacion },
      {
        titulo: 'Fecha límite',
        tipo: 'fecha',
        valor: (f) => f.fechaLimite ?? TEXTO_SIN_FECHA_LIMITE,
      },
      { titulo: 'Situación', tipo: 'texto', valor: situacion },
      { titulo: 'Días para el límite', tipo: 'entero', valor: diasParaLimite },
      { titulo: 'Fecha programada', tipo: 'fecha', valor: (f) => f.fechaProgramada },
      { titulo: 'Hora programada', tipo: 'texto', valor: (f) => f.horaProgramada },
      { titulo: 'Cuadrilla', tipo: 'texto', valor: (f) => f.cuadrilla?.codigo },
      { titulo: 'Reprogramaciones', tipo: 'entero', valor: (f) => f.reprogramaciones },
      {
        titulo: 'Homologación',
        tipo: 'texto',
        valor: (f) =>
          f.requiereHomologacion ? (f.estadoHomologacion ?? 'PENDIENTE') : 'No requiere',
      },
      { titulo: 'Monto preliminar USD', tipo: 'dinero', valor: (f) => f.montoPreliminar },
    ];
    return this.libro('Servicios pendientes', columnas, filas);
  }

  // ───────────── Valorizaciones ─────────────

  async valorizaciones(filtro: FiltroReporte, usuario: UsuarioSesion): Promise<Buffer> {
    this.validar(filtro, usuario);
    const filas = await this.prisma.versionValorizacion.findMany({
      where: {
        servicio: { AND: [filtroBase(usuario), { baseId: filtro.baseId, anuladoEn: null }] },
        creadoEn: this.rangoInstante(filtro),
      },
      select: {
        numero: true,
        estado: true,
        numeroCotizacion: true,
        creadoEn: true,
        cerradoEn: true,
        tipoCambio: true,
        factorRentabilidad: true,
        recargoPorcentaje: true,
        ingresoUsd: true,
        costoUsd: true,
        margenUsd: true,
        igvUsd: true,
        totalUsd: true,
        creadoPor: { select: { nombre: true } },
        servicio: {
          select: {
            codigoActa: true,
            base: { select: { codigo: true } },
            instalacion: { select: { numero: true, razonSocial: true } },
          },
        },
      },
      orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
    });
    type Fila = (typeof filas)[number];
    const columnas: Columna<Fila>[] = [
      { titulo: 'Código de acta', tipo: 'texto', valor: (f) => f.servicio.codigoActa },
      { titulo: 'N.° instalación', tipo: 'texto', valor: (f) => f.servicio.instalacion.numero },
      { titulo: 'Razón social', tipo: 'texto', valor: (f) => f.servicio.instalacion.razonSocial },
      { titulo: 'Base', tipo: 'texto', valor: (f) => f.servicio.base.codigo },
      { titulo: 'Versión', tipo: 'entero', valor: (f) => f.numero },
      { titulo: 'Estado', tipo: 'texto', valor: (f) => f.estado },
      { titulo: 'N.° cotización', tipo: 'texto', valor: (f) => f.numeroCotizacion },
      { titulo: 'Creada en', tipo: 'fechaHora', valor: (f) => fechaHora(f.creadoEn) },
      { titulo: 'Creada por', tipo: 'texto', valor: (f) => f.creadoPor?.nombre },
      { titulo: 'Cerrada en', tipo: 'fechaHora', valor: (f) => fechaHora(f.cerradoEn) },
      { titulo: 'Tipo de cambio', tipo: 'decimal4', valor: (f) => f.tipoCambio },
      { titulo: 'Factor de rentabilidad', tipo: 'decimal4', valor: (f) => f.factorRentabilidad },
      { titulo: 'Recargo horario %', tipo: 'porcentaje', valor: (f) => f.recargoPorcentaje },
      { titulo: 'Ingreso USD (sin IGV)', tipo: 'dinero', valor: (f) => f.ingresoUsd },
      { titulo: 'Costo USD', tipo: 'dinero', valor: (f) => f.costoUsd },
      { titulo: 'Margen USD', tipo: 'dinero', valor: (f) => f.margenUsd },
      { titulo: 'IGV USD', tipo: 'dinero', valor: (f) => f.igvUsd },
      { titulo: 'Total con IGV USD', tipo: 'dinero', valor: (f) => f.totalUsd },
    ];
    return this.libro('Valorizaciones', columnas, filas);
  }

  // ───────────── Diferencias ─────────────

  async diferencias(filtro: FiltroReporte, usuario: UsuarioSesion): Promise<Buffer> {
    this.validar(filtro, usuario);
    const filas = await this.prisma.diferencia.findMany({
      where: {
        servicio: { AND: [filtroBase(usuario), { baseId: filtro.baseId, anuladoEn: null }] },
        creadoEn: this.rangoInstante(filtro),
      },
      select: {
        tipo: true,
        montoUsd: true,
        comentario: true,
        creadoEn: true,
        motivo: { select: { nombre: true } },
        servicio: {
          select: {
            codigoActa: true,
            base: { select: { codigo: true } },
            instalacion: { select: { numero: true, razonSocial: true } },
          },
        },
      },
      orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
    });
    type Fila = (typeof filas)[number];
    const columnas: Columna<Fila>[] = [
      { titulo: 'Código de acta', tipo: 'texto', valor: (f) => f.servicio.codigoActa },
      { titulo: 'N.° instalación', tipo: 'texto', valor: (f) => f.servicio.instalacion.numero },
      { titulo: 'Razón social', tipo: 'texto', valor: (f) => f.servicio.instalacion.razonSocial },
      { titulo: 'Base', tipo: 'texto', valor: (f) => f.servicio.base.codigo },
      { titulo: 'Tipo', tipo: 'texto', valor: (f) => NOMBRE_DIFERENCIA[f.tipo] },
      { titulo: 'Monto USD', tipo: 'dinero', valor: (f) => f.montoUsd },
      { titulo: 'Motivo', tipo: 'texto', valor: (f) => f.motivo?.nombre },
      { titulo: 'Comentario', tipo: 'texto', valor: (f) => f.comentario },
      { titulo: 'Registrada en', tipo: 'fechaHora', valor: (f) => fechaHora(f.creadoEn) },
    ];
    return this.libro('Diferencias', columnas, filas);
  }

  // ───────────── Cumplimiento de la valorización en plazo (regla R3) ─────────────

  async cumplimiento(
    filtro: FiltroReporte,
    usuario: UsuarioSesion,
    ahora = new Date(),
  ): Promise<Buffer> {
    this.validar(filtro, usuario);
    const horas = await this.parametros.numero('HORAS_VALORIZACION');
    const plazoMs = horas.times(UNA_HORA_MS).toNumber();
    const servicios = await this.prisma.servicio.findMany({
      where: {
        AND: [
          filtroBase(usuario),
          { baseId: filtro.baseId, anuladoEn: null },
          { culminadoEn: { not: null, ...this.rangoInstante(filtro) } },
        ],
      },
      select: {
        id: true,
        codigoActa: true,
        culminadoEn: true,
        valorizadoEn: true,
        fueraDePlazo: true,
        culminadoPorId: true,
        culminadoPor: { select: { nombre: true, usuario: true } },
        base: { select: { codigo: true } },
        instalacion: { select: { numero: true } },
      },
      orderBy: [{ culminadoEn: 'asc' }, { id: 'asc' }],
    });

    type Resultado = 'DENTRO' | 'FUERA' | 'PENDIENTE';
    const detalle = servicios.map((s) => {
      const culminado = s.culminadoEn!;
      const limite = new Date(culminado.getTime() + plazoMs);
      let resultado: Resultado;
      if (s.valorizadoEn) {
        resultado = s.valorizadoEn <= limite && !s.fueraDePlazo ? 'DENTRO' : 'FUERA';
      } else {
        resultado = s.fueraDePlazo || ahora > limite ? 'FUERA' : 'PENDIENTE';
      }
      const horasTranscurridas = s.valorizadoEn
        ? redondear(D(s.valorizadoEn.getTime() - culminado.getTime()).div(UNA_HORA_MS))
        : null;
      return { ...s, limite, resultado, horasTranscurridas };
    });

    interface Resumen {
      analista: string;
      usuario: string | null;
      culminados: number;
      dentro: number;
      fuera: number;
      pendientes: number;
      porcentaje: Prisma.Decimal | null;
    }
    const porAnalista = new Map<number | null, Resumen>();
    for (const d of detalle) {
      const clave = d.culminadoPorId;
      const resumen = porAnalista.get(clave) ?? {
        analista: d.culminadoPor?.nombre ?? 'Sin responsable registrado',
        usuario: d.culminadoPor?.usuario ?? null,
        culminados: 0,
        dentro: 0,
        fuera: 0,
        pendientes: 0,
        porcentaje: null,
      };
      resumen.culminados++;
      if (d.resultado === 'DENTRO') resumen.dentro++;
      else if (d.resultado === 'FUERA') resumen.fuera++;
      else resumen.pendientes++;
      porAnalista.set(clave, resumen);
    }
    const resumenes = [...porAnalista.values()]
      .map((r) => {
        const evaluados = r.dentro + r.fuera;
        return {
          ...r,
          porcentaje: evaluados ? redondear(D(r.dentro).div(evaluados).times(100)) : null,
        };
      })
      .sort((a, b) => a.analista.localeCompare(b.analista, 'es'));

    const h = horas.toFixed();
    const libro = new ExcelJS.Workbook();
    libro.creator = 'CITEC';
    agregarHojaTabla<Resumen>(
      libro,
      'Por analista',
      [
        { titulo: 'Analista', tipo: 'texto', valor: (r) => r.analista },
        { titulo: 'Usuario', tipo: 'texto', valor: (r) => r.usuario },
        { titulo: 'Servicios culminados', tipo: 'entero', valor: (r) => r.culminados },
        { titulo: `Valorizados dentro de ${h} h`, tipo: 'entero', valor: (r) => r.dentro },
        { titulo: 'Fuera de plazo', tipo: 'entero', valor: (r) => r.fuera },
        { titulo: 'Pendientes en plazo', tipo: 'entero', valor: (r) => r.pendientes },
        { titulo: '% de cumplimiento', tipo: 'porcentaje', valor: (r) => r.porcentaje },
      ],
      resumenes,
    );
    const NOMBRE_RESULTADO: Record<Resultado, string> = {
      DENTRO: 'Dentro del plazo',
      FUERA: 'Fuera de plazo',
      PENDIENTE: 'Pendiente en plazo',
    };
    type Detalle = (typeof detalle)[number];
    agregarHojaTabla<Detalle>(
      libro,
      'Detalle',
      [
        { titulo: 'Código de acta', tipo: 'texto', valor: (d) => d.codigoActa },
        { titulo: 'N.° instalación', tipo: 'texto', valor: (d) => d.instalacion.numero },
        { titulo: 'Base', tipo: 'texto', valor: (d) => d.base.codigo },
        {
          titulo: 'Analista',
          tipo: 'texto',
          valor: (d) => d.culminadoPor?.nombre ?? 'Sin responsable registrado',
        },
        { titulo: 'Culminado en', tipo: 'fechaHora', valor: (d) => fechaHora(d.culminadoEn) },
        { titulo: 'Límite para valorizar', tipo: 'fechaHora', valor: (d) => fechaHora(d.limite) },
        { titulo: 'Valorizado en', tipo: 'fechaHora', valor: (d) => fechaHora(d.valorizadoEn) },
        { titulo: 'Horas hasta valorizar', tipo: 'porcentaje', valor: (d) => d.horasTranscurridas },
        { titulo: 'Resultado', tipo: 'texto', valor: (d) => NOMBRE_RESULTADO[d.resultado] },
      ],
      detalle,
    );
    return libroABuffer(libro);
  }

  // ───────────── Apoyo ─────────────

  private validar(filtro: FiltroReporte, usuario: UsuarioSesion) {
    if (filtro.desde && filtro.hasta && filtro.desde > filtro.hasta) {
      throw new BadRequestException('«desde» no puede ser posterior a «hasta»');
    }
    if (filtro.baseId) exigirBase(usuario, filtro.baseId);
  }

  /** Rango sobre una columna `date` (día calendario). */
  private rangoDia(filtro: FiltroReporte): Prisma.DateTimeFilter | undefined {
    if (!filtro.desde && !filtro.hasta) return undefined;
    return { gte: filtro.desde, lte: filtro.hasta };
  }

  /** Rango sobre un instante (timestamp), con los días contados en la hora del Perú. */
  private rangoInstante(filtro: FiltroReporte): Prisma.DateTimeFilter | undefined {
    if (!filtro.desde && !filtro.hasta) return undefined;
    return {
      gte: filtro.desde ? inicioDiaLima(filtro.desde) : undefined,
      lt: filtro.hasta ? inicioDiaLima(new Date(filtro.hasta.getTime() + UN_DIA_MS)) : undefined,
    };
  }

  private async libro<T>(nombre: string, columnas: Columna<T>[], filas: T[]): Promise<Buffer> {
    const libro = new ExcelJS.Workbook();
    libro.creator = 'CITEC';
    agregarHojaTabla(libro, nombre, columnas, filas);
    return libroABuffer(libro);
  }
}
