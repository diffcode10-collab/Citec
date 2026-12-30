import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import argon2 from 'argon2';
import { randomInt } from 'node:crypto';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { ResultadoAcceso } from '../generated/prisma/enums.js';
import { cuerpoTexto, textoAHtml } from '../notificaciones/plantillas.js';
import { TRANSPORTE_CORREO, type TransporteCorreo } from '../notificaciones/transporte-correo.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AccesosService, type Origen } from './accesos.service.js';
import { LimiteIntentos } from './limite-intentos.js';

export const MINUTOS_CLAVE_TEMPORAL = 30;
/** Entre un correo y otro a la misma cuenta. */
export const MINUTOS_ENTRE_CORREOS = 3;
/** Pedidos de recuperación por conexión cada 15 minutos. */
export const MAX_RECUPERACIONES_POR_CONEXION = 10;

const ASUNTO = 'Tu contraseña temporal';
// Sin caracteres que se confunden al copiarlos a mano (0/o, 1/l/i).
const ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789';

export function generarClaveTemporal(): string {
  const grupo = () =>
    Array.from({ length: 4 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
  return [grupo(), grupo(), grupo()].join('-');
}

/**
 * «Olvidé mi contraseña» (REQ-128): envía una contraseña temporal al correo registrado. La actual
 * sigue valiendo hasta que se use la temporal, así nadie deja fuera a otro con solo pedirla.
 */
@Injectable()
export class RecuperacionService {
  private readonly logger = new Logger(RecuperacionService.name);
  private readonly limite = new LimiteIntentos(MAX_RECUPERACIONES_POR_CONEXION, 15);
  private readonly enCurso = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly accesos: AccesosService,
    @Inject(TRANSPORTE_CORREO) private readonly transporte: TransporteCorreo,
  ) {}

  /** Responde igual exista o no la cuenta; el trabajo sigue aparte para que tampoco lo diga el tiempo. */
  async pedir(identificador: string, origen: Origen): Promise<void> {
    this.limite.tomar(origen.ip);
    if (!(await this.transporte.estaConfigurado())) {
      throw new ServiceUnavailableException(
        'La recuperación por correo todavía no está activa. Pide a Coordinación o Gerencia que restablezca tu contraseña',
      );
    }
    const tarea = this.procesar(identificador, origen)
      .catch((error: unknown) => this.logger.error(`Recuperación: ${mensaje(error)}`))
      .finally(() => this.enCurso.delete(tarea));
    this.enCurso.add(tarea);
  }

  /** Espera los envíos en curso (cierre ordenado y pruebas). */
  async terminarPendientes(): Promise<void> {
    await Promise.all(this.enCurso);
  }

  async onModuleDestroy() {
    await this.terminarPendientes();
  }

  private async procesar(identificador: string, origen: Origen) {
    const texto = identificador.trim();
    // Un correo puede estar en más de una cuenta (oficina y app): cada una recibe la suya.
    const cuentas = await this.prisma.usuario.findMany({
      where: {
        activo: true,
        OR: [
          { usuario: texto.toLowerCase() },
          { correo: { equals: texto.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } },
        ],
      },
      select: { id: true, usuario: true, nombre: true, correo: true },
      take: 5,
    });
    for (const cuenta of cuentas) await this.enviarA(cuenta, origen);
  }

  private async enviarA(
    cuenta: { id: number; usuario: string; nombre: string; correo: string | null },
    origen: Origen,
  ) {
    const ahora = new Date();
    // Reserva atómica: dos pedidos a la vez envían un solo correo.
    const { count } = await this.prisma.usuario.updateMany({
      where: {
        id: cuenta.id,
        OR: [
          { recuperacionPedidaEn: null },
          {
            recuperacionPedidaEn: {
              lt: new Date(ahora.getTime() - MINUTOS_ENTRE_CORREOS * 60_000),
            },
          },
        ],
      },
      data: { recuperacionPedidaEn: ahora },
    });
    if (count === 0) return;

    if (!cuenta.correo) {
      await this.accesos.registrar(cuenta.id, ResultadoAcceso.RECUPERACION_SIN_CORREO, origen);
      return;
    }

    const clave = generarClaveTemporal();
    const hash = await argon2.hash(clave);
    await this.prisma.usuario.update({
      where: { id: cuenta.id },
      data: {
        claveTemporalHash: hash,
        claveTemporalExpira: new Date(Date.now() + MINUTOS_CLAVE_TEMPORAL * 60_000),
      },
    });
    const texto = cuerpoTexto([
      `Hola, ${cuenta.nombre}:`,
      'Pediste recuperar tu acceso al Sistema de Control de Servicios de CITEC.',
      `Usuario: ${cuenta.usuario}\nContraseña temporal: ${clave}`,
      `Vence en ${MINUTOS_CLAVE_TEMPORAL} minutos y sirve una sola vez. Al ingresar, el sistema te pedirá crear una contraseña nueva.`,
      'Si no la pediste, ignora este correo: tu contraseña actual sigue funcionando. No compartas esta contraseña con nadie.',
    ]);
    try {
      // No pasa por la tabla `notificacion`: allí quedaría escrita la contraseña temporal.
      await this.transporte.enviar({
        para: [cuenta.correo],
        asunto: ASUNTO,
        texto,
        html: textoAHtml(ASUNTO, texto),
      });
    } catch (error) {
      await this.prisma.usuario.updateMany({
        where: { id: cuenta.id, claveTemporalHash: hash },
        data: { claveTemporalHash: null, claveTemporalExpira: null, recuperacionPedidaEn: null },
      });
      await this.accesos.registrar(cuenta.id, ResultadoAcceso.RECUPERACION_FALLIDA, origen);
      this.logger.error(`No se pudo enviar la contraseña temporal: ${mensaje(error)}`);
      return;
    }
    await this.accesos.registrar(cuenta.id, ResultadoAcceso.RECUPERACION_ENVIADA, origen);
    await this.bitacora.registrar({
      entidad: 'Usuario',
      entidadId: cuenta.id,
      accion: 'RECUPERACION',
      motivo: 'Contraseña temporal enviada al correo registrado',
    });
  }
}

const mensaje = (error: unknown) => (error instanceof Error ? error.message : String(error));
