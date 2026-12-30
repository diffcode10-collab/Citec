import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { cobrablePorDefecto, costoTotalGasto, SECCION_GASTO } from '@citec/shared';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { Moneda } from '../generated/prisma/enums.js';
import { MaterialesService } from '../materiales/materiales.service.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { ValorizacionService } from '../valorizacion/valorizacion.service.js';
import { RegistrarGasto } from './esquemas.js';

const ref = { select: { id: true, codigo: true, nombre: true } } as const;

/** Gasto del día con lo que muestra la pestaña Ejecución. */
export const seleccionGasto = {
  id: true,
  servicioDiaId: true,
  tipo: true,
  seccion: true,
  descripcion: true,
  unidad: true,
  cantidad: true,
  moneda: true,
  costoUnitario: true,
  cobrable: true,
  // REQ-101: con valor, lo registró el líder desde la app de campo.
  operacionCampoId: true,
  creadoEn: true,
  anuladoEn: true,
  motivoAnulacion: true,
  persona: { select: { id: true, nombres: true, apellidos: true } },
  perfil: ref,
  material: { select: { id: true, codigo: true, descripcion: true } },
  tipoOtro: ref,
  archivo: { select: { id: true, nombreOriginal: true, anuladoEn: true } },
  creadoPor: { select: { id: true, nombre: true } },
  // Versiones de la valorización en las que ya está (REQ-058).
  lineas: {
    select: { realizada: true, version: { select: { id: true, numero: true, estado: true } } },
    orderBy: { version: { numero: 'asc' } },
  },
} as const satisfies Prisma.GastoDiaSelect;

type GastoLeido = Prisma.GastoDiaGetPayload<{ select: typeof seleccionGasto }>;

const seleccionDiaRegistro = {
  id: true,
  numero: true,
  fecha: true,
  horaInicio: true,
  horaFin: true,
  horasEstimadas: true,
  // REQ-080: turnos (nulo si es uno solo) y cuadrilla del día.
  turnos: true,
  cuadrilla: { select: { id: true, codigo: true, nombre: true } },
  // REQ-087: cuadrilla armada y vehículo elegido al programar.
  armada: true,
  vehiculo: { select: { id: true, placa: true, marca: true, modelo: true } },
  estado: true,
  inicioReal: true,
  finReal: true,
  horasEjecutadas: true,
  realizado: true,
  anuladoEn: true,
  motivoAnulacion: true,
  cerradoPor: { select: { id: true, nombre: true } },
  gastos: { select: seleccionGasto, orderBy: { id: 'asc' } },
} as const satisfies Prisma.ServicioDiaSelect;

/** Estados del día en los que se registran gastos: el día ya empezó. */
const DIAS_CON_GASTOS = ['EN_CURSO', 'EJECUTADO'] as const;

/** Agrega el costo total del gasto (cantidad × costo unitario, en su moneda, como texto). */
function presentarGasto({ operacionCampoId, ...gasto }: GastoLeido) {
  return {
    ...gasto,
    /** REQ-101: lo registró el líder desde la app de campo (el analista lo revisa). */
    desdeCampo: operacionCampoId !== null,
    costoTotal: costoTotalGasto(gasto.cantidad, gasto.costoUnitario).toFixed(2),
  };
}

/**
 * Registro diario de ejecución (REQ-058): por cada día trabajado, lo realizado (al cerrarlo) y lo
 * gastado (horas-hombre, movilización, repuestos, grúa y otros). Al cerrar el día, o al registrar
 * o anular un gasto de un día ya cerrado, lo registrado se lleva a la valorización
 * (`ValorizacionService.alimentarRegistroDiarioEnTx`). Nada se borra: un gasto se anula con motivo.
 */
@Injectable()
export class RegistroDiarioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly materiales: MaterialesService,
    private readonly valorizacion: ValorizacionService,
  ) {}

  /** Historial día por día (también reprogramados y anulados), con sus gastos y totales. */
  async listar(servicioId: number, usuario: UsuarioSesion) {
    await this.servicioConPermiso(this.prisma, servicioId, usuario);
    const dias = await this.prisma.servicioDia.findMany({
      where: { servicioId },
      orderBy: [{ fecha: 'asc' }, { horaInicio: 'asc' }, { id: 'asc' }],
      select: seleccionDiaRegistro,
    });
    return dias.map((dia) => {
      const totales: Partial<Record<Moneda, Prisma.Decimal>> = {};
      for (const g of dia.gastos) {
        if (g.anuladoEn) continue;
        const total = costoTotalGasto(g.cantidad, g.costoUnitario);
        totales[g.moneda] = (totales[g.moneda] ?? new Prisma.Decimal(0)).plus(total.toString());
      }
      return {
        ...dia,
        gastos: dia.gastos.map(presentarGasto),
        /** Costo de los gastos vigentes del día, por moneda (texto con 2 decimales). */
        costoTotal: Object.fromEntries(
          Object.entries(totales).map(([moneda, monto]) => [moneda, monto.toFixed(2)]),
        ) as Partial<Record<Moneda, string>>,
      };
    });
  }

  /**
   * Registra un gasto en un día que ya empezó (en curso o cerrado). Guarda la foto del costo:
   * el del perfil de mano de obra o el precio del material vigente en la fecha del día. Si el
   * día ya está cerrado, el gasto entra de inmediato a la valorización.
   */
  async registrarGasto(
    servicioId: number,
    diaId: number,
    datos: RegistrarGasto,
    autor: UsuarioSesion,
    /** REQ-101: operación de la app de campo que lo crea; la misma no crea dos gastos. */
    operacionCampoId: string | null = null,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const servicio = await this.servicioConPermiso(tx, servicioId, autor);
      if (servicio.anuladoEn) throw new ConflictException('El servicio está anulado');
      const dia = await tx.servicioDia.findFirst({
        where: { id: diaId, servicioId },
        select: { id: true, numero: true, fecha: true, estado: true },
      });
      if (!dia) throw new NotFoundException('No se encontró el día en este servicio');
      if (!(DIAS_CON_GASTOS as readonly string[]).includes(dia.estado)) {
        throw new ConflictException(
          dia.estado === 'PROGRAMADO'
            ? `El día ${dia.numero} aún no empieza: registra su inicio antes de cargar lo gastado`
            : `El día ${dia.numero} está ${dia.estado.toLowerCase()}: no admite gastos`,
        );
      }

      const valores = await this.resolverGasto(tx, datos, dia.fecha);
      if (datos.archivoId) await this.exigirArchivo(tx, datos.archivoId, servicioId);

      const creado = await tx.gastoDia.create({
        data: {
          servicioDiaId: dia.id,
          tipo: datos.tipo,
          seccion: SECCION_GASTO[datos.tipo],
          personaId: valores.personaId,
          perfilId: valores.perfilId,
          materialId: valores.materialId,
          tipoOtroId: datos.tipoOtroId ?? null,
          descripcion: valores.descripcion,
          unidad: valores.unidad,
          cantidad: datos.cantidad,
          moneda: valores.moneda,
          costoUnitario: valores.costoUnitario,
          cobrable: datos.cobrable ?? cobrablePorDefecto(datos.tipo, valores.materialFacturable),
          archivoId: datos.archivoId ?? null,
          operacionCampoId,
          creadoPorId: autor.id,
        },
        select: { id: true },
      });
      if (datos.previstoId) {
        await this.concretarPrevisto(tx, datos.previstoId, servicioId, {
          gastoDiaId: creado.id,
          fecha: dia.fecha,
          moneda: valores.moneda,
          personaId: valores.personaId,
        });
      }
      await this.bitacora.registrar(
        {
          entidad: 'GastoDia',
          entidadId: creado.id,
          accion: 'CREAR',
          despues: {
            servicioId,
            diaId: dia.id,
            dia: dia.numero,
            tipo: datos.tipo,
            descripcion: valores.descripcion,
            cantidad: datos.cantidad,
            costoUnitario: valores.costoUnitario,
            moneda: valores.moneda,
            ...(operacionCampoId && { desdeCampo: true }),
            ...(datos.previstoId && { previstoId: datos.previstoId }),
          },
          usuarioId: autor.id,
        },
        tx,
      );
      const valorizacion =
        dia.estado === 'EJECUTADO'
          ? await this.valorizacion.alimentarRegistroDiarioEnTx(tx, servicioId, autor)
          : null;
      return { gasto: await this.leerGasto(tx, creado.id), valorizacion };
    });
  }

  /**
   * Anula un gasto con motivo (no se borra). Si ya estaba en la versión abierta de la
   * valorización, su línea queda como no realizada; en una versión cerrada se refleja en la
   * siguiente.
   */
  async anularGasto(servicioId: number, gastoId: number, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const valorizacion = await this.anularGastoEnTx(tx, servicioId, gastoId, motivo, autor);
      return { gasto: await this.leerGasto(tx, gastoId), valorizacion };
    });
  }

  /** Igual que `anularGasto`, dentro de una transacción ya abierta (módulo Gastos, REQ-139). */
  async anularGastoEnTx(
    tx: Tx,
    servicioId: number,
    gastoId: number,
    motivo: string,
    autor: UsuarioSesion,
  ) {
    await this.servicioConPermiso(tx, servicioId, autor);
    const gasto = await tx.gastoDia.findFirst({
      where: { id: gastoId, dia: { servicioId } },
      select: { id: true, anuladoEn: true, descripcion: true, dia: { select: { estado: true } } },
    });
    if (!gasto) throw new NotFoundException('No se encontró el gasto en este servicio');
    if (gasto.anuladoEn) throw new ConflictException('El gasto ya está anulado');
    const ahora = new Date();
    await tx.gastoDia.update({
      where: { id: gastoId },
      data: { anuladoEn: ahora, motivoAnulacion: motivo },
    });
    await this.bitacora.registrar(
      {
        entidad: 'GastoDia',
        entidadId: gastoId,
        accion: 'ANULAR',
        antes: { anuladoEn: null },
        despues: { anuladoEn: ahora, descripcion: gasto.descripcion },
        motivo,
        usuarioId: autor.id,
      },
      tx,
    );
    return gasto.dia.estado === 'EJECUTADO'
      ? this.valorizacion.alimentarRegistroDiarioEnTx(tx, servicioId, autor)
      : null;
  }

  // ───────────── Apoyo ─────────────

  /** Costo, moneda, unidad y descripción del gasto según su tipo (foto a la fecha del día). */
  private async resolverGasto(tx: Tx, datos: RegistrarGasto, fechaDia: Date) {
    let costo = datos.costoUnitario ?? null;
    let moneda: Moneda = datos.moneda ?? Moneda.PEN;
    let unidad = datos.unidad ?? null;
    let descripcion = datos.descripcion ?? null;
    let personaId: number | null = null;
    let perfilId: number | null = null;
    let materialId: number | null = null;
    let materialFacturable: boolean | undefined;

    if (datos.tipo === 'HORAS_HOMBRE') {
      let nombrePersona: string | null = null;
      if (datos.personaId) {
        const persona = await tx.persona.findUnique({
          where: { id: datos.personaId },
          select: { id: true, nombres: true, apellidos: true, perfilManoObraId: true },
        });
        if (!persona) throw new BadRequestException('La persona no existe');
        personaId = persona.id;
        nombrePersona = `${persona.nombres} ${persona.apellidos}`;
        perfilId = datos.perfilId ?? persona.perfilManoObraId;
        if (!perfilId) {
          throw new BadRequestException(
            'La persona no tiene perfil de mano de obra: indica el perfil',
          );
        }
      } else {
        perfilId = datos.perfilId!;
      }
      const perfil = await tx.perfilManoObra.findFirst({
        where: { id: perfilId, activo: true },
        select: { nombre: true, unidad: true, costo: true, moneda: true },
      });
      if (!perfil) {
        throw new BadRequestException('El perfil de mano de obra no existe o está inactivo');
      }
      if (costo === null) {
        costo = perfil.costo;
        moneda = perfil.moneda;
      } else {
        moneda = datos.moneda ?? perfil.moneda;
      }
      unidad = perfil.unidad;
      descripcion ??= nombrePersona ? `${perfil.nombre} — ${nombrePersona}` : perfil.nombre;
    } else if (datos.tipo === 'REPUESTO') {
      const material = await tx.material.findFirst({
        where: { id: datos.materialId!, activo: true },
        select: { id: true, codigo: true, descripcion: true, unidad: true, facturable: true },
      });
      if (!material) throw new BadRequestException('El material no existe o está inactivo');
      materialId = material.id;
      materialFacturable = material.facturable;
      if (costo === null) {
        const precio = await this.materiales.precioVigente(material.id, fechaDia, tx);
        if (!precio) {
          throw new BadRequestException(
            'El material no tiene un precio vigente en la fecha del día: indica el costo unitario',
          );
        }
        costo = precio.costo;
        moneda = precio.moneda;
      }
      unidad ??= material.unidad;
      descripcion ??= `${material.codigo} · ${material.descripcion}`;
    }

    if (datos.tipoOtroId) {
      const tipo = await tx.catalogoItem.findFirst({
        where: { id: datos.tipoOtroId, tipo: 'TIPO_OTRO', activo: true },
        select: { id: true },
      });
      if (!tipo) throw new BadRequestException('El tipo de «otro» no existe o está inactivo');
    }
    if (costo === null || descripcion === null) {
      // Lo valida el esquema; queda por seguridad.
      throw new BadRequestException('Indica la descripción y el costo unitario');
    }
    return {
      costoUnitario: new Prisma.Decimal(costo.toString()),
      moneda,
      unidad,
      descripcion: descripcion.slice(0, 300),
      personaId,
      perfilId,
      materialId,
      materialFacturable,
    };
  }

  /**
   * El gasto del día concreta un gasto previsto (REQ-140): la misma rendición pasa a ser la del
   * gasto real, con su depósito y sus comprobantes. Así no se cuenta dos veces.
   */
  private async concretarPrevisto(
    tx: Tx,
    previstoId: number,
    servicioId: number,
    gasto: { gastoDiaId: number; fecha: Date; moneda: Moneda; personaId: number | null },
  ) {
    const previsto = await tx.rendicionGasto.findFirst({
      where: { id: previstoId, servicioId, previsto: true, anuladoEn: null },
      select: { moneda: true, responsableId: true },
    });
    if (!previsto) {
      throw new ConflictException('El gasto previsto ya se usó o se eliminó: actualiza la página');
    }
    if (previsto.moneda !== gasto.moneda) {
      throw new BadRequestException(
        `El gasto previsto está en ${previsto.moneda}: registra el gasto en la misma moneda`,
      );
    }
    await tx.rendicionGasto.update({
      where: { id: previstoId },
      data: {
        gastoDiaId: gasto.gastoDiaId,
        previsto: false,
        servicioId: null,
        fecha: gasto.fecha,
        responsableId: previsto.responsableId ?? gasto.personaId,
      },
    });
  }

  private async exigirArchivo(tx: Tx, archivoId: number, servicioId: number) {
    const archivo = await tx.archivo.findUnique({
      where: { id: archivoId },
      select: { servicioId: true, anuladoEn: true },
    });
    if (!archivo || archivo.servicioId !== servicioId) {
      throw new BadRequestException('El archivo de sustento no existe o no es de este servicio');
    }
    if (archivo.anuladoEn) throw new ConflictException('El archivo de sustento está anulado');
  }

  private async servicioConPermiso(
    db: Tx | PrismaService,
    servicioId: number,
    usuario: UsuarioSesion,
  ) {
    const servicio = await db.servicio.findUnique({
      where: { id: servicioId },
      select: { id: true, baseId: true, anuladoEn: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, servicio.baseId);
    return servicio;
  }

  private async leerGasto(tx: Tx, gastoId: number) {
    return presentarGasto(
      await tx.gastoDia.findUniqueOrThrow({ where: { id: gastoId }, select: seleccionGasto }),
    );
  }
}
