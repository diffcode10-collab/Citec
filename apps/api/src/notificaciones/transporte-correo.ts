import { Injectable, Logger, Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service.js';
import { descifrar } from './cifrado.js';

/** Token del transporte de correo. En pruebas se sustituye con `.overrideProvider(...)`. */
export const TRANSPORTE_CORREO = Symbol('TRANSPORTE_CORREO');

export interface MensajeCorreo {
  para: string[];
  asunto: string;
  texto: string;
  html: string;
}

export interface TransporteCorreo {
  /** `false` si no hay correo configurado: las notificaciones quedan OMITIDA y solo se registran. */
  estaConfigurado(): Promise<boolean>;
  /** Envía el correo. Lanza un error si el servidor lo rechaza. */
  enviar(mensaje: MensajeCorreo): Promise<void>;
}

export const EN_PRUEBAS = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

/** De dónde sale la configuración vigente. */
export type OrigenCorreo = 'SISTEMA' | 'SERVIDOR' | 'NINGUNO';

export interface ServidorCorreo {
  origen: OrigenCorreo;
  host: string;
  puerto: number;
  usuario: string | null;
  clave: string | null;
  remitente: { name: string; address: string } | string;
}

/**
 * Configuración vigente del correo (REQ-110): la del sistema si existe y está activa; si no, las
 * variables `SMTP_*` del servidor. Se lee en cada envío, así un cambio rige de inmediato.
 */
@Injectable()
export class ConfiguracionServidorCorreo {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** Secreto del servidor del que se deriva la llave de cifrado de la contraseña. */
  get secreto(): string {
    return this.config.getOrThrow<string>('JWT_SECRET');
  }

  delServidor(): ServidorCorreo | null {
    const host = this.config.get<string>('SMTP_HOST')?.trim();
    if (!host) return null;
    const usuario = this.config.get<string>('SMTP_USER')?.trim() || null;
    return {
      origen: 'SERVIDOR',
      host,
      puerto: Number(this.config.get<string>('SMTP_PORT') ?? 587) || 587,
      usuario,
      clave: this.config.get<string>('SMTP_PASS') || null,
      remitente:
        this.config.get<string>('SMTP_FROM')?.trim() || usuario || 'no-responder@localhost',
    };
  }

  async vigente(): Promise<ServidorCorreo | null> {
    const guardada = await this.prisma.configuracionCorreo.findUnique({ where: { id: 1 } });
    if (!guardada) return this.delServidor();
    // Desactivado a propósito desde el sistema: no se envía aunque el servidor tenga SMTP.
    if (!guardada.activo) return null;
    return {
      origen: 'SISTEMA',
      host: guardada.host,
      puerto: guardada.puerto,
      usuario: guardada.usuario,
      clave: guardada.claveCifrada ? descifrar(guardada.claveCifrada, this.secreto) : null,
      remitente: { name: guardada.remitenteNombre, address: guardada.remitenteCorreo },
    };
  }
}

/** Transporte SMTP con Nodemailer sobre la configuración vigente. */
@Injectable()
class TransporteSmtp implements TransporteCorreo {
  constructor(private readonly servidor: ConfiguracionServidorCorreo) {}

  async estaConfigurado(): Promise<boolean> {
    // Red de seguridad: las pruebas nunca envían correos reales aunque el .env tenga SMTP.
    return !EN_PRUEBAS && (await this.servidor.vigente()) !== null;
  }

  async enviar(mensaje: MensajeCorreo): Promise<void> {
    const vigente = EN_PRUEBAS ? null : await this.servidor.vigente();
    if (!vigente) throw new Error('El correo no está configurado');
    if (vigente.usuario && vigente.clave === null) {
      throw new Error(
        'La contraseña del correo no se puede leer: vuelve a escribirla en Notificaciones',
      );
    }
    const transporte = nodemailer.createTransport({
      host: vigente.host,
      port: vigente.puerto,
      // 465 es SMTP sobre TLS; en los demás se negocia STARTTLS.
      secure: vigente.puerto === 465,
      // Con contraseña configurada en el sistema, nunca viaja sin cifrar.
      requireTLS: vigente.origen === 'SISTEMA' && Boolean(vigente.usuario),
      auth: vigente.usuario ? { user: vigente.usuario, pass: vigente.clave ?? '' } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    });
    try {
      await transporte.sendMail({
        from: vigente.remitente,
        to: mensaje.para,
        subject: mensaje.asunto,
        text: mensaje.texto,
        html: mensaje.html,
      });
    } finally {
      transporte.close();
    }
  }
}

export const proveedorTransporteCorreo: Provider = {
  provide: TRANSPORTE_CORREO,
  inject: [ConfiguracionServidorCorreo],
  useFactory: async (servidor: ConfiguracionServidorCorreo): Promise<TransporteCorreo> => {
    const transporte = new TransporteSmtp(servidor);
    if (!EN_PRUEBAS) {
      const configurado = await transporte.estaConfigurado().catch(() => false);
      if (!configurado) {
        new Logger('TransporteCorreo').warn(
          'Correo sin configurar: los avisos no se envían, solo se registran (OMITIDA)',
        );
      }
    }
    return transporte;
  },
};
