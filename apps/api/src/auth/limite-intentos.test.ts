import { describe, expect, it } from 'vitest';
import { claveDeConexion, LimiteIntentos } from './limite-intentos.js';

describe('Límite de intentos por conexión (REQ-128)', () => {
  it('corta al llegar al máximo, avisa cuánto falta y se libera al pasar el tiempo', () => {
    const limite = new LimiteIntentos(2, 15);
    limite.tomar('10.0.0.1', 0);
    limite.tomar('10.0.0.1', 0);
    expect(() => limite.tomar('10.0.0.1', 14 * 60_000)).toThrow(/Espera 1 minuto e/);
    expect(() => limite.tomar('10.0.0.2', 0)).not.toThrow();
    expect(() => limite.tomar('10.0.0.1', 15 * 60_000)).not.toThrow();
  });

  it('un ingreso correcto no gasta el límite', () => {
    const limite = new LimiteIntentos(1, 15);
    for (let i = 0; i < 5; i++) {
      limite.tomar('10.0.0.1', 0);
      limite.devolver('10.0.0.1');
    }
    expect(() => limite.tomar('10.0.0.1', 0)).not.toThrow();
  });

  it('agrupa IPv6 por bloque /64 y reconoce la IPv4 escrita como IPv6', () => {
    expect(claveDeConexion('2001:db8:1:2:aaaa::1')).toBe(claveDeConexion('2001:db8:1:2::99'));
    expect(claveDeConexion('2001:db8:1:3::1')).not.toBe(claveDeConexion('2001:db8:1:2::1'));
    expect(claveDeConexion('::ffff:10.0.0.1')).toBe('10.0.0.1');
  });
});
