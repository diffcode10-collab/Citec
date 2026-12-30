import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  admiteGastosPrevistos,
  calcularRendicion,
  costoTotalGasto,
  NOMBRE_A_FAVOR_DE,
  NOMBRE_ESTADO_RENDICION,
  NOMBRE_MODALIDAD_GASTO,
  NOMBRE_TIPO_GASTO,
  totalizarRendiciones,
  type ModalidadGasto,
  type TipoGastoDia,
} from '@citec/shared';
import ExcelJS from 'exceljs';
import { ArchivoRecibido } from '../archivos/almacenamiento.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { exigirBase, filtroBase, UsuarioSesion } from '../comun/sesion.js';
import { aHoraLima } from '../documentos/formato.js';
import { RegistroDiarioService } from '../ejecucion/registro-diario.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { agregarHojaTabla, Columna, libroABuffer } from '../reportes/excel-tabla.js';
import { aDia, aFecha, hoy } from '../tarifario/utiles.js';
import {
  CAMPOS_RENDICION,
  CAMPOS_PROPIOS,
  CampoRendicion,
  CrearGasto,
  FiltroGastos,
  GuardarRendicion,
  PaginaGastos,
  TipoComprobante,
} from './esquemas.js';

const archivo = { select: { id: true, nombreOriginal: true } } as const;
const persona = { select: { id: true, nombres: true, apellidos: true } } as const;

const servicioDelGasto = {
  select: {
    id: true,
    codigoActa: true,
    instalacion: { select: { numero: true, razonSocial: true } },
  },
} as const;

const seleccion = {
  id: true,
  servicioId: true,
  gastoDiaId: true,
  previsto: true,
  tipo: true,
  fecha: true,
  baseId: true,
  concepto: true,
  detalle: true,
  montoEstimado: true,
  moneda: true,
  modalidad: true,
  montoDepositado: true,
  fechaDeposito: true,
  nombreAbonado: true,
  montoReal: true,
  saldadoEn: true,
  observaciones: true,
  creadoEn: true,
  anuladoEn: true,
  base: { select: { id: true, codigo: true, nombre: true } },
  servicio: servicioDelGasto,
  responsable: persona,
  creadoPor: { select: { nombre: true } },
  abono: archivo,
  sustento: archivo,
  saldo: archivo,
  gastoDia: {
    select: {
      tipo: true,
      descripcion: true,
      unidad: true,
      cantidad: true,
      costoUnitario: true,
      moneda: true,
      creadoEn: true,
      anuladoEn: true,
      operacionCampoId: true,
      creadoPor: { select: { nombre: true } },
      archivo: { select: { id: true, nombreOriginal: true, anuladoEn: true } },
      dia: {
        select: {
          numero: true,
          vehiculo: { select: { placa: true } },
          servicio: servicioDelGasto,
        },
      },
    },
  },
} as const satisfies Prisma.RendicionGastoSelect;

type Rendicion = Prisma.RendicionGastoGetPayload<{ select: typeof seleccion }>;

const CAMPO_ARCHIVO = {
  abono: { campo: 'abonoArchivoId', nombre: 'comprobante del depósito' },
  sustento: { campo: 'sustentoArchivoId', nombre: 'sustento del gasto' },
  saldo: { campo: 'saldoArchivoId', nombre: 'comprobante del saldo' },
} as const;

const diaDe = (fecha: Date | null | undefined): string | null => (fecha ? aDia(fecha) : null);
const montoDe = (valor: Prisma.Decimal | null | undefined): string | null =>
  valor?.toFixed(2) ?? null;
const nombreDe = (p: { nombres: string; apellidos: string } | null) =>
  p ? `${p.nombres} ${p.apellidos}`.trim() : null;

type ValorCampo = string | number | null;

function comparable(valor: unknown): ValorCampo {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) return aDia(valor);
  if (valor instanceof Prisma.Decimal) return valor.toFixed(2);
  return valor as string | number;
}

export type GastoPresentado = ReturnType<GastosService['presentar']>;

/**
 * Módulo Gastos (REQ-098): rendición de viáticos y gastos. Cada gasto del registro diario de un
 * servicio tiene su rendición; también se registran gastos en el módulo, asociados a un servicio
 * (REQ-139) o sin él. La rendición no toca la valorización: conserva el monto registrado al inicio (consulta P17 a CITEC). Fuera del contrato.
 */
@Injectable()
export class GastosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly archivos: ArchivosService,
    private readonly registroDiario: RegistroDiarioService,
  ) {}

  /**
   * Crea la rendición de los gastos del registro diario que aún no la tienen y actualiza la
   * fecha y la base si el día cambió. Así el módulo no depende de quién registre el gasto.
   */
  async sincronizar(): Promise<void> {
    await this.prisma.$executeRaw`
      INSERT INTO "rendicion_gasto"
        ("gastoDiaId", "fecha", "baseId", "responsableId", "moneda", "creadoPorId", "creadoEn")
      SELECT g."id", d."fecha", s."baseId", g."personaId", g."moneda", g."creadoPorId", g."creadoEn"
      FROM "gasto_dia" g
      JOIN "servicio_dia" d ON d."id" = g."servicioDiaId"
      JOIN "servicio" s ON s."id" = d."servicioId"
      WHERE NOT EXISTS (SELECT 1 FROM "rendicion_gasto" r WHERE r."gastoDiaId" = g."id")
      ON CONFLICT ("gastoDiaId") DO NOTHING`;
    await this.prisma.$executeRaw`
      UPDATE "rendicion_gasto" r
      SET "fecha" = d."fecha", "baseId" = s."baseId", "moneda" = g."moneda"
      FROM "gasto_dia" g
      JOIN "servicio_dia" d ON d."id" = g."servicioDiaId"
      JOIN "servicio" s ON s."id" = d."servicioId"
      WHERE r."gastoDiaId" = g."id"
        AND (r."fecha" <> d."fecha" OR r."baseId" <> s."baseId" OR r."moneda" <> g."moneda")`;
    await this.prisma.$executeRaw`
      UPDATE "rendicion_gasto" r
      SET "baseId" = s."baseId"
      FROM "servicio" s
      WHERE r."servicioId" = s."id" AND r."baseId" <> s."baseId"`;
  }

  async listar(filtro: PaginaGastos, usuario: UsuarioSesion) {
    const gastos = await this.buscar(filtro, usuario);
    const inicio = (filtro.pagina - 1) * filtro.porPagina;
    return {
      total: gastos.length,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
      totales: this.totales(gastos),
      datos: gastos.slice(inicio, inicio + filtro.porPagina),
    };
  }

  async obtener(id: number, usuario: UsuarioSesion) {
    return this.presentar(await this.leer(this.prisma, id, usuario));
  }

  /**
   * Servicios que se pueden asociar a un gasto (REQ-139): cualquiera que no esté anulado, abierto
   * o ya ejecutado, del más reciente al más antiguo. Busca cada palabra en el código de acta, el
   * N.° de instalación y el cliente.
   */
  async buscarServicios(q: string, usuario: UsuarioSesion) {
    const palabras = q.split(/\s+/).filter(Boolean);
    const servicios = await this.prisma.servicio.findMany({
      where: {
        ...filtroBase(usuario),
        anuladoEn: null,
        AND: palabras.map((palabra) => {
          const contiene = { contains: palabra, mode: 'insensitive' } as const;
          return {
            OR: [
              { codigoActa: contiene },
              { instalacion: { is: { numero: contiene } } },
              { instalacion: { is: { razonSocial: contiene } } },
            ],
          };
        }),
      },
      orderBy: [{ fechaAsignacion: 'desc' }, { id: 'desc' }],
      take: 30,
      select: {
        ...servicioDelGasto.select,
        estado: true,
        inicioReal: true,
        anuladoEn: true,
        base: { select: { id: true, nombre: true } },
      },
    });
    return servicios.map(({ instalacion, inicioReal, anuladoEn, ...servicio }) => ({
      ...servicio,
      /** REQ-140: aún no se inicia, así que el gasto puede ser previsto. */
      admitePrevisto: admiteGastosPrevistos({ estado: servicio.estado, inicioReal, anuladoEn }),
      instalacion: instalacion.numero,
      cliente: instalacion.razonSocial,
    }));
  }

  /**
   * Gasto registrado en el módulo. Con servicio (REQ-139), la base es la del servicio. Si es
   * previsto (REQ-140), el servicio no puede haberse iniciado y la fecha puede ser futura.
   */
  async crear(datos: CrearGasto, autor: UsuarioSesion) {
    if (!datos.previsto && datos.fecha > hoy()) {
      throw new BadRequestException('La fecha del gasto no puede ser posterior a hoy');
    }
    return this.prisma.$transaction(async (tx) => {
      const baseId = datos.servicioId
        ? await this.baseDelServicio(tx, datos.servicioId, autor, datos.previsto)
        : datos.baseId;
      if (!baseId) throw new BadRequestException('Elige la base o el servicio del gasto');
      exigirBase(autor, baseId);
      if (datos.responsableId) await this.exigirResponsable(tx, datos.responsableId);
      const base = await tx.base.findUnique({ where: { id: baseId }, select: { id: true } });
      if (!base) throw new BadRequestException('La base no existe');
      const creado = await tx.rendicionGasto.create({
        data: {
          fecha: datos.fecha,
          baseId,
          servicioId: datos.servicioId ?? null,
          responsableId: datos.responsableId ?? null,
          previsto: datos.previsto,
          tipo: datos.tipo ?? null,
          concepto: datos.concepto,
          detalle: datos.detalle ?? null,
          montoEstimado: datos.montoEstimado,
          moneda: datos.moneda,
          modalidad: datos.modalidad ?? null,
          creadoPorId: autor.id,
        },
        select: seleccion,
      });
      await this.bitacora.registrar(
        {
          entidad: 'RendicionGasto',
          entidadId: creado.id,
          accion: 'CREAR',
          despues: {
            fecha: aDia(creado.fecha),
            baseId: creado.baseId,
            servicioId: creado.servicioId,
            responsableId: datos.responsableId ?? null,
            ...(creado.previsto && { previsto: true, tipo: creado.tipo }),
            concepto: creado.concepto,
            montoEstimado: montoDe(creado.montoEstimado),
            moneda: creado.moneda,
          },
          usuarioId: autor.id,
        },
        tx,
      );
      return this.presentar(creado);
    });
  }

  /** Guarda la rendición. Lo que cambió (antes y después) queda en la bitácora. */
  async guardar(id: number, datos: GuardarRendicion, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const actual = await this.leer(tx, id, autor);
      this.exigirVigente(actual);

      const cambiados = CAMPOS_RENDICION.filter(
        (campo) =>
          datos[campo] !== undefined &&
          comparable(datos[campo]) !== this.valorActual(actual, campo),
      );
      if (cambiados.length === 0) return this.presentar(actual);

      const propios = cambiados.filter((c) => CAMPOS_PROPIOS.includes(c));
      if (actual.gastoDiaId !== null && propios.length > 0) {
        throw new ConflictException(
          'El concepto y el monto estimado de un gasto de servicio se corrigen en el registro diario del servicio',
        );
      }
      if (actual.gastoDiaId === null) {
        if (cambiados.includes('concepto') && !datos.concepto) {
          throw new BadRequestException('Indica el concepto');
        }
        if (cambiados.includes('montoEstimado') && !datos.montoEstimado) {
          throw new BadRequestException('Indica el monto estimado');
        }
        if (cambiados.includes('responsableId') && !datos.responsableId && !actual.previsto) {
          throw new BadRequestException('El gasto necesita un responsable');
        }
      }
      if (actual.previsto && cambiados.includes('servicioId')) {
        if (!datos.servicioId) {
          throw new BadRequestException('Un gasto previsto necesita su servicio');
        }
        await this.baseDelServicio(tx, datos.servicioId, autor, true);
      }
      const limite = hoy();
      for (const campo of ['fechaDeposito', 'saldadoEn'] as const) {
        const valor = datos[campo];
        if (cambiados.includes(campo) && valor && valor > limite) {
          throw new BadRequestException('Las fechas registradas no pueden ser posteriores a hoy');
        }
      }
      if (cambiados.includes('responsableId') && datos.responsableId) {
        await this.exigirResponsable(tx, datos.responsableId);
      }
      const montoReal = cambiados.includes('montoReal') ? datos.montoReal : actual.montoReal;
      const saldadoEn = cambiados.includes('saldadoEn') ? datos.saldadoEn : actual.saldadoEn;
      if (saldadoEn && !montoReal) {
        throw new BadRequestException(
          'Registra primero el monto realmente gastado: sin él no hay diferencia que saldar',
        );
      }

      const cambios: Prisma.RendicionGastoUncheckedUpdateInput = Object.fromEntries(
        cambiados.map((c) => [c, datos[c] ?? null]),
      );
      // Al asociarlo a un servicio, la base pasa a ser la del servicio.
      if (cambiados.includes('servicioId') && datos.servicioId) {
        cambios.baseId = await this.baseDelServicio(tx, datos.servicioId, autor);
      }
      await tx.rendicionGasto.update({ where: { id }, data: cambios });
      await this.bitacora.registrar(
        {
          entidad: 'RendicionGasto',
          entidadId: id,
          accion: 'EDITAR',
          antes: Object.fromEntries(cambiados.map((c) => [c, this.valorActual(actual, c)])),
          despues: Object.fromEntries(cambiados.map((c) => [c, comparable(datos[c])])),
          usuarioId: autor.id,
        },
        tx,
      );
      return this.presentar(await this.leer(tx, id, autor));
    });
  }

  /** Gastos previstos y los asociados desde el módulo, para la ficha del servicio (REQ-140). */
  async delServicio(servicioId: number, usuario: UsuarioSesion) {
    const servicio = await this.prisma.servicio.findUnique({
      where: { id: servicioId },
      select: { baseId: true },
    });
    if (!servicio) throw new NotFoundException('No se encontró el servicio');
    exigirBase(usuario, servicio.baseId);
    const gastos = await this.prisma.rendicionGasto.findMany({
      where: { servicioId, anuladoEn: null },
      select: seleccion,
      orderBy: [{ previsto: 'desc' }, { fecha: 'asc' }, { id: 'asc' }],
    });
    return gastos.map((g) => this.presentar(g));
  }

  /** Elimina un gasto previsto desde la ficha del servicio (REQ-140). */
  async eliminarPrevisto(servicioId: number, id: number, motivo: string, autor: UsuarioSesion) {
    const gasto = await this.leer(this.prisma, id, autor);
    if (gasto.servicioId !== servicioId || !gasto.previsto) {
      throw new NotFoundException('No se encontró el gasto previsto en este servicio');
    }
    return this.eliminar(id, motivo, autor);
  }

  /**
   * Elimina un gasto con motivo (REQ-139). Sale de la lista, de los totales y del registro
   * diario; en la valorización abierta su línea deja de sumar. La fila y sus comprobantes se
   * conservan anulados, y la bitácora guarda quién lo eliminó y todos sus datos.
   */
  async eliminar(id: number, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const actual = await this.leer(tx, id, autor);
      this.exigirVigente(actual);
      const valorizacion =
        actual.gastoDiaId !== null
          ? await this.registroDiario.anularGastoEnTx(
              tx,
              actual.gastoDia!.dia.servicio.id,
              actual.gastoDiaId,
              motivo,
              autor,
            )
          : null;
      await tx.rendicionGasto.update({
        where: { id },
        data: { anuladoEn: new Date(), motivoAnulacion: motivo },
      });
      await this.bitacora.registrar(
        {
          entidad: 'RendicionGasto',
          entidadId: id,
          accion: 'ELIMINAR',
          antes: this.copiaParaBitacora(actual),
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return { id, eliminado: true, valorizacion };
    });
  }

  /** Adjunta (o reemplaza) un comprobante: depósito, sustento o saldo. */
  async subirComprobante(
    id: number,
    tipo: TipoComprobante,
    recibido: ArchivoRecibido | undefined,
    autor: UsuarioSesion,
  ) {
    const { campo, nombre } = CAMPO_ARCHIVO[tipo];
    this.exigirVigente(await this.leer(this.prisma, id, autor));
    await this.archivos.subirSuelto(recibido, autor, async (tx, archivoId) => {
      const antes = await tx.rendicionGasto.findUniqueOrThrow({
        where: { id },
        select: { abonoArchivoId: true, sustentoArchivoId: true, saldoArchivoId: true },
      });
      const anterior = antes[campo];
      await tx.rendicionGasto.update({ where: { id }, data: { [campo]: archivoId } });
      if (anterior !== null) {
        await tx.archivo.update({
          where: { id: anterior },
          data: { anuladoEn: new Date(), motivoAnulacion: `Reemplazado por otro ${nombre}` },
        });
      }
      await this.bitacora.registrar(
        {
          entidad: 'RendicionGasto',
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

  async abrirComprobante(id: number, tipo: TipoComprobante, usuario: UsuarioSesion) {
    const { campo, nombre } = CAMPO_ARCHIVO[tipo];
    const gasto = await this.prisma.rendicionGasto.findFirst({
      where: { id, ...filtroBase(usuario) },
      select: { abonoArchivoId: true, sustentoArchivoId: true, saldoArchivoId: true },
    });
    if (!gasto) throw new NotFoundException('No se encontró el gasto');
    const archivoId = gasto[campo];
    if (archivoId === null) throw new NotFoundException(`El gasto no tiene ${nombre}`);
    return this.archivos.abrirSuelto(archivoId);
  }

  /** Excel con todos los gastos del filtro. */
  async excel(filtro: FiltroGastos, usuario: UsuarioSesion): Promise<Buffer> {
    const filas = await this.buscar(filtro, usuario);
    type Fila = (typeof filas)[number];
    const fecha = (dia: string | null) => (dia ? aFecha(dia) : null);
    const dinero = (valor: string | null) => (valor === null ? null : new Prisma.Decimal(valor));
    const columnas: Columna<Fila>[] = [
      {
        titulo: 'Marca temporal',
        tipo: 'fechaHora',
        valor: (f) => aHoraLima(new Date(f.creadoEn)),
      },
      { titulo: 'N.° instalación', tipo: 'texto', valor: (f) => f.servicio?.instalacion },
      { titulo: 'Usuario', tipo: 'texto', valor: (f) => f.registradoPor },
      { titulo: 'Código de acta', tipo: 'texto', valor: (f) => f.servicio?.codigoActa },
      { titulo: 'Base', tipo: 'texto', valor: (f) => f.base.nombre },
      { titulo: 'Técnico / responsable', tipo: 'texto', valor: (f) => f.responsable?.nombre },
      { titulo: 'Tipo', tipo: 'texto', valor: (f) => f.tipo },
      { titulo: 'Descripción del requerimiento', tipo: 'texto', valor: (f) => f.concepto },
      { titulo: 'Detalle', tipo: 'texto', valor: (f) => f.detalle },
      { titulo: 'Cantidad', tipo: 'texto', valor: (f) => f.cantidad },
      { titulo: 'Placa', tipo: 'texto', valor: (f) => f.placa },
      { titulo: 'Fecha de servicio', tipo: 'fecha', valor: (f) => fecha(f.fecha) },
      { titulo: 'Moneda', tipo: 'texto', valor: (f) => f.moneda },
      { titulo: 'Monto estimado', tipo: 'dinero', valor: (f) => dinero(f.montoEstimado) },
      {
        titulo: 'Modalidad',
        tipo: 'texto',
        valor: (f) => (f.modalidad ? NOMBRE_MODALIDAD_GASTO[f.modalidad] : null),
      },
      { titulo: 'Pagado', tipo: 'texto', valor: (f) => (f.montoDepositado ? 'Sí' : 'No') },
      { titulo: 'Monto depositado', tipo: 'dinero', valor: (f) => dinero(f.montoDepositado) },
      { titulo: 'Fecha de depósito', tipo: 'fecha', valor: (f) => fecha(f.fechaDeposito) },
      { titulo: 'Nombre abonado', tipo: 'texto', valor: (f) => f.nombreAbonado },
      { titulo: 'Monto gastado', tipo: 'dinero', valor: (f) => dinero(f.montoReal) },
      { titulo: 'Diferencia', tipo: 'dinero', valor: (f) => dinero(f.saldo) },
      {
        titulo: 'A favor de',
        tipo: 'texto',
        valor: (f) => (f.aFavorDe ? NOMBRE_A_FAVOR_DE[f.aFavorDe] : null),
      },
      { titulo: 'Estado', tipo: 'texto', valor: (f) => NOMBRE_ESTADO_RENDICION[f.estado] },
      { titulo: 'Fecha de saldo', tipo: 'fecha', valor: (f) => fecha(f.saldadoEn) },
      { titulo: 'Abono', tipo: 'texto', valor: (f) => (f.abono ? 'Adjunto' : 'Sin adjunto') },
      { titulo: 'Previsto', tipo: 'texto', valor: (f) => (f.previsto ? 'Sí' : 'No') },
      {
        titulo: 'Sustento',
        tipo: 'texto',
        valor: (f) => (f.sustento || f.sustentoDelServicio ? 'Adjunto' : 'Sin adjunto'),
      },
      { titulo: 'Observaciones', tipo: 'texto', valor: (f) => f.observaciones },
    ];
    const libro = new ExcelJS.Workbook();
    agregarHojaTabla(libro, 'Gastos', columnas, filas);
    return libroABuffer(libro);
  }

  /** Gastos del filtro, del más reciente al más antiguo. El estado se deduce: se filtra aquí. */
  private async buscar(filtro: FiltroGastos, usuario: UsuarioSesion) {
    if (filtro.desde && filtro.hasta && filtro.desde > filtro.hasta) {
      throw new BadRequestException('«Desde» no puede ser posterior a «hasta»');
    }
    await this.sincronizar();
    const condiciones: Prisma.RendicionGastoWhereInput[] = [
      filtroBase(usuario),
      {
        anuladoEn: null,
        baseId: filtro.baseId,
        responsableId: filtro.responsableId,
        fecha: { gte: filtro.desde, lte: filtro.hasta },
      },
      // El gasto anulado en el servicio deja de rendirse.
      { OR: [{ gastoDiaId: null }, { gastoDia: { is: { anuladoEn: null } } }] },
    ];
    if (filtro.origen === 'servicio') {
      condiciones.push({ OR: [{ gastoDiaId: { not: null } }, { servicioId: { not: null } }] });
    }
    if (filtro.origen === 'previsto') condiciones.push({ previsto: true });
    if (filtro.origen === 'sin-servicio') condiciones.push({ gastoDiaId: null, servicioId: null });
    if (filtro.q) {
      const contiene = { contains: filtro.q, mode: 'insensitive' } as const;
      const servicio = {
        is: { OR: [{ codigoActa: contiene }, { instalacion: { is: { numero: contiene } } }] },
      };
      condiciones.push({
        OR: [
          { concepto: contiene },
          { detalle: contiene },
          { nombreAbonado: contiene },
          { gastoDia: { is: { descripcion: contiene } } },
          { servicio },
          { gastoDia: { is: { dia: { is: { servicio } } } } },
        ],
      });
    }
    const filas = await this.prisma.rendicionGasto.findMany({
      where: { AND: condiciones },
      select: seleccion,
      orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
    });
    const gastos = filas.map((f) => this.presentar(f));
    return filtro.estado ? gastos.filter((g) => g.estado === filtro.estado) : gastos;
  }

  /** Totales por moneda: no se suman soles con dólares. */
  private totales(gastos: GastoPresentado[]) {
    const monedas = [...new Set(gastos.map((g) => g.moneda))].sort();
    return monedas.map((moneda) => {
      const total = totalizarRendiciones(gastos.filter((g) => g.moneda === moneda));
      return {
        moneda,
        cantidad: total.cantidad,
        estimado: total.estimado.toFixed(2),
        depositado: total.depositado.toFixed(2),
        gastado: total.gastado.toFixed(2),
        porRendir: total.porRendir.toFixed(2),
        aFavorDelTrabajador: total.aFavorDelTrabajador.toFixed(2),
        aFavorDeCitec: total.aFavorDeCitec.toFixed(2),
      };
    });
  }

  private valorActual(actual: Rendicion, campo: CampoRendicion): ValorCampo {
    if (campo === 'responsableId') return actual.responsable?.id ?? null;
    return comparable(actual[campo]);
  }

  private exigirVigente(gasto: Rendicion): void {
    if (gasto.anuladoEn || gasto.gastoDia?.anuladoEn) {
      throw new ConflictException('El gasto está anulado');
    }
  }

  private async exigirResponsable(tx: Tx, personaId: number): Promise<void> {
    const existe = await tx.persona.findUnique({ where: { id: personaId }, select: { id: true } });
    if (!existe) throw new BadRequestException('El responsable no existe');
  }

  /** Base del servicio al que se asocia un gasto; valida que exista, no esté anulado y el permiso. */
  private async baseDelServicio(
    tx: Tx,
    servicioId: number,
    usuario: UsuarioSesion,
    previsto = false,
  ) {
    const servicio = await tx.servicio.findUnique({
      where: { id: servicioId },
      select: { baseId: true, anuladoEn: true, estado: true, inicioReal: true },
    });
    if (!servicio) throw new BadRequestException('El servicio no existe');
    exigirBase(usuario, servicio.baseId);
    if (servicio.anuladoEn) {
      throw new ConflictException('El servicio está anulado: no admite gastos');
    }
    if (previsto && !admiteGastosPrevistos(servicio)) {
      throw new ConflictException(
        'El servicio ya se inició o se cerró: registra el gasto en su día, no como previsto',
      );
    }
    return servicio.baseId;
  }

  /** Lo que se guarda en la bitácora al eliminar: el gasto completo, legible. */
  private copiaParaBitacora(gasto: Rendicion) {
    const { base, servicio, responsable, abono, sustento, saldoArchivo, ...datos } =
      this.presentar(gasto);
    return {
      ...datos,
      base: base.nombre,
      servicio: servicio?.codigoActa ?? null,
      responsable: responsable?.nombre ?? null,
      abono: abono?.nombreOriginal ?? null,
      sustento: sustento?.nombreOriginal ?? null,
      saldoArchivo: saldoArchivo?.nombreOriginal ?? null,
    };
  }

  private async leer(db: Tx | PrismaService, id: number, usuario: UsuarioSesion) {
    const gasto = await db.rendicionGasto.findUnique({ where: { id }, select: seleccion });
    if (!gasto) throw new NotFoundException('No se encontró el gasto');
    exigirBase(usuario, gasto.baseId);
    return gasto;
  }

  private nombreTipo(tipo: TipoGastoDia | null, conServicio: boolean): string {
    if (tipo) return NOMBRE_TIPO_GASTO[tipo];
    return conServicio ? 'De un servicio' : 'Sin servicio';
  }

  presentar(gasto: Rendicion) {
    const origen = gasto.gastoDia;
    const estimado = origen
      ? costoTotalGasto(origen.cantidad.toString(), origen.costoUnitario.toString()).toFixed(2)
      : montoDe(gasto.montoEstimado);
    const rendicion = calcularRendicion({
      montoDepositado: gasto.montoDepositado?.toString() ?? null,
      montoReal: gasto.montoReal?.toString() ?? null,
      saldadoEn: gasto.saldadoEn,
    });
    const servicio = origen?.dia.servicio ?? gasto.servicio;
    const sustentoServicio = origen?.archivo && !origen.archivo.anuladoEn ? origen.archivo : null;
    return {
      id: gasto.id,
      /** Viene del registro diario de un servicio: el concepto y el monto se corrigen allí. */
      deServicio: origen !== null,
      /** REQ-140: se anticipó y todavía no se registra en un día del servicio. */
      previsto: gasto.previsto,
      codigoTipo: origen?.tipo ?? gasto.tipo,
      /** Lo que se había previsto, si el gasto del día viene de un previsto. */
      montoPrevisto: origen ? montoDe(gasto.montoEstimado) : null,
      /** Lo registró el líder desde la app de campo (REQ-105). */
      desdeCampo: Boolean(origen?.operacionCampoId),
      fecha: aDia(gasto.fecha),
      creadoEn: (origen?.creadoEn ?? gasto.creadoEn).toISOString(),
      registradoPor: (origen?.creadoPor ?? gasto.creadoPor)?.nombre ?? null,
      base: gasto.base,
      servicio: servicio
        ? {
            id: servicio.id,
            codigoActa: servicio.codigoActa,
            instalacion: servicio.instalacion.numero,
            cliente: servicio.instalacion.razonSocial,
            /** Día del registro diario; nulo si se registró en el módulo. */
            dia: origen?.dia.numero ?? null,
          }
        : null,
      placa: origen?.dia.vehiculo?.placa ?? null,
      tipo: this.nombreTipo(origen?.tipo ?? gasto.tipo, servicio !== null),
      concepto: origen ? origen.descripcion : (gasto.concepto ?? ''),
      detalle: origen ? null : gasto.detalle,
      cantidad: origen
        ? `${origen.cantidad.toString()}${origen.unidad ? ` ${origen.unidad}` : ''}`
        : null,
      moneda: gasto.moneda,
      montoEstimado: estimado,
      responsable: gasto.responsable
        ? { id: gasto.responsable.id, nombre: nombreDe(gasto.responsable)! }
        : null,
      modalidad: gasto.modalidad as ModalidadGasto | null,
      montoDepositado: montoDe(gasto.montoDepositado),
      fechaDeposito: diaDe(gasto.fechaDeposito),
      nombreAbonado: gasto.nombreAbonado,
      montoReal: montoDe(gasto.montoReal),
      diferencia: rendicion.diferencia?.toFixed(2) ?? null,
      saldo: rendicion.saldo?.toFixed(2) ?? null,
      aFavorDe: rendicion.aFavorDe,
      estado: rendicion.estado,
      saldadoEn: diaDe(gasto.saldadoEn),
      observaciones: gasto.observaciones,
      abono: gasto.abono,
      sustento: gasto.sustento,
      saldoArchivo: gasto.saldo,
      /** Sustento que ya se adjuntó al registrar el gasto en el servicio. */
      sustentoDelServicio: sustentoServicio
        ? { id: sustentoServicio.id, nombreOriginal: sustentoServicio.nombreOriginal }
        : null,
    };
  }
}
