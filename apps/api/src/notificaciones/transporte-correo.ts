import { Logger, Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

/** Token del transporte de correo. En pruebas se sustituye con `.overrideProvider(...)`. */
export const TRANSPORTE_CORREO = Symbol('TRANSPORTE_CORREO');

export interface MensajeCorreo {
  para: string[];
  asunto: string;
  texto: string;
  html: string;
}

export interface TransporteCorreo {
  /** `false` si no hay SMTP configurado: las notificaciones quedan OMITIDA y solo se registran. */
  readonly configurado: boolean;
  /** Envía el correo. Lanza un error si el servidor lo rechaza. */
  enviar(mensaje: MensajeCorreo): Promise<void>;
}

export const EN_PRUEBAS = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

/** Transporte que no envía nada (sin `SMTP_HOST`, o en pruebas). */
class TransporteDesactivado implements TransporteCorreo {
  readonly configurado = false;
  async enviar(): Promise<void> {
    throw new Error('El SMTP no está configurado');
  }
}

/** Transporte SMTP con Nodemailer, a partir de `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` y `SMTP_FROM`. */
class TransporteSmtp implements TransporteCorreo {
  readonly configurado = true;
  private readonly transporte: Transporter;

  constructor(
    host: string,
    puerto: number,
    usuario: string | undefined,
    clave: string | undefined,
    private readonly remitente: string,
  ) {
    this.transporte = nodemailer.createTransport({
      host,
      port: puerto,
      // 465 es SMTP sobre TLS; en 587 y 25 se negocia STARTTLS.
      secure: puerto === 465,
      auth: usuario ? { user: usuario, pass: clave ?? '' } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    });
  }

  async enviar(mensaje: MensajeCorreo): Promise<void> {
    await this.transporte.sendMail({
      from: this.remitente,
      to: mensaje.para.join(', '),
      subject: mensaje.asunto,
      text: mensaje.texto,
      html: mensaje.html,
    });
  }
}

/** Proveedor por defecto: SMTP si `SMTP_HOST` tiene valor; si no, desactivado (modo desarrollo). */
export const proveedorTransporteCorreo: Provider = {
  provide: TRANSPORTE_CORREO,
  inject: [ConfigService],
  useFactory: (config: ConfigService): TransporteCorreo => {
    const logger = new Logger('TransporteCorreo');
    const host = config.get<string>('SMTP_HOST')?.trim();
    // Red de seguridad: las pruebas nunca envían correos reales aunque el .env tenga SMTP.
    if (!host || EN_PRUEBAS) {
      if (!EN_PRUEBAS) {
        logger.warn('SMTP_HOST vacío: los correos no se envían, solo se registran (OMITIDA)');
      }
      return new TransporteDesactivado();
    }
    const puerto = Number(config.get<string>('SMTP_PORT') ?? 587) || 587;
    const usuario = config.get<string>('SMTP_USER')?.trim() || undefined;
    const remitente =
      config.get<string>('SMTP_FROM')?.trim() || usuario || 'no-responder@localhost';
    return new TransporteSmtp(host, puerto, usuario, config.get<string>('SMTP_PASS'), remitente);
  },
};
