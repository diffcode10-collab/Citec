import { Injectable, NotFoundException } from '@nestjs/common';
import { claveCuadrillaArmada, textoMaterial } from '@citec/shared';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { presentarPersonal, seleccionPersonalDia } from '../programacion/personal.js';
import { DIAS_VIGENTES } from '../programacion/resumen.js';
import { DemandaMaterialesService } from '../ejecucion/demanda-materiales.service.js';
import { D } from './formato.js';
import { PdfService } from './pdf.service.js';
import {
  CuadrillaFormato,
  FO_OP_07,
  FO_OP_08,
  htmlDiaria,
  htmlSemanal,
  ServicioFormato,
} from './plantillas/programacion.html.js';
import { htmlPrevalorizacion } from './plantillas/prevalorizacion.html.js';
import { excelPrevalorizacion } from './prevalorizacion.excel.js';
import { excelDiaria, excelSemanal } from './programacion.excel.js';
import { armarFicha, FichaPrevalorizacion, seleccionFicha } from './prevalorizacion.js';

const UN_DIA_MS = 24 * 60 * 60 * 1000;

/** Lunes de la semana (lunes a domingo) que contiene el día indicado. */
export function lunesDeLaSemana(fecha: Date): Date {
  const dow = fecha.getUTCDay();
  const desplazamiento = dow === 0 ? -6 : 1 - dow;
  return new Date(fecha.getTime() + desplazamiento * UN_DIA_MS);
}

const seleccionServicioFormato = {
  id: true,
  prioridad: true,
  codigoActa: true,
  indicaciones: true,
  requiereHomologacion: true,
  estadoHomologacion: true,
  coordinadoConCliente: true,
  cuadrillaId: true,
  actividad: { select: { nombre: true } },
  codigoServicio: { select: { codigo: true, nombre: true } },
  tanque: { select: { serie: true, capacidadGal: true } },
  instalacion: {
    select: {
      numero: true,
      razonSocial: true,
      direccion: true,
      distrito: true,
      ubigeo: true,
      contactoNombre: true,
      contactoTelefono: true,
    },
  },
} as const satisfies Prisma.ServicioSelect;

/** Día programado (REQ-057) con su servicio: los formatos muestran una fila por día. */
const seleccionDiaFormato = {
  fecha: true,
  numero: true,
  horaInicio: true,
  horaFin: true,
  horasEstimadas: true,
  // REQ-080 y REQ-087: cuadrilla del día, cuadrilla armada y vehículo elegido al programar.
  cuadrillaId: true,
  armada: true,
  vehiculo: { select: { placa: true } },
  personal: seleccionPersonalDia,
  servicio: {
    select: {
      ...seleccionServicioFormato,
      _count: { select: { dias: { where: { estado: { in: DIAS_VIGENTES } } } } },
    },
  },
} as const satisfies Prisma.ServicioDiaSelect;

type RegistroDiaFormato = Prisma.ServicioDiaGetPayload<{ select: typeof seleccionDiaFormato }>;

function aServicioFormato(dia: RegistroDiaFormato): ServicioFormato {
  const s = dia.servicio;
  return {
    id: s.id,
    fecha: dia.fecha,
    hora: dia.horaInicio,
    horaFin: dia.horaFin,
    numeroDia: dia.numero,
    totalDias: s._count.dias,
    prioridad: s.prioridad,
    // REQ-059: el personal asignado ese día (la cuadrilla real del día).
    personal: presentarPersonal(dia.personal).map((p) => ({
      nombre: p.nombre,
      cargo: p.cargo,
      esLider: p.esLider,
    })),
    duracionHoras: dia.horasEstimadas ? D(dia.horasEstimadas) : null,
    codigoActa: s.codigoActa,
    numeroInstalacion: s.instalacion.numero,
    razonSocial: s.instalacion.razonSocial,
    direccion: s.instalacion.direccion,
    distrito: s.instalacion.distrito,
    ubigeo: s.instalacion.ubigeo,
    contactoNombre: s.instalacion.contactoNombre,
    contactoTelefono: s.instalacion.contactoTelefono,
    serieTanque: s.tanque?.serie ?? null,
    capacidadTanqueGal: s.tanque ? D(s.tanque.capacidadGal) : null,
    actividad: s.actividad.nombre,
    alcance: s.codigoServicio ? `${s.codigoServicio.codigo} · ${s.codigoServicio.nombre}` : null,
    indicaciones: s.indicaciones,
    requiereHomologacion: s.requiereHomologacion,
    estadoHomologacion: s.estadoHomologacion,
    coordinadoConCliente: s.coordinadoConCliente,
  };
}

@Injectable()
export class DocumentosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pdf: PdfService,
    private readonly demanda: DemandaMaterialesService,
  ) {}

  // ───────────── REQ-021: prevalorización ─────────────

  /** Ficha de la versión (exige permiso sobre la base del servicio). */
  async ficha(versionId: number, usuario: UsuarioSesion): Promise<FichaPrevalorizacion> {
    const registro = await this.prisma.versionValorizacion.findUnique({
      where: { id: versionId },
      select: seleccionFicha,
    });
    if (!registro) throw new NotFoundException('No se encontró la valorización');
    exigirBase(usuario, registro.servicio.baseId);
    return armarFicha(registro);
  }

  async pdfPrevalorizacion(versionId: number, usuario: UsuarioSesion) {
    const ficha = await this.ficha(versionId, usuario);
    const archivo = await this.pdf.generar(htmlPrevalorizacion(ficha), {
      pie: `Ficha de control operativo · Acta ${ficha.cabecera.codigoActa} · ${ficha.numeroCotizacion ?? `versión ${ficha.numeroVersion}`}`,
    });
    return { ficha, archivo };
  }

  async excelPrevalorizacion(versionId: number, usuario: UsuarioSesion) {
    const ficha = await this.ficha(versionId, usuario);
    return { ficha, archivo: await excelPrevalorizacion(ficha) };
  }

  // ───────────── REQ-041: formatos de programación ─────────────

  /** FO-OP-07: grilla de lunes a sábado por cuadrilla. */
  async pdfSemanal(baseId: number, semana: Date, usuario: UsuarioSesion) {
    const { datos, nombre } = await this.datosSemanal(baseId, semana, usuario);
    const archivo = await this.pdf.generar(htmlSemanal(datos), {
      horizontal: true,
      pie: `${FO_OP_07} · Programación semanal · Base ${datos.base}`,
    });
    return { archivo, nombre };
  }

  /** FO-OP-07 en Excel, con lo mismo que el PDF (REQ-126). */
  async excelSemanal(baseId: number, semana: Date, usuario: UsuarioSesion) {
    const { datos, nombre } = await this.datosSemanal(baseId, semana, usuario);
    return { archivo: await excelSemanal(datos), nombre };
  }

  /** FO-OP-08: detalle del día por cuadrilla (equipo y servicios). */
  async pdfDiaria(baseId: number, fecha: Date, usuario: UsuarioSesion) {
    const { datos, nombre } = await this.datosDiaria(baseId, fecha, usuario);
    const archivo = await this.pdf.generar(htmlDiaria(datos), {
      horizontal: true,
      pie: `${FO_OP_08} · Programación diaria · Base ${datos.base}`,
    });
    return { archivo, nombre };
  }

  /** FO-OP-08 en Excel, con lo mismo que el PDF (REQ-126). */
  async excelDiaria(baseId: number, fecha: Date, usuario: UsuarioSesion) {
    const { datos, nombre } = await this.datosDiaria(baseId, fecha, usuario);
    return { archivo: await excelDiaria(datos), nombre };
  }

  private async datosSemanal(baseId: number, semana: Date, usuario: UsuarioSesion) {
    const base = await this.baseConPermiso(baseId, usuario);
    const lunes = lunesDeLaSemana(semana);
    const dias = Array.from({ length: 6 }, (_, i) => new Date(lunes.getTime() + i * UN_DIA_MS));
    const cuadrillas = await this.cuadrillasConServicios(baseId, dias[0]!, dias[5]!, usuario, true);
    return {
      datos: { base: base.etiqueta, dias, cuadrillas, generadoEn: new Date() },
      nombre: `${FO_OP_07}-${base.codigo}-${lunes.toISOString().slice(0, 10)}`,
    };
  }

  private async datosDiaria(baseId: number, fecha: Date, usuario: UsuarioSesion) {
    const base = await this.baseConPermiso(baseId, usuario);
    const cuadrillas = await this.cuadrillasConServicios(baseId, fecha, fecha, usuario, false);
    const material = new Map(
      (await this.demanda.delDia(baseId, fecha, usuario)).map((m) => [
        m.servicioId,
        textoMaterial(m),
      ]),
    );
    return {
      datos: {
        base: base.etiqueta,
        fecha,
        cuadrillas: cuadrillas.map((c) => ({
          ...c,
          servicios: c.servicios.map((s) => ({ ...s, material: material.get(s.id) })),
        })),
        generadoEn: new Date(),
      },
      nombre: `${FO_OP_08}-${base.codigo}-${fecha.toISOString().slice(0, 10)}`,
    };
  }

  private async baseConPermiso(baseId: number, usuario: UsuarioSesion) {
    const base = await this.prisma.base.findUnique({ where: { id: baseId } });
    if (!base) throw new NotFoundException('No se encontró la base');
    exigirBase(usuario, base.id);
    return { codigo: base.codigo, etiqueta: `${base.codigo} · ${base.nombre}` };
  }

  /**
   * Días programados de la base en el rango (REQ-057: una fila por día), agrupados por cuadrilla
   * (misma consulta que la agenda: días vigentes de servicios no anulados, con cuadrilla; además
   * se omiten los cancelados).
   */
  private async cuadrillasConServicios(
    baseId: number,
    desde: Date,
    hasta: Date,
    usuario: UsuarioSesion,
    incluirVacias: boolean,
  ): Promise<CuadrillaFormato[]> {
    const dias = await this.prisma.servicioDia.findMany({
      where: {
        fecha: { gte: desde, lte: hasta },
        estado: { in: DIAS_VIGENTES },
        // REQ-087: también los días con cuadrilla armada (sin cuadrilla del maestro).
        OR: [
          { cuadrillaId: { not: null } },
          { armada: true },
          { servicio: { cuadrillaId: { not: null } } },
        ],
        servicio: {
          AND: [filtroBase(usuario), { baseId }, { anuladoEn: null, estado: { not: 'CANCELADO' } }],
        },
      },
      select: seleccionDiaFormato,
      // A igual hora, Alta primero (el enum va de Baja a Alta) y los que no tienen prioridad al final.
      orderBy: [
        { fecha: 'asc' },
        { horaInicio: 'asc' },
        { servicio: { prioridad: { sort: 'desc', nulls: 'last' } } },
        { servicioId: 'asc' },
      ],
    });
    // La cuadrilla de un día: la suya (REQ-080) o la del servicio; `null` si es armada.
    const cuadrillaDe = (d: RegistroDiaFormato) =>
      d.cuadrillaId ?? (d.armada ? null : d.servicio.cuadrillaId);
    const ids = [...new Set(dias.map(cuadrillaDe).filter((id): id is number => id !== null))];
    const cuadrillas = await this.prisma.cuadrilla.findMany({
      where: {
        baseId,
        OR: incluirVacias ? [{ activo: true }, { id: { in: ids } }] : [{ id: { in: ids } }],
      },
      select: {
        id: true,
        codigo: true,
        nombre: true,
        placaUnidad: true,
        lider: { select: { nombres: true, apellidos: true } },
        integrantes: {
          select: {
            persona: {
              select: {
                nombres: true,
                apellidos: true,
                activo: true,
                cargo: { select: { nombre: true } },
              },
            },
          },
        },
      },
      orderBy: { codigo: 'asc' },
    });
    // REQ-087: una fila por cuadrilla armada (mismo personal = misma cuadrilla).
    const armadas = new Map<string, RegistroDiaFormato[]>();
    for (const d of dias.filter((x) => cuadrillaDe(x) === null)) {
      const clave = claveCuadrillaArmada(d.personal.map((p) => p.persona.id));
      armadas.set(clave, [...(armadas.get(clave) ?? []), d]);
    }
    const filasArmadas: CuadrillaFormato[] = [...armadas.values()].map((suyos, indice) => {
      const personal = presentarPersonal(suyos[0]!.personal);
      const lider = personal.find((p) => p.esLider);
      return {
        id: -(indice + 1),
        codigo: 'Cuadrilla armada',
        nombre: `${personal.length} ${personal.length === 1 ? 'persona' : 'personas'}`,
        placa: suyos.find((d) => d.vehiculo)?.vehiculo?.placa ?? null,
        lider: lider?.nombre ?? null,
        integrantes: personal
          .filter((p) => !p.esLider)
          .map((p) => ({ nombre: p.nombre, cargo: p.cargo })),
        servicios: suyos.map(aServicioFormato),
      };
    });
    const fijas: CuadrillaFormato[] = cuadrillas.map((c) => ({
      id: c.id,
      codigo: c.codigo,
      nombre: c.nombre,
      placa: c.placaUnidad,
      lider: c.lider ? `${c.lider.nombres} ${c.lider.apellidos}` : null,
      integrantes: c.integrantes
        .filter((i) => i.persona.activo)
        .map((i) => ({
          nombre: `${i.persona.nombres} ${i.persona.apellidos}`,
          cargo: i.persona.cargo?.nombre ?? null,
        })),
      servicios: dias.filter((d) => cuadrillaDe(d) === c.id).map(aServicioFormato),
    }));
    return [...fijas, ...filasArmadas];
  }
}
