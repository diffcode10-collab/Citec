import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  esCorreo,
  ETAPAS_CLIENTE,
  type EtapaCliente,
  mensajeEstadoCliente,
  NOMBRE_CATEGORIA_MOTIVO,
  NOMBRE_VENCIMIENTO_INSTALACION,
  type NivelEscalamiento,
  semaforoFechaLimite,
  separarCorreos,
  TEXTO_ESCALAMIENTO,
  tipoAvisoCliente,
  tocaAvisarDocumento,
} from '@citec/shared';
import { ajustesCierre, leerCierresPendientes } from '../acta-liquidacion/cierre.js';
import { leerDocumentosPorVencer } from '../alertas/alertas.module.js';
import { leerSinEvidencias, leerSinInicio } from '../alertas/atencion.js';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { Notificacion, Prisma } from '../generated/prisma/client.js';
import { EstadoNotificacion, Rol } from '../generated/prisma/enums.js';
import { leerGruasPedidas } from '../grua/pedidas.js';
import { leerVencimientosInstalacion } from '../instalaciones/vencimientos.js';
import { ParametrosService } from '../parametros/parametros.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DIAS_VIGENTES } from '../programacion/resumen.js';
import { leerExistencias } from '../stock/stock.service.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import {
  cuerpoTexto,
  formatoDia,
  formatoFechaHora,
  lineasServicio,
  textoAHtml,
} from './plantillas.js';
import { ConfiguracionCorreoService } from './configuracion.service.js';
import { TRANSPORTE_CORREO, type TransporteCorreo } from './transporte-correo.js';

const HORA_MS = 3_600_000;
const DIA_MS = 86_400_000;

/** Intentos máximos de envío; las ERROR con menos intentos se reintentan. */
export const MAX_INTENTOS = 3;

/** Un vencido se avisa solo si venció hace pocos días: evita una avalancha en la primera corrida. */
export const VENTANA_AVISO_VENCIDO_DIAS = 7;

/** Espera antes de avisar al cliente: si el analista corrige enseguida, sale un solo correo. */
const ESPERA_CLIENTE_MIN = 10;
/** Cambios más antiguos no se avisan: al activar un aviso no salen de golpe los viejos. */
const VENTANA_CLIENTE_HORAS = 3;
/** Una culminación registrada mucho después (carga atrasada) ya no es noticia para el cliente. */
const VENTANA_CLIENTE_EJECUTADO_DIAS = 3;

/** Un cierre documentario vencido hace más días ya no se repite en el correo; sigue en la lista. */
const VENTANA_CIERRE_VENCIDO_DIAS = 30;

/** Estados en los que la fecha límite sigue en juego (igual que el módulo de alertas). */
const ESTADOS_ABIERTOS = ['PENDIENTE', 'PROGRAMADO', 'REPROGRAMADO', 'OBSERVADO'] as const;

export const TIPOS_NOTIFICACION = {
  VALORIZACION_12H: 'VALORIZACION_12H',
  ADICIONAL_PENDIENTE: 'ADICIONAL_PENDIENTE',
  FECHA_LIMITE: 'FECHA_LIMITE',
  DOCUMENTO_PERSONAL: 'DOCUMENTO_PERSONAL',
  GRUA_SOLICITADA: 'GRUA_SOLICITADA',
  INFORME_CAMPO: 'INFORME_CAMPO',
  SIN_INICIO: 'SIN_INICIO',
  SIN_EVIDENCIAS: 'SIN_EVIDENCIAS',
  CIERRE_DOCUMENTARIO: 'CIERRE_DOCUMENTARIO',
  VENCIMIENTO_INSTALACION: 'VENCIMIENTO_INSTALACION',
  STOCK_BAJO_MINIMO: 'STOCK_BAJO_MINIMO',
  ESCALAMIENTO: 'ESCALAMIENTO',
  ESCALAMIENTO_SOLGAS: 'ESCALAMIENTO_SOLGAS',
  CITA_CLIENTE: 'CITA_CLIENTE',
  CLIENTE_PROGRAMADO: 'CLIENTE_PROGRAMADO',
  CLIENTE_REPROGRAMADO: 'CLIENTE_REPROGRAMADO',
  CLIENTE_EJECUTADO: 'CLIENTE_EJECUTADO',
  CLIENTE_CANCELADO: 'CLIENTE_CANCELADO',
  PRUEBA: 'PRUEBA',
} as const;

export interface NuevaNotificacion {
  /** Clave determinística: si ya existe, la notificación no se repite. */
  clave: string;
  tipo: string;
  asunto: string;
  /** Párrafos del correo (texto plano). El HTML se arma a partir de ellos. */
  parrafos: string[];
  destinatarios: string[];
  entidad?: string;
  entidadId?: string | number;
}

export interface ResumenNotificaciones {
  creadas: number;
  enviadas: number;
  omitidas: number;
  conError: number;
}

const resumenVacio = (): ResumenNotificaciones => ({
  creadas: 0,
  enviadas: 0,
  omitidas: 0,
  conError: 0,
});

function contar(resumen: ResumenNotificaciones, n: Notificacion | null) {
  if (!n) return;
  resumen.creadas++;
  if (n.estado === 'ENVIADA') resumen.enviadas++;
  else if (n.estado === 'OMITIDA') resumen.omitidas++;
  else if (n.estado === 'ERROR') resumen.conError++;
}

/** Día de Lima (`AAAA-MM-DD`) de un instante. */
const diaLima = (fecha: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(fecha);

const cantidad = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 4 });
/** Cantidad para el texto del correo (solo presentación). */
const formatoCantidad = (valor: { toString(): string }) =>
  cantidad.format(Number(valor.toString()));

const mensajeError = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).slice(0, 1000);

const seleccionServicio = {
  id: true,
  codigoActa: true,
  baseId: true,
  fechaLimite: true,
  culminadoEn: true,
  culminadoPorId: true,
  instalacion: { select: { numero: true, razonSocial: true } },
  base: { select: { codigo: true, nombre: true } },
  culminadoPor: { select: { nombre: true } },
} as const satisfies Prisma.ServicioSelect;

@Injectable()
export class NotificacionesService {
  private readonly logger = new Logger(NotificacionesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly parametros: ParametrosService,
    private readonly configuracion: ConfiguracionCorreoService,
    @Inject(TRANSPORTE_CORREO) private readonly transporte: TransporteCorreo,
  ) {}

  // ───────────────────────────── Núcleo ─────────────────────────────

  /**
   * Correos de los destinatarios de un aviso sobre una base: usuarios activos con correo,
   * ANALISTA de esa base y todo COORDINACION, más los usuarios extra indicados. Sin duplicados.
   */
  destinatarios(baseId: number, usuariosExtra: number[] = []): Promise<string[]> {
    return this.correosDe({
      OR: [
        { rol: Rol.ANALISTA, bases: { some: { baseId } } },
        { rol: Rol.COORDINACION },
        ...(usuariosExtra.length ? [{ id: { in: usuariosExtra } }] : []),
      ],
    });
  }

  /** Correos de los usuarios activos que cumplen la condición, sin duplicados. */
  private async correosDe(quienes: Prisma.UsuarioWhereInput): Promise<string[]> {
    const usuarios = await this.prisma.usuario.findMany({
      where: { AND: [quienes, { activo: true, correo: { not: null } }] },
      select: { correo: true },
      orderBy: { id: 'asc' },
    });
    const vistos = new Map<string, string>();
    for (const { correo } of usuarios) {
      const limpio = correo?.trim();
      if (limpio && limpio.includes('@') && !vistos.has(limpio.toLowerCase())) {
        vistos.set(limpio.toLowerCase(), limpio);
      }
    }
    return [...vistos.values()];
  }

  /**
   * Guarda la notificación y luego intenta enviarla. Devuelve `null` si su clave ya existía
   * (no se repite). Sin destinatarios, sin correo configurado o con el aviso desactivado queda
   * OMITIDA (así, al activarlo, no salen de golpe los avisos viejos); si el envío falla, ERROR.
   * Con `enSegundoPlano`, el envío no se espera: quien llama responde sin depender del SMTP
   * (la notificación ya quedó guardada y un error se reintenta como cualquier otro).
   */
  async notificar(
    nueva: NuevaNotificacion,
    { enSegundoPlano = false }: { enSegundoPlano?: boolean } = {},
  ): Promise<Notificacion | null> {
    const existe = await this.prisma.notificacion.findUnique({
      where: { clave: nueva.clave },
      select: { id: true },
    });
    if (existe) return null;
    const ajustes = await this.configuracion.deAviso(nueva.tipo);
    const destinatarios = separarCorreos(
      [...nueva.destinatarios, ...ajustes.adicionales].join(','),
    ).correos;

    let creada: Notificacion;
    try {
      creada = await this.prisma.notificacion.create({
        data: {
          clave: nueva.clave,
          tipo: nueva.tipo,
          asunto: nueva.asunto.slice(0, 300),
          cuerpo: cuerpoTexto(nueva.parrafos),
          destinatarios: destinatarios.join(', '),
          entidad: nueva.entidad ?? null,
          entidadId: nueva.entidadId === undefined ? null : String(nueva.entidadId),
          ...(!ajustes.activo && {
            estado: EstadoNotificacion.OMITIDA,
            error: 'Aviso desactivado',
          }),
        },
      });
    } catch (error) {
      // Otra ejecución la creó al mismo tiempo: no se repite.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return null;
      }
      throw error;
    }
    if (!ajustes.activo) return creada;
    if (enSegundoPlano) {
      void this.intentarEnvio(creada).catch((error: unknown) =>
        this.logger.error(
          `No se pudo enviar la notificación ${creada.clave}: ${mensajeError(error)}`,
        ),
      );
      return creada;
    }
    return this.intentarEnvio(creada);
  }

  /**
   * Correo que una persona envía desde la pantalla y espera el resultado (REQ-117). A diferencia
   * de un aviso automático, si no se puede enviar no se guarda para después: la persona lo sabe
   * y decide. `motivo` dice por qué no salió.
   */
  async enviarAhora(
    nueva: NuevaNotificacion,
  ): Promise<{ enviado: true } | { enviado: false; motivo: string }> {
    const motivo = await this.porQueNoSePuedeEnviar(nueva.tipo);
    if (motivo) return { enviado: false, motivo };
    const creada = await this.notificar(nueva);
    if (creada?.estado === 'ENVIADA') return { enviado: true };
    if (creada?.estado === 'ERROR') {
      // Sin reintentos automáticos: saldría más tarde sin que nadie lo sepa.
      await this.prisma.notificacion.update({
        where: { id: creada.id },
        data: { intentos: MAX_INTENTOS },
      });
    }
    return { enviado: false, motivo: 'El servidor de correo no aceptó el mensaje' };
  }

  /** Por qué no se puede enviar ese aviso ahora, o `null` si se puede. */
  async porQueNoSePuedeEnviar(tipo: string): Promise<string | null> {
    if (!(await this.configuracion.deAviso(tipo)).activo) {
      return 'Ese correo está desactivado en Notificaciones';
    }
    return (await this.transporte.estaConfigurado())
      ? null
      : 'Falta configurar el servidor de correo en Notificaciones';
  }

  private async intentarEnvio(notificacion: Notificacion): Promise<Notificacion> {
    const para = notificacion.destinatarios
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);

    if (para.length === 0 || !(await this.transporte.estaConfigurado())) {
      const motivo = para.length === 0 ? 'Sin destinatarios' : 'Correo no configurado';
      this.logger.log(
        `Notificación ${notificacion.clave} OMITIDA (${motivo}): «${notificacion.asunto}»` +
          (para.length ? ` para ${para.length} destinatario(s)` : ''),
      );
      return this.prisma.notificacion.update({
        where: { id: notificacion.id },
        data: { estado: EstadoNotificacion.OMITIDA, error: motivo },
      });
    }

    try {
      await this.transporte.enviar({
        para,
        asunto: notificacion.asunto,
        texto: notificacion.cuerpo,
        html: textoAHtml(notificacion.asunto, notificacion.cuerpo),
      });
      return await this.prisma.notificacion.update({
        where: { id: notificacion.id },
        data: {
          estado: EstadoNotificacion.ENVIADA,
          intentos: { increment: 1 },
          error: null,
          enviadoEn: new Date(),
        },
      });
    } catch (error) {
      const mensaje = mensajeError(error);
      this.logger.warn(`No se pudo enviar la notificación ${notificacion.clave}: ${mensaje}`);
      return this.prisma.notificacion.update({
        where: { id: notificacion.id },
        data: { estado: EstadoNotificacion.ERROR, intentos: { increment: 1 }, error: mensaje },
      });
    }
  }

  /** Reintenta las notificaciones en ERROR con menos de `MAX_INTENTOS` intentos. */
  async reintentarFallidas() {
    const fallidas = await this.prisma.notificacion.findMany({
      where: { estado: EstadoNotificacion.ERROR, intentos: { lt: MAX_INTENTOS } },
      orderBy: { id: 'asc' },
      take: 200,
    });
    const resumen = { reintentadas: fallidas.length, enviadas: 0, conError: 0, omitidas: 0 };
    for (const fallida of fallidas) {
      const resultado = await this.intentarEnvio(fallida);
      if (resultado.estado === 'ENVIADA') resumen.enviadas++;
      else if (resultado.estado === 'OMITIDA') resumen.omitidas++;
      else resumen.conError++;
    }
    return resumen;
  }

  // ───────────────────────────── Regla R3: reloj de 12 h ─────────────────────────────

  /**
   * Servicios culminados sin valorizar cuyo plazo (`HORAS_VALORIZACION`, 12 h) ya pasó:
   * los marca «fuera de plazo» (con bitácora) y avisa a los analistas de la base,
   * a Coordinación y a quien registró la culminación. No toca los ya valorizados.
   */
  async revisarPlazos12h(ahora: Date = new Date()) {
    const horas = (await this.parametros.numero('HORAS_VALORIZACION')).toNumber();
    const limite = new Date(ahora.getTime() - horas * HORA_MS);
    const servicios = await this.prisma.servicio.findMany({
      where: {
        culminadoEn: { not: null, lte: limite },
        valorizadoEn: null,
        anuladoEn: null,
      },
      select: { ...seleccionServicio, fueraDePlazo: true },
      orderBy: { culminadoEn: 'asc' },
    });

    const avisados = new Set(
      (
        await this.prisma.notificacion.findMany({
          where: { clave: { in: servicios.map((s) => `VALORIZACION_12H:${s.id}`) } },
          select: { clave: true },
        })
      ).map((n) => n.clave),
    );

    let marcados = 0;
    const resumen = resumenVacio();
    for (const servicio of servicios) {
      if (!servicio.fueraDePlazo) {
        const marcado = await this.prisma.$transaction(async (tx) => {
          // Condicional: si otra ejecución ya lo marcó, no se duplica la bitácora.
          const r = await tx.servicio.updateMany({
            where: { id: servicio.id, fueraDePlazo: false, valorizadoEn: null },
            data: { fueraDePlazo: true },
          });
          if (r.count === 0) return false;
          await this.bitacora.registrar(
            {
              entidad: 'Servicio',
              entidadId: servicio.id,
              accion: 'EDITAR',
              antes: { fueraDePlazo: false },
              despues: { fueraDePlazo: true },
              motivo: `Sin valorizar a las ${horas} h de la culminación (regla R3)`,
              usuarioId: null,
            },
            tx,
          );
          return true;
        });
        if (marcado) marcados++;
      }

      // Ya avisado en una corrida anterior: no se vuelven a consultar los destinatarios.
      if (avisados.has(`VALORIZACION_12H:${servicio.id}`)) continue;
      const culminadoEn = servicio.culminadoEn as Date;
      const parrafos = [
        `El servicio culminó el ${formatoFechaHora(culminadoEn)} y no tiene la valorización ` +
          `actualizada en el plazo de ${horas} h (regla R3). Quedó marcado «fuera de plazo».`,
        lineasServicio(servicio),
        `Culminación registrada por: ${servicio.culminadoPor?.nombre ?? 'sin registro'}\n` +
          `Plazo vencido el: ${formatoFechaHora(new Date(culminadoEn.getTime() + horas * HORA_MS))}`,
        'Ingresa al sistema y actualiza la valorización del servicio.',
      ];
      const extra = servicio.culminadoPorId ? [servicio.culminadoPorId] : [];
      contar(
        resumen,
        await this.notificar({
          clave: `VALORIZACION_12H:${servicio.id}`,
          tipo: TIPOS_NOTIFICACION.VALORIZACION_12H,
          asunto: `Valorización fuera de plazo: acta ${servicio.codigoActa}`,
          parrafos,
          destinatarios: await this.destinatarios(servicio.baseId, extra),
          entidad: 'Servicio',
          entidadId: servicio.id,
        }),
      );
    }
    return { horas, revisados: servicios.length, marcados, notificaciones: resumen };
  }

  // ───────────────────────────── Adicionales pendientes ─────────────────────────────

  /** Un correo por base con los adicionales PENDIENTE de autorización con más de 24 h. */
  async avisarAdicionalesPendientes(ahora: Date = new Date()) {
    const limite = new Date(ahora.getTime() - 24 * HORA_MS);
    const adicionales = await this.prisma.adicional.findMany({
      where: {
        estado: 'PENDIENTE',
        anuladoEn: null,
        creadoEn: { lte: limite },
        servicio: { anuladoEn: null },
      },
      select: {
        id: true,
        descripcion: true,
        creadoEn: true,
        servicio: { select: seleccionServicio },
      },
      orderBy: { creadoEn: 'asc' },
    });

    const porBase = new Map<number, typeof adicionales>();
    for (const a of adicionales) {
      porBase.set(a.servicio.baseId, [...(porBase.get(a.servicio.baseId) ?? []), a]);
    }

    const dia = diaLima(ahora);
    const resumen = resumenVacio();
    for (const [baseId, lista] of porBase) {
      const base = lista[0]!.servicio.base;
      const items = lista.map((a) => {
        const dias = Math.floor((ahora.getTime() - a.creadoEn.getTime()) / DIA_MS);
        const descripcion =
          a.descripcion.length > 120 ? `${a.descripcion.slice(0, 117)}...` : a.descripcion;
        return (
          `- Acta ${a.servicio.codigoActa} · instalación ` +
          `${a.servicio.instalacion.numero}: ${descripcion} (registrado el ` +
          `${formatoFechaHora(a.creadoEn)}, ${dias} día(s) pendiente)`
        );
      });
      contar(
        resumen,
        await this.notificar({
          clave: `ADICIONAL_PENDIENTE:${baseId}:${dia}`,
          tipo: TIPOS_NOTIFICACION.ADICIONAL_PENDIENTE,
          asunto: `Adicionales pendientes de autorización: base ${base.nombre} (${lista.length})`,
          parrafos: [
            `Hay ${lista.length} adicional(es) de la base ${base.nombre} (${base.codigo}) ` +
              'pendientes de autorización del cliente desde hace más de 24 h (regla R2).',
            items.join('\n'),
            'Gestiona la autorización y adjúntala en el sistema.',
          ],
          destinatarios: await this.destinatarios(baseId),
          entidad: 'Base',
          entidadId: baseId,
        }),
      );
    }
    return { adicionales: adicionales.length, bases: porBase.size, notificaciones: resumen };
  }

  // ───────────────────────────── Fecha límite ─────────────────────────────

  /**
   * Avisa cuando un servicio abierto cruza un umbral de `DIAS_ALERTA_FECHA_LIMITE` (14, 7, 3, 1)
   * y cuando vence. Un aviso por umbral: la clave incluye la fecha límite, así un cambio de
   * fecha reinicia los avisos.
   * @param hoy día de Lima `AAAA-MM-DD` (por defecto, hoy).
   */
  async avisarFechasLimite(hoy: string = hoyEnLima()) {
    const umbrales = await this.parametros.listaNumeros('DIAS_ALERTA_FECHA_LIMITE');
    const servicios = await this.prisma.servicio.findMany({
      // Sin fecha límite no hay aviso (REQ-054): empieza cuando el analista la registra.
      where: { anuladoEn: null, estado: { in: [...ESTADOS_ABIERTOS] }, fechaLimite: { not: null } },
      select: seleccionServicio,
      orderBy: { fechaLimite: 'asc' },
    });

    const candidatos = servicios.flatMap((servicio) => {
      const fechaLimite = servicio.fechaLimite;
      if (!fechaLimite) return [];
      const semaforo = semaforoFechaLimite(fechaLimite, hoy, umbrales);
      if (semaforo.nivel === 'NORMAL') return [];
      if (semaforo.nivel === 'VENCIDO' && -semaforo.dias > VENTANA_AVISO_VENCIDO_DIAS) return [];
      const marca = semaforo.nivel === 'VENCIDO' ? 'VENCIDO' : String(semaforo.umbral);
      const fecha = fechaLimite.toISOString().slice(0, 10);
      return [
        { servicio, fechaLimite, semaforo, clave: `FECHA_LIMITE:${servicio.id}:${fecha}:${marca}` },
      ];
    });

    // Una sola consulta para descartar los avisos ya dados.
    const existentes = new Set(
      (
        await this.prisma.notificacion.findMany({
          where: { clave: { in: candidatos.map((c) => c.clave) } },
          select: { clave: true },
        })
      ).map((n) => n.clave),
    );

    const resumen = resumenVacio();
    for (const { servicio, fechaLimite, semaforo, clave } of candidatos) {
      if (existentes.has(clave)) continue;
      const vencido = semaforo.nivel === 'VENCIDO';
      const situacion = vencido
        ? `venció el ${formatoDia(fechaLimite)}`
        : semaforo.dias === 0
          ? `vence hoy (${formatoDia(fechaLimite)})`
          : `vence en ${semaforo.dias} día(s), el ${formatoDia(fechaLimite)}`;
      contar(
        resumen,
        await this.notificar({
          clave,
          tipo: TIPOS_NOTIFICACION.FECHA_LIMITE,
          asunto: vencido
            ? `Fecha límite vencida: acta ${servicio.codigoActa}`
            : `Fecha límite en ${semaforo.dias} día(s): acta ${servicio.codigoActa}`,
          parrafos: [
            `La fecha límite del servicio ${situacion}.`,
            lineasServicio(servicio),
            vencido
              ? 'Revisa el servicio y registra la reprogramación o la ejecución con su motivo.'
              : 'Revisa la programación del servicio para cumplir la fecha límite.',
          ],
          destinatarios: await this.destinatarios(servicio.baseId),
          entidad: 'Servicio',
          entidadId: servicio.id,
        }),
      );
    }
    return { hoy, revisados: servicios.length, notificaciones: resumen };
  }

  // ───────────────────────────── Documentos del personal (REQ-111) ─────────────────────────────

  /**
   * Un correo por base con el SCTR, el examen médico o la inducción por vencer o vencidos. Sale el
   * día en que algún documento cruza un umbral de `DIAS_AVISO_DOCUMENTOS` (30 y 7), vence o acaba
   * de vencer; los lunes sale siempre que quede algo pendiente, por si un día no corrió.
   * @param hoy día de Lima `AAAA-MM-DD` (por defecto, hoy).
   */
  async avisarDocumentosPersonal(hoy: string = hoyEnLima()) {
    const umbrales = await this.parametros.listaNumeros('DIAS_AVISO_DOCUMENTOS');
    const personas = await leerDocumentosPorVencer(this.prisma, {}, hoy, umbrales);
    const esLunes = new Date(`${hoy}T00:00:00Z`).getUTCDay() === 1;
    const porBase = new Map<number, typeof personas>();
    for (const p of personas) porBase.set(p.baseId, [...(porBase.get(p.baseId) ?? []), p]);

    const resumen = resumenVacio();
    for (const [baseId, lista] of porBase) {
      const toca =
        esLunes ||
        lista.some((p) => p.documentos.some((d) => tocaAvisarDocumento(d.dias, umbrales)));
      if (!toca) continue;
      const base = lista[0]!.base;
      const items = lista.flatMap((p) =>
        p.documentos.map((d) => {
          const dia = formatoDia(new Date(`${d.vence}T00:00:00Z`));
          const situacion =
            d.nivel === 'VENCIDO'
              ? `venció el ${dia}`
              : d.dias === 0
                ? `vence hoy (${dia})`
                : `vence en ${d.dias} día(s), el ${dia}`;
          return `- ${p.nombres} ${p.apellidos}: ${d.nombre} ${situacion}`;
        }),
      );
      contar(
        resumen,
        await this.notificar({
          clave: `DOCUMENTO_PERSONAL:${baseId}:${hoy}`,
          tipo: TIPOS_NOTIFICACION.DOCUMENTO_PERSONAL,
          asunto: `Documentos del personal por vencer: base ${base.nombre} (${items.length})`,
          parrafos: [
            `Hay ${items.length} documento(s) del personal de la base ${base.nombre} ` +
              `(${base.codigo}) vencidos o por vencer. Con un documento vencido, la persona no se ` +
              'puede programar.',
            items.join('\n'),
            'Renuévalos y registra la nueva fecha en Maestros > Cuadrillas y personal.',
          ],
          destinatarios: await this.destinatarios(baseId),
          entidad: 'Base',
          entidadId: baseId,
        }),
      );
    }
    return { hoy, personas: personas.length, notificaciones: resumen };
  }

  // ───────────────────────────── Alertas de atención (REQ-120) ─────────────────────────────

  /**
   * Avisa de los trabajos de hoy que ya debieron empezar y no tienen inicio registrado. Uno por
   * día de trabajo y hora: si se reprograma, vuelve a contar. Los de días anteriores solo se ven
   * en el inicio.
   */
  async avisarSinInicio(ahora: Date = new Date()) {
    const hoy = diaLima(ahora);
    const dias = (await leerSinInicio(this.prisma, this.parametros, {}, ahora)).filter(
      (d) => d.fecha === hoy,
    );
    const resumen = resumenVacio();
    for (const { id, horaInicio, servicio } of dias) {
      contar(
        resumen,
        await this.notificar({
          clave: `SIN_INICIO:${id}:${hoy}:${horaInicio ?? ''}`,
          tipo: TIPOS_NOTIFICACION.SIN_INICIO,
          asunto: `Servicio sin inicio: acta ${servicio.codigoActa}`,
          parrafos: [
            `El servicio estaba programado para hoy a las ${horaInicio} y no se registró su inicio.`,
            lineasServicio(servicio),
            'Comunícate con la cuadrilla; si no se va a ejecutar, reprográmalo con su motivo.',
          ],
          destinatarios: await this.destinatarios(servicio.baseId),
          entidad: 'Servicio',
          entidadId: servicio.id,
        }),
      );
    }
    return { sinInicio: dias.length, notificaciones: resumen };
  }

  /**
   * Avisa de los servicios ejecutados que al día siguiente siguen sin las fotos obligatorias. Una
   * vez por servicio, y solo de los culminados en los últimos días: evita una avalancha en la
   * primera corrida.
   */
  async avisarSinEvidencias(hoy: string = hoyEnLima()) {
    const inicioDeHoy = new Date(`${hoy}T00:00:00-05:00`);
    const servicios = await leerSinEvidencias(this.prisma, {
      culminadoEn: {
        lt: inicioDeHoy,
        gte: new Date(inicioDeHoy.getTime() - VENTANA_AVISO_VENCIDO_DIAS * DIA_MS),
      },
    });
    const resumen = resumenVacio();
    for (const servicio of servicios) {
      contar(
        resumen,
        await this.notificar({
          clave: `SIN_EVIDENCIAS:${servicio.id}`,
          tipo: TIPOS_NOTIFICACION.SIN_EVIDENCIAS,
          asunto: `Servicio sin evidencias: acta ${servicio.codigoActa}`,
          parrafos: [
            `El servicio culminó el ${formatoFechaHora(servicio.culminadoEn as Date)}. ${servicio.falta}.`,
            lineasServicio(servicio),
            'Pide las fotos a la cuadrilla y agrégalas en Acta de liquidación.',
          ],
          destinatarios: await this.destinatarios(servicio.baseId),
          entidad: 'Servicio',
          entidadId: servicio.id,
        }),
      );
    }
    return { hoy, sinEvidencias: servicios.length, notificaciones: resumen };
  }

  // ───────────────────────────── Grúa solicitada (REQ-147) ─────────────────────────────

  /**
   * Avisa a Gerencia que una ficha pide grúa y todavía no se contrató, una vez por servicio. Se
   * llama al guardar la línea y en una revisión periódica, por si la grúa entró por otro camino
   * (una sugerencia aceptada o un adicional). El envío no se espera.
   */
  async avisarGruasSolicitadas(servicioId?: number) {
    const pedidas = (
      await leerGruasPedidas(this.prisma, servicioId === undefined ? {} : { id: servicioId })
    ).filter((g) => g.contratadaEn === null);
    const resumen = resumenVacio();
    if (pedidas.length === 0) return { pedidas: 0, notificaciones: resumen };
    const destinatarios = await this.correosDe({ rol: Rol.GERENCIA });
    for (const grua of pedidas) {
      contar(
        resumen,
        await this.notificar(
          {
            clave: `GRUA_SOLICITADA:${grua.servicioId}`,
            tipo: TIPOS_NOTIFICACION.GRUA_SOLICITADA,
            asunto: `Grúa por contratar: acta ${grua.codigoActa}`,
            parrafos: [
              `La prevalorización del servicio pide grúa: ${grua.descripciones.join('; ')}.` +
                (grua.detalle ? `\n${grua.detalle}` : ''),
              lineasServicio(grua),
              'Cuando la contrates, márcalo en la prevalorización del servicio, en B.3 Facilidades y otras actividades.',
            ],
            destinatarios,
            entidad: 'Servicio',
            entidadId: grua.servicioId,
          },
          { enSegundoPlano: true },
        ),
      );
    }
    return { pedidas: pedidas.length, notificaciones: resumen };
  }

  // ───────────────────────────── Informe de campo (REQ-151) ─────────────────────────────

  /** La cuadrilla espera el OK para cerrar el servicio: avisa una vez por envío. */
  async avisarInformeDeCampo(informeId: number) {
    const { enviadoEn, enviadoPor, dia, servicio } =
      await this.prisma.informeCampo.findUniqueOrThrow({
        where: { id: informeId },
        select: {
          enviadoEn: true,
          enviadoPor: { select: { nombre: true } },
          dia: { select: { numero: true } },
          servicio: {
            select: {
              ...seleccionServicio,
              _count: { select: { dias: { where: { estado: { in: DIAS_VIGENTES } } } } },
            },
          },
        },
      });
    const total = servicio._count.dias;
    const delDia = total > 1 ? ` del día ${dia.numero} de ${total}` : '';
    return this.notificar(
      {
        clave: `INFORME_CAMPO:${informeId}`,
        tipo: TIPOS_NOTIFICACION.INFORME_CAMPO,
        asunto: `Informe de campo${delDia} por aprobar: acta ${servicio.codigoActa}`,
        parrafos: [
          `${enviadoPor.nombre} envió el informe de campo${delDia} el ${formatoFechaHora(enviadoEn)}. ` +
            'La cuadrilla espera tu OK para cerrar el día.',
          lineasServicio(servicio),
          'Revísalo en la ficha del servicio, pestaña Ejecución: dale el OK o devuélvelo con lo que falta.',
        ],
        destinatarios: await this.destinatarios(servicio.baseId),
        entidad: 'Servicio',
        entidadId: servicio.id,
      },
      { enSegundoPlano: true },
    );
  }

  // ───────────────────────────── Cierre documentario (REQ-119) ─────────────────────────────

  /**
   * Un correo por base con los servicios ejecutados que aún no tienen el informe y el acta. Sale
   * el día en que alguno cruza un umbral de `DIAS_AVISO_CIERRE`, vence o acaba de vencer; los
   * lunes sale siempre que quede algo por vencer o vencido.
   * @param hoy día de Lima `AAAA-MM-DD` (por defecto, hoy).
   */
  async avisarCierreDocumentario(hoy: string = hoyEnLima()) {
    const ajustes = await ajustesCierre(this.parametros);
    const pendientes = (await leerCierresPendientes(this.prisma, {}, hoy, ajustes)).filter(
      (s) => -s.cierre.dias <= VENTANA_CIERRE_VENCIDO_DIAS,
    );
    const esLunes = new Date(`${hoy}T00:00:00Z`).getUTCDay() === 1;
    const porBase = new Map<number, typeof pendientes>();
    for (const s of pendientes) porBase.set(s.baseId, [...(porBase.get(s.baseId) ?? []), s]);

    const resumen = resumenVacio();
    for (const [baseId, lista] of porBase) {
      const toca =
        esLunes || lista.some((s) => tocaAvisarDocumento(s.cierre.dias, ajustes.umbrales));
      if (!toca) continue;
      const base = lista[0]!.base;
      const items = lista.map(({ codigoActa, instalacion, cierre }) => {
        const dia = formatoDia(new Date(`${cierre.vence}T00:00:00Z`));
        const situacion =
          cierre.nivel === 'VENCIDO'
            ? `venció el ${dia}`
            : cierre.dias === 0
              ? `vence hoy (${dia})`
              : `vence en ${cierre.dias} día(s), el ${dia}`;
        return `- Acta ${codigoActa} · instalación ${instalacion.numero}: ${situacion}`;
      });
      contar(
        resumen,
        await this.notificar({
          clave: `CIERRE_DOCUMENTARIO:${baseId}:${hoy}`,
          tipo: TIPOS_NOTIFICACION.CIERRE_DOCUMENTARIO,
          asunto: `Informe y acta por completar: base ${base.nombre} (${items.length})`,
          parrafos: [
            `Hay ${items.length} servicio(s) ejecutado(s) de la base ${base.nombre} ` +
              `(${base.codigo}) sin el informe y el acta. El plazo es de ${ajustes.plazoDias} ` +
              'días desde la culminación.',
            items.join('\n'),
            'Completa el expediente y genera su PDF en Acta de liquidación.',
          ],
          destinatarios: await this.destinatarios(baseId),
          entidad: 'Base',
          entidadId: baseId,
        }),
      );
    }
    return { hoy, pendientes: pendientes.length, notificaciones: resumen };
  }

  // ───────────────────────────── Vencimientos de instalaciones (REQ-121) ─────────────────────────────

  /**
   * Un correo por base con los preventivos, recertificaciones e inspecciones por vencer o vencidos.
   * Sale el día en que alguno cruza un umbral de `DIAS_AVISO_INSTALACIONES` (30 y 7), vence o acaba
   * de vencer; los lunes sale siempre que quede algo pendiente.
   * @param hoy día de Lima `AAAA-MM-DD` (por defecto, hoy).
   */
  async avisarVencimientosInstalacion(hoy: string = hoyEnLima()) {
    const umbrales = await this.parametros.listaNumeros('DIAS_AVISO_INSTALACIONES');
    const vencimientos = await leerVencimientosInstalacion(this.prisma, {}, hoy, umbrales);
    const esLunes = new Date(`${hoy}T00:00:00Z`).getUTCDay() === 1;
    const porBase = new Map<number, typeof vencimientos>();
    for (const v of vencimientos) {
      const { baseId } = v.instalacion;
      porBase.set(baseId, [...(porBase.get(baseId) ?? []), v]);
    }

    const resumen = resumenVacio();
    for (const [baseId, lista] of porBase) {
      if (!esLunes && !lista.some((v) => tocaAvisarDocumento(v.dias, umbrales))) continue;
      const { base } = lista[0]!.instalacion;
      const items = lista.map((v) => {
        const dia = formatoDia(new Date(`${v.vence}T00:00:00Z`));
        const situacion =
          v.nivel === 'VENCIDO'
            ? `venció el ${dia}`
            : v.dias === 0
              ? `vence hoy (${dia})`
              : `vence en ${v.dias} día(s), el ${dia}`;
        return (
          `- Instalación ${v.instalacion.numero} (${v.instalacion.razonSocial})` +
          `${v.tanque ? `, tanque ${v.tanque.serie}` : ''}: ` +
          `${NOMBRE_VENCIMIENTO_INSTALACION[v.tipo]} ${situacion}`
        );
      });
      contar(
        resumen,
        await this.notificar({
          clave: `VENCIMIENTO_INSTALACION:${baseId}:${hoy}`,
          tipo: TIPOS_NOTIFICACION.VENCIMIENTO_INSTALACION,
          asunto: `Vencimientos de instalaciones: base ${base.nombre} (${items.length})`,
          parrafos: [
            `Hay ${items.length} vencimiento(s) de instalaciones de la base ${base.nombre} ` +
              `(${base.codigo}) por atender.`,
            items.join('\n'),
            'Coordina el servicio con el cliente. Al realizarlo, regístralo en la ficha de la instalación.',
          ],
          destinatarios: await this.destinatarios(baseId),
          entidad: 'Base',
          entidadId: baseId,
        }),
      );
    }
    return { hoy, vencimientos: vencimientos.length, notificaciones: resumen };
  }

  // ───────────────────────────── Stock bajo el mínimo ─────────────────────────────

  /**
   * REQ-067: un correo por base con los materiales activos cuyo stock vigente (último conteo; sin
   * conteo cuenta como cero) está por debajo del stock mínimo. Uno al día por base: la clave
   * incluye el día, así el aviso se repite mientras el material siga bajo el mínimo.
   * @param hoy día de Lima `AAAA-MM-DD` (por defecto, hoy).
   */
  async avisarStockBajoMinimo(hoy: string = hoyEnLima()) {
    const bajos = (await leerExistencias(this.prisma)).filter((e) => e.bajoMinimo);
    const porBase = new Map<number, typeof bajos>();
    for (const e of bajos) porBase.set(e.baseId, [...(porBase.get(e.baseId) ?? []), e]);

    const resumen = resumenVacio();
    for (const [baseId, lista] of porBase) {
      const base = lista[0]!.base;
      const items = lista.map(
        (e) =>
          `- ${e.material.codigo} · ${e.material.descripcion}: stock ` +
          (e.stock === null
            ? `sin conteo`
            : `${formatoCantidad(e.stock)} ${e.material.unidad} (conteo del ${formatoDia(new Date(`${e.fechaConteo}T00:00:00Z`))})`) +
          `, mínimo ${formatoCantidad(e.minimo!)} ${e.material.unidad}`,
      );
      contar(
        resumen,
        await this.notificar({
          clave: `STOCK_BAJO_MINIMO:${baseId}:${hoy}`,
          tipo: TIPOS_NOTIFICACION.STOCK_BAJO_MINIMO,
          asunto: `Stock bajo el mínimo: base ${base.nombre} (${lista.length})`,
          parrafos: [
            `Hay ${lista.length} material(es) de la base ${base.nombre} (${base.codigo}) con el ` +
              'stock por debajo del mínimo.',
            items.join('\n'),
            'Solicita la reposición o registra el nuevo conteo en Almacén > Stock por base.',
          ],
          destinatarios: await this.destinatarios(baseId),
          entidad: 'Base',
          entidadId: baseId,
        }),
      );
    }
    return { hoy, bajoMinimo: bajos.length, notificaciones: resumen };
  }

  // ───────────────────────────── Escalamiento de reprogramaciones (REQ-064) ─────────────────────────────

  /**
   * Avisa que un servicio alcanzó un umbral de escalamiento por sus reprogramaciones. El supervisor
   * de Solgas no es usuario del sistema: desde su umbral se avisa a Coordinación (y a los
   * analistas de la base) para que escalen y, si la base tiene su correo (REQ-110), se le escribe
   * con un texto propio; desde el de Gerencia, también a Gerencia. Un aviso por servicio y nivel
   * (la clave no se repite).
   */
  async avisarEscalamiento(servicioId: number, nivel: NivelEscalamiento) {
    const servicio = await this.prisma.servicio.findUnique({
      where: { id: servicioId },
      select: {
        ...seleccionServicio,
        base: { select: { codigo: true, nombre: true, correoSupervisorSolgas: true } },
        reprogramaciones: true,
        historial: {
          where: { tipo: 'REPROGRAMACION' },
          orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
          take: 1,
          select: {
            despues: true,
            motivo: {
              select: {
                nombre: true,
                accion: { select: { categoria: true, responsable: true, accionSugerida: true } },
              },
            },
          },
        },
      },
    });
    if (!servicio) return null;
    const ultima = servicio.historial[0];
    const despues = (ultima?.despues ?? {}) as {
      accionTomada?: unknown;
      fechaProgramada?: unknown;
    };
    const accion = ultima?.motivo?.accion;
    const gerencia =
      nivel === 'GERENCIA'
        ? (
            await this.prisma.usuario.findMany({
              where: { rol: Rol.GERENCIA, activo: true },
              select: { id: true },
            })
          ).map((u) => u.id)
        : [];
    const nuevaFecha =
      typeof despues.fechaProgramada === 'string'
        ? `Nueva fecha programada: ${formatoDia(new Date(`${despues.fechaProgramada}T00:00:00Z`))}`
        : null;
    const correoSupervisor = servicio.base.correoSupervisorSolgas;
    if (nivel === 'SUPERVISOR_SOLGAS' && correoSupervisor) {
      // Sale de CITEC: solo lo que Solgas ya conoce del servicio, sin acciones ni datos internos.
      await this.notificar(
        {
          clave: `ESCALAMIENTO_SOLGAS:${servicio.id}`,
          tipo: TIPOS_NOTIFICACION.ESCALAMIENTO_SOLGAS,
          asunto: `Servicio reprogramado ${servicio.reprogramaciones} veces: acta ${servicio.codigoActa}`,
          parrafos: [
            `El siguiente servicio lleva ${servicio.reprogramaciones} reprogramaciones y necesita ` +
              'su apoyo para poder ejecutarse.',
            lineasServicio(servicio),
            [`Último motivo: ${ultima?.motivo?.nombre ?? 'sin motivo'}`, nuevaFecha]
              .filter(Boolean)
              .join('\n'),
            'Para coordinarlo, comuníquese con Coordinación de CITEC.',
          ],
          destinatarios: [correoSupervisor],
          entidad: 'Servicio',
          entidadId: servicio.id,
        },
        { enSegundoPlano: true },
      );
    }
    const quien =
      nivel === 'GERENCIA'
        ? 'Corresponde escalarlo a Gerencia.'
        : correoSupervisor
          ? 'Se avisó por correo al supervisor de Solgas.'
          : 'Coordinación debe escalarlo al supervisor de Solgas.';
    return this.notificar(
      {
        clave: `ESCALAMIENTO:${servicio.id}:${nivel}`,
        tipo: TIPOS_NOTIFICACION.ESCALAMIENTO,
        asunto: `${TEXTO_ESCALAMIENTO[nivel]}: acta ${servicio.codigoActa} (${servicio.reprogramaciones} reprogramaciones)`,
        parrafos: [
          `El servicio lleva ${servicio.reprogramaciones} reprogramaciones. ${quien}`,
          lineasServicio(servicio),
          [
            `Último motivo: ${ultima?.motivo?.nombre ?? 'sin motivo'}`,
            accion
              ? `Categoría: ${NOMBRE_CATEGORIA_MOTIVO[accion.categoria]} · responsable: ${accion.responsable}`
              : null,
            accion ? `Acción sugerida: ${accion.accionSugerida}` : null,
            typeof despues.accionTomada === 'string'
              ? `Acción tomada o compromiso: ${despues.accionTomada}`
              : null,
            nuevaFecha,
          ]
            .filter(Boolean)
            .join('\n'),
          'Revisa el servicio en el Plan de acción de la programación.',
        ],
        destinatarios: await this.destinatarios(servicio.baseId, gerencia),
        entidad: 'Servicio',
        entidadId: servicio.id,
      },
      // La reprogramación ya se guardó: el usuario no espera al servidor de correo.
      { enSegundoPlano: true },
    );
  }

  // ───────────────────────────── Avisos de estado al cliente (REQ-122) ─────────────────────────────

  /**
   * Avisa al contacto de la instalación que su servicio se programó, se reprogramó, se ejecutó o
   * se canceló. Lee el historial, así cubre todos los lugares donde cambia el estado, y avisa del
   * estado vigente cuando pasan unos minutos sin cambios. Cada etapa se activa por separado; una
   * desactivada o sin correo del contacto no registra nada.
   */
  async avisarClientes(ahora: Date = new Date()) {
    const resumen = resumenVacio();
    const activas = new Set<EtapaCliente>();
    for (const etapa of ETAPAS_CLIENTE) {
      if ((await this.configuracion.deAviso(tipoAvisoCliente(etapa))).activo) activas.add(etapa);
    }
    if (activas.size === 0) return { cambios: 0, notificaciones: resumen };

    const cambios = await this.prisma.historialServicio.groupBy({
      by: ['servicioId'],
      where: {
        tipo: { in: ['PROGRAMACION', 'REPROGRAMACION', 'CULMINACION', 'CANCELACION'] },
        fecha: { gte: new Date(ahora.getTime() - VENTANA_CLIENTE_HORAS * HORA_MS) },
      },
      _max: { fecha: true },
    });
    const listos = cambios.filter(
      (c) => c._max.fecha!.getTime() <= ahora.getTime() - ESPERA_CLIENTE_MIN * 60_000,
    );
    const servicios = await this.prisma.servicio.findMany({
      where: {
        id: { in: listos.map((c) => c.servicioId) },
        anuladoEn: null,
        estado: { in: [...activas] },
        instalacion: { contactoCorreo: { not: null } },
      },
      select: {
        id: true,
        estado: true,
        culminadoEn: true,
        actividad: { select: { nombre: true } },
        instalacion: { select: { numero: true, razonSocial: true, contactoCorreo: true } },
        dias: {
          where: { estado: 'PROGRAMADO' },
          orderBy: { fecha: 'asc' },
          select: { fecha: true, horaInicio: true },
        },
      },
    });
    const hoy = diaLima(ahora);
    for (const { id, estado, culminadoEn, actividad, instalacion, dias } of servicios) {
      const etapa = estado as EtapaCliente;
      const correo = instalacion.contactoCorreo?.trim() ?? '';
      if (!esCorreo(correo)) continue;
      const fechas = dias.map((d) => d.fecha.toISOString().slice(0, 10));
      const horaInicio = dias[0]?.horaInicio ?? null;
      const culminado = culminadoEn ? diaLima(culminadoEn) : null;
      let marca = '';
      if (etapa === 'PROGRAMADO' || etapa === 'REPROGRAMADO') {
        // Sin días por trabajar, o registrado cuando la fecha ya pasó, no hay nada que anunciar.
        if (!fechas[0] || fechas[0] < hoy) continue;
        marca = `:${fechas[0]}:${horaInicio ?? ''}:${fechas.length}`;
      } else if (etapa === 'EJECUTADO') {
        const desde = ahora.getTime() - VENTANA_CLIENTE_EJECUTADO_DIAS * DIA_MS;
        if (!culminadoEn || culminadoEn.getTime() < desde) continue;
      }
      const { asunto, parrafos } = mensajeEstadoCliente(etapa, {
        razonSocial: instalacion.razonSocial,
        numeroInstalacion: instalacion.numero,
        actividad: actividad.nombre,
        dias: fechas,
        horaInicio,
        culminado,
      });
      const tipo = tipoAvisoCliente(etapa);
      contar(
        resumen,
        await this.notificar({
          clave: `${tipo}:${id}${marca}`,
          tipo,
          asunto,
          parrafos,
          destinatarios: [correo],
          entidad: 'Servicio',
          entidadId: id,
        }),
      );
    }
    return { cambios: listos.length, notificaciones: resumen };
  }

  // ───────────────────────────── Consulta y prueba ─────────────────────────────

  async listar(consulta: {
    estado?: EstadoNotificacion;
    tipo?: string;
    desde?: string;
    hasta?: string;
    pagina: number;
    porPagina: number;
  }) {
    // Días de Lima (UTC−5, sin horario de verano); «hasta» es inclusivo.
    const creadoEn: Prisma.DateTimeFilter = {};
    if (consulta.desde) creadoEn.gte = new Date(`${consulta.desde}T00:00:00-05:00`);
    if (consulta.hasta) {
      creadoEn.lt = new Date(new Date(`${consulta.hasta}T00:00:00-05:00`).getTime() + DIA_MS);
    }
    const where: Prisma.NotificacionWhereInput = {
      estado: consulta.estado,
      tipo: consulta.tipo,
      ...(consulta.desde || consulta.hasta ? { creadoEn } : {}),
    };
    const [total, datos] = await this.prisma.$transaction([
      this.prisma.notificacion.count({ where }),
      this.prisma.notificacion.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (consulta.pagina - 1) * consulta.porPagina,
        take: consulta.porPagina,
      }),
    ]);
    return { total, pagina: consulta.pagina, porPagina: consulta.porPagina, datos };
  }

  /** Envía un correo de prueba con la configuración vigente. Queda registrado como cualquier otro. */
  async enviarPrueba(correo: string, solicitante: { id: number; nombre: string }) {
    const ahora = new Date();
    const notificacion = await this.notificar({
      clave: `PRUEBA:${solicitante.id}:${ahora.getTime()}:${Math.random().toString(36).slice(2, 8)}`,
      tipo: TIPOS_NOTIFICACION.PRUEBA,
      asunto: 'Correo de prueba del Sistema de Control de Servicios',
      parrafos: [
        `Este es un correo de prueba solicitado por ${solicitante.nombre} el ` +
          `${formatoFechaHora(ahora)}.`,
        'Si lo recibes, el envío de alertas por correo está bien configurado.',
      ],
      destinatarios: [correo],
      entidad: 'Usuario',
      entidadId: solicitante.id,
    });
    return notificacion;
  }
}
