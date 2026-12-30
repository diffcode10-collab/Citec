import { HttpException, HttpStatus } from '@nestjs/common';

/** Agrupa la conexión: en IPv6 cada cliente recibe un bloque /64 completo, no una dirección. */
export function claveDeConexion(ip: string | undefined): string {
  if (!ip) return 'desconocida';
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return v4[1]!;
  const [inicio = '', fin] = ip.toLowerCase().split('::');
  const cabeza = inicio ? inicio.split(':') : [];
  const cola = fin ? fin.split(':') : [];
  const ceros = fin === undefined ? 0 : Math.max(0, 8 - cabeza.length - cola.length);
  return [...cabeza, ...Array<string>(ceros).fill('0'), ...cola].slice(0, 4).join(':');
}

/**
 * Límite de intentos por conexión (REQ-128). Vive en memoria: cada ambiente corre un solo proceso
 * de la API, y así el conteo es atómico aunque lleguen muchas peticiones a la vez.
 */
export class LimiteIntentos {
  private readonly conteos = new Map<string, { usados: number; hasta: number }>();

  constructor(
    private readonly maximo: number,
    private readonly minutos: number,
  ) {}

  /** Cuenta un intento. Lanza 429 si la conexión ya agotó los suyos. */
  tomar(ip: string | undefined, ahora = Date.now()): void {
    if (this.conteos.size > 5_000) this.limpiar(ahora);
    const clave = claveDeConexion(ip);
    const actual = this.conteos.get(clave);
    if (!actual || actual.hasta <= ahora) {
      this.conteos.set(clave, { usados: 1, hasta: ahora + this.minutos * 60_000 });
      return;
    }
    if (actual.usados >= this.maximo) {
      const espera = Math.max(1, Math.ceil((actual.hasta - ahora) / 60_000));
      throw new HttpException(
        `Demasiados intentos desde esta conexión. Espera ${espera} ${espera === 1 ? 'minuto' : 'minutos'} e inténtalo de nuevo`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    actual.usados += 1;
  }

  /** Devuelve el intento: un ingreso correcto no gasta el límite de una oficina compartida. */
  devolver(ip: string | undefined): void {
    const actual = this.conteos.get(claveDeConexion(ip));
    if (actual && actual.usados > 0) actual.usados -= 1;
  }

  private limpiar(ahora: number) {
    for (const [clave, { hasta }] of this.conteos) if (hasta <= ahora) this.conteos.delete(clave);
  }
}
