import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { compararCotizaciones, evaluarGrua, type NecesidadGrua } from '@citec/shared';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { hoy } from '../tarifario/utiles.js';
import { TipoCambioService } from '../tipo-cambio/tipo-cambio.module.js';
import {
  ContratarGrua,
  CorregirMarca,
  GuardarRegla,
  IndicarHoras,
  RegistrarCotizacion,
} from './esquemas.js';
import { leerGruasPedidas } from './pedidas.js';

const seleccionRegla = {
  id: true,
  actividadId: true,
  tipoTanqueId: true,
  capacidadMinGal: true,
  capacidadMaxGal: true,
  activo: true,
  actividad: { select: { id: true, codigo: true, nombre: true } },
  tipoTanque: { select: { id: true, codigo: true, nombre: true } },
} as const satisfies Prisma.ReglaGruaSelect;

const seleccionCotizacion = {
  id: true,
  proveedor: true,
  moneda: true,
  precioHora: true,
  horasMinimas: true,
  movilizacion: true,
  certOperatividad: true,
  operadorCertificado: true,
  riggerCertificado: true,
  planIzaje: true,
  soat: true,
  poliza: true,
  observaciones: true,
  creadoEn: true,
  elegidaEn: true,
  motivoEleccion: true,
  anuladoEn: true,
  motivoAnulacion: true,
  registradoPor: { select: { id: true, nombre: true } },
  elegidaPor: { select: { id: true, nombre: true } },
} as const satisfies Prisma.CotizacionGruaSelect;

const aPrisma = (valor: { toString(): string }) => new Prisma.Decimal(valor.toString());

/** Marca de grúa y cuadro comparativo de cotizaciones (REQ-118). */
@Injectable()
export class GruaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly tipoCambio: TipoCambioService,
  ) {}

  // ───────────── Reglas ─────────────

  listarReglas() {
    return this.prisma.reglaGrua.findMany({
      orderBy: [{ activo: 'desc' }, { id: 'asc' }],
      select: seleccionRegla,
    });
  }

  crearRegla(datos: GuardarRegla, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.exigirReferencias(tx, datos);
      const regla = await tx.reglaGrua.create({ data: datos, select: seleccionRegla });
      await this.anotar(tx, 'ReglaGrua', regla.id, 'CREAR', { despues: regla }, autor);
      return regla;
    });
  }

  editarRegla(id: number, datos: GuardarRegla, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await this.exigirRegla(tx, id);
      await this.exigirReferencias(tx, datos);
      const regla = await tx.reglaGrua.update({
        where: { id },
        // Lo que no viene se vacía: vale para cualquiera.
        data: {
          actividadId: datos.actividadId ?? null,
          tipoTanqueId: datos.tipoTanqueId ?? null,
          capacidadMinGal: datos.capacidadMinGal ?? null,
          capacidadMaxGal: datos.capacidadMaxGal ?? null,
        },
        select: seleccionRegla,
      });
      await this.anotar(tx, 'ReglaGrua', id, 'EDITAR', { antes, despues: regla }, autor);
      return regla;
    });
  }

  cambiarEstadoRegla(id: number, activo: boolean, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await this.exigirRegla(tx, id);
      if (antes.activo === activo) {
        throw new ConflictException(`La regla ya está ${activo ? 'activa' : 'inactiva'}`);
      }
      const regla = await tx.reglaGrua.update({
        where: { id },
        data: { activo },
        select: seleccionRegla,
      });
      await this.anotar(
        tx,
        'ReglaGrua',
        id,
        activo ? 'ACTIVAR' : 'INACTIVAR',
        { antes: { activo: !activo }, despues: { activo }, motivo },
        autor,
      );
      return regla;
    });
  }

  // ───────────── Marca ─────────────

  /** Si cada servicio necesita grúa: lo que corrigió el analista o, si no, lo que dice la regla. */
  async necesidades(servicioIds: number[]): Promise<
    Map<
      number,
      {
        necesidad: NecesidadGrua;
        segunRegla: NecesidadGrua;
        corregida: boolean;
        motivo: string | null;
      }
    >
  > {
    if (servicioIds.length === 0) return new Map();
    const deTanque = { select: { tipoId: true, capacidadGal: true } } as const;
    const [reglas, servicios] = await Promise.all([
      this.prisma.reglaGrua.findMany({ where: { activo: true } }),
      this.prisma.servicio.findMany({
        where: { id: { in: servicioIds } },
        select: {
          id: true,
          actividadId: true,
          tanque: deTanque,
          instalacion: { select: { tanques: { where: { activo: true }, ...deTanque } } },
          grua: { select: { necesita: true, motivo: true } },
        },
      }),
    ]);
    const paraRegla = reglas.map((r) => ({
      actividadId: r.actividadId,
      tipoTanqueId: r.tipoTanqueId,
      capacidadMinGal: r.capacidadMinGal?.toString() ?? null,
      capacidadMaxGal: r.capacidadMaxGal?.toString() ?? null,
    }));
    return new Map(
      servicios.map((s) => {
        // Sin tanque indicado, el trabajo puede ser en cualquiera de los de la instalación.
        const tanques = s.tanque ? [s.tanque] : s.instalacion.tanques;
        const segunRegla = evaluarGrua(
          {
            actividadId: s.actividadId,
            tanques: tanques.map((t) => ({
              tipoId: t.tipoId,
              capacidadGal: t.capacidadGal.toString(),
            })),
          },
          paraRegla,
        );
        const corregida = s.grua?.necesita ?? null;
        return [
          s.id,
          {
            necesidad: corregida === null ? segunRegla : corregida ? 'SI' : 'NO',
            segunRegla,
            corregida: corregida !== null,
            motivo: corregida === null ? null : (s.grua?.motivo ?? null),
          },
        ];
      }),
    );
  }

  /** La marca del servicio y sus cotizaciones, con el total para las horas del trabajo. */
  async delServicio(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.exigirServicio(this.prisma, servicioId, usuario);
    const [necesidades, [pedida], marca, cotizaciones] = await Promise.all([
      this.necesidades([servicioId]),
      leerGruasPedidas(this.prisma, { id: servicioId }),
      this.prisma.gruaServicio.findUnique({
        where: { servicioId },
        select: {
          contratadaEn: true,
          proveedorContratado: true,
          notaContratacion: true,
          contratadaPor: { select: { id: true, nombre: true } },
        },
      }),
      this.prisma.cotizacionGrua.findMany({
        where: { servicioId },
        orderBy: { id: 'asc' },
        select: seleccionCotizacion,
      }),
    ]);
    const horas = servicio.grua?.horas ?? servicio.duracionHoras;
    const vigentes = cotizaciones.filter((c) => !c.anuladoEn);
    const tipoCambio = vigentes.some((c) => c.moneda === 'PEN') ? await this.ventaVigente() : null;
    const totales = new Map(
      compararCotizaciones(
        vigentes.map((c) => ({
          ...c,
          precioHora: c.precioHora.toString(),
          horasMinimas: c.horasMinimas.toString(),
          movilizacion: c.movilizacion.toString(),
        })),
        { horas: horas?.toString() ?? null, tipoCambio: tipoCambio?.toString() ?? null },
      ).map((t) => [t.id, t]),
    );
    return {
      ...necesidades.get(servicioId)!,
      // REQ-147: lo que pide la ficha y si ya se contrató.
      pedida: pedida ? { descripciones: pedida.descripciones, detalle: pedida.detalle } : null,
      contratacion: marca?.contratadaEn
        ? {
            en: marca.contratadaEn,
            por: marca.contratadaPor,
            proveedor: marca.proveedorContratado,
            nota: marca.notaContratacion,
          }
        : null,
      horas,
      horasIndicadas: servicio.grua?.horas != null,
      tipoCambio,
      cotizaciones: cotizaciones.map((c) => {
        const t = totales.get(c.id);
        return {
          ...c,
          comparacion: t
            ? {
                horasCobradas: aPrisma(t.horasCobradas),
                total: aPrisma(t.total),
                totalUsd: t.totalUsd && aPrisma(t.totalUsd),
                faltan: t.faltan,
                masEconomica: t.masEconomica,
                masEconomicaCompleta: t.masEconomicaCompleta,
              }
            : null,
        };
      }),
    };
  }

  /** El analista corrige la marca, con motivo; `null` vuelve a la regla. */
  async corregir(servicioId: number, datos: CorregirMarca, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      const { grua } = await this.exigirServicio(tx, servicioId, autor, true);
      const cambio = {
        necesita: datos.necesita,
        motivo: datos.necesita === null ? null : datos.motivo,
      };
      await tx.gruaServicio.upsert({
        where: { servicioId },
        create: { servicioId, ...cambio },
        update: cambio,
      });
      await this.anotar(
        tx,
        'GruaServicio',
        servicioId,
        'EDITAR',
        {
          antes: { necesita: grua?.necesita ?? null },
          despues: { necesita: datos.necesita },
          motivo: datos.motivo,
        },
        autor,
      );
    });
    return this.delServicio(servicioId, autor);
  }

  async indicarHoras(servicioId: number, { horas }: IndicarHoras, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      const { grua } = await this.exigirServicio(tx, servicioId, autor, true);
      await tx.gruaServicio.upsert({
        where: { servicioId },
        create: { servicioId, horas },
        update: { horas },
      });
      await this.anotar(
        tx,
        'GruaServicio',
        servicioId,
        'EDITAR',
        { antes: { horas: grua?.horas ?? null }, despues: { horas } },
        autor,
      );
    });
    return this.delServicio(servicioId, autor);
  }

  /** REQ-147: deja la grúa como contratada (con quién) o quita la marca, con motivo. */
  async contratar(servicioId: number, datos: ContratarGrua, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      const { grua } = await this.exigirServicio(tx, servicioId, autor, true);
      if (!datos.contratada && !grua?.contratadaEn) {
        throw new ConflictException('La grúa no está marcada como contratada');
      }
      const cambio = datos.contratada
        ? {
            contratadaEn: new Date(),
            contratadaPorId: autor.id,
            proveedorContratado: datos.proveedor ?? null,
            notaContratacion: datos.nota ?? null,
          }
        : {
            contratadaEn: null,
            contratadaPorId: null,
            proveedorContratado: null,
            notaContratacion: null,
          };
      await tx.gruaServicio.upsert({
        where: { servicioId },
        create: { servicioId, ...cambio },
        update: cambio,
      });
      await this.anotar(
        tx,
        'GruaServicio',
        servicioId,
        datos.contratada ? 'CONTRATAR' : 'QUITAR_CONTRATACION',
        {
          antes: {
            contratadaEn: grua?.contratadaEn ?? null,
            proveedor: grua?.proveedorContratado ?? null,
          },
          despues: { contratada: datos.contratada, proveedor: cambio.proveedorContratado },
          motivo: datos.nota ?? undefined,
        },
        autor,
      );
    });
    return this.delServicio(servicioId, autor);
  }

  // ───────────── Cotizaciones ─────────────

  async registrarCotizacion(servicioId: number, datos: RegistrarCotizacion, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      await this.exigirServicio(tx, servicioId, autor, true);
      const creada = await tx.cotizacionGrua.create({
        data: { ...datos, servicioId, registradoPorId: autor.id },
        select: seleccionCotizacion,
      });
      await this.anotar(
        tx,
        'CotizacionGrua',
        creada.id,
        'CREAR',
        { despues: { servicioId, ...creada } },
        autor,
      );
    });
    return this.delServicio(servicioId, autor);
  }

  /** Registra cuál se elige y por qué. Solo hay una elegida: la anterior deja de serlo. */
  async elegir(servicioId: number, id: number, motivo: string, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      await this.exigirServicio(tx, servicioId, autor, true);
      const cotizacion = await this.exigirCotizacion(tx, servicioId, id);
      const anterior = await tx.cotizacionGrua.findFirst({
        where: { servicioId, elegidaEn: { not: null } },
        select: { id: true, proveedor: true, motivoEleccion: true },
      });
      await tx.cotizacionGrua.updateMany({
        where: { servicioId, elegidaEn: { not: null } },
        data: { elegidaEn: null, elegidaPorId: null, motivoEleccion: null },
      });
      await tx.cotizacionGrua.update({
        where: { id },
        data: { elegidaEn: new Date(), elegidaPorId: autor.id, motivoEleccion: motivo },
      });
      await this.anotar(
        tx,
        'CotizacionGrua',
        id,
        'ELEGIR',
        {
          antes: anterior ? { elegida: anterior } : undefined,
          despues: { proveedor: cotizacion.proveedor },
          motivo,
        },
        autor,
      );
    });
    return this.delServicio(servicioId, autor);
  }

  async anularCotizacion(servicioId: number, id: number, motivo: string, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      await this.exigirServicio(tx, servicioId, autor, true);
      const antes = await this.exigirCotizacion(tx, servicioId, id);
      await tx.cotizacionGrua.update({
        where: { id },
        data: {
          anuladoEn: new Date(),
          motivoAnulacion: motivo,
          elegidaEn: null,
          elegidaPorId: null,
          motivoEleccion: null,
        },
      });
      await this.anotar(tx, 'CotizacionGrua', id, 'ANULAR', { antes, motivo }, autor);
    });
    return this.delServicio(servicioId, autor);
  }

  // ───────────── Apoyo ─────────────

  /** Venta vigente de hoy; `null` si no hay tipo de cambio registrado. */
  private async ventaVigente(): Promise<Prisma.Decimal | null> {
    try {
      return (await this.tipoCambio.vigente(hoy())).venta;
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
      return null;
    }
  }

  private async exigirServicio(
    db: PrismaService | Tx,
    id: number,
    usuario: UsuarioSesion,
    paraCambiar = false,
  ) {
    const servicio = await db.servicio.findFirst({
      where: { id, ...filtroBase(usuario) },
      select: { id: true, anuladoEn: true, duracionHoras: true, grua: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    if (paraCambiar && servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
    return servicio;
  }

  private async exigirCotizacion(tx: Tx, servicioId: number, id: number) {
    const cotizacion = await tx.cotizacionGrua.findFirst({
      where: { id, servicioId },
      select: seleccionCotizacion,
    });
    if (!cotizacion) throw new NotFoundException('No existe la cotización');
    if (cotizacion.anuladoEn) throw new ConflictException('La cotización está anulada');
    return cotizacion;
  }

  private async exigirRegla(tx: Tx, id: number) {
    const regla = await tx.reglaGrua.findUnique({ where: { id }, select: seleccionRegla });
    if (!regla) throw new NotFoundException('No existe la regla');
    return regla;
  }

  private async exigirReferencias(tx: Tx, { actividadId, tipoTanqueId }: GuardarRegla) {
    if (actividadId && !(await tx.actividadPrincipal.findUnique({ where: { id: actividadId } }))) {
      throw new BadRequestException('La actividad indicada no existe');
    }
    if (
      tipoTanqueId &&
      !(await tx.catalogoItem.findFirst({ where: { id: tipoTanqueId, tipo: 'TIPO_TANQUE' } }))
    ) {
      throw new BadRequestException('El tipo de tanque indicado no existe');
    }
  }

  private anotar(
    tx: Tx,
    entidad: string,
    entidadId: number,
    accion: string,
    cambio: { antes?: unknown; despues?: unknown; motivo?: string },
    autor: UsuarioSesion,
  ) {
    return this.bitacora.registrar(
      { entidad, entidadId, accion, ...cambio, usuarioId: autor.id },
      tx,
    );
  }
}
