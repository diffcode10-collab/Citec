import { describe, expect, it } from 'vitest';
import {
  casilleroCompleto,
  casillerosDePlantilla,
  claveCasillero,
  faltaEnCasillero,
  fotosMinimasDelModo,
  fotosPendientes,
  type ItemDePlantilla,
} from './plantilla-informe';

const item = (id: number, descripcion: string, extra: Partial<ItemDePlantilla> = {}) => ({
  id,
  descripcion,
  modo: 'FOTO' as const,
  fotosMinimas: 1,
  porTanque: false,
  obligatorio: true,
  ...extra,
});

describe('Plantillas de informe (REQ-100)', () => {
  it('la cantidad de fotos respeta el modo', () => {
    expect(fotosMinimasDelModo('FOTO')).toBe(1);
    expect(fotosMinimasDelModo('ANTES_DESPUES')).toBe(2);
    expect(fotosMinimasDelModo('ANTES_DESPUES', 1)).toBe(2);
    expect(fotosMinimasDelModo('FOTO', 4)).toBe(4);
    expect(fotosMinimasDelModo('FOTO', 99)).toBe(10);
    expect(fotosMinimasDelModo('VIDEO', 3)).toBe(0);
  });

  it('con un tanque no repite ni numera', () => {
    const casilleros = casillerosDePlantilla(
      [item(1, 'Fachada'), item(2, 'Placa del tanque', { porTanque: true })],
      [70],
    );
    expect(casilleros.map((c) => [c.descripcion, c.tanqueId])).toEqual([
      ['Fachada', null],
      ['Placa del tanque', 70],
    ]);
  });

  it('con varios tanques repite el bloque completo por tanque y lo numera', () => {
    const casilleros = casillerosDePlantilla(
      [
        item(1, 'Fachada'),
        item(2, 'Placa', { porTanque: true }),
        item(3, 'Válvula de llenado', { porTanque: true, modo: 'ANTES_DESPUES', fotosMinimas: 2 }),
        item(4, 'Extintor'),
        item(5, 'Anclajes', { porTanque: true }),
      ],
      [70, 71],
    );
    expect(casilleros.map((c) => c.descripcion)).toEqual([
      'Fachada',
      'Placa · Tanque N°1',
      'Válvula de llenado · Tanque N°1',
      'Placa · Tanque N°2',
      'Válvula de llenado · Tanque N°2',
      'Extintor',
      'Anclajes · Tanque N°1',
      'Anclajes · Tanque N°2',
    ]);
    expect(casilleros[2]).toMatchObject({ plantillaItemId: 3, tanqueId: 70, fotosMinimas: 2 });
    expect(new Set(casilleros.map((c) => claveCasillero(c.plantillaItemId, c.tanqueId))).size).toBe(
      8,
    );
  });

  it('sin tanques, el ítem por tanque sale una vez', () => {
    const casilleros = casillerosDePlantilla([item(2, 'Placa', { porTanque: true })], []);
    expect(casilleros).toHaveLength(1);
    expect(casilleros[0]!.tanqueId).toBeNull();
  });

  it('dice qué falta en un casillero obligatorio', () => {
    const base = { fotosMinimas: 2, obligatorio: true, verificado: false };
    expect(faltaEnCasillero({ ...base, modo: 'ANTES_DESPUES', fotos: 0 })).toBe('faltan 2 fotos');
    expect(faltaEnCasillero({ ...base, modo: 'ANTES_DESPUES', fotos: 1 })).toBe('falta 1 foto');
    expect(faltaEnCasillero({ ...base, modo: 'ANTES_DESPUES', fotos: 2 })).toBeNull();
    expect(fotosPendientes({ ...base, modo: 'ANTES_DESPUES', fotos: 5 })).toBe(0);
  });

  it('el video se cumple al verificarlo, sin subir archivo', () => {
    const video = { modo: 'VIDEO' as const, fotosMinimas: 0, obligatorio: true, fotos: 0 };
    expect(faltaEnCasillero({ ...video, verificado: false })).toBe('falta verificar el video');
    expect(casilleroCompleto({ ...video, verificado: true })).toBe(true);
  });

  it('lo opcional y los grupos libres no cuentan como faltantes', () => {
    expect(
      faltaEnCasillero({
        modo: 'FOTO',
        fotosMinimas: 1,
        obligatorio: false,
        fotos: 0,
        verificado: false,
      }),
    ).toBeNull();
    const libre = {
      modo: 'LIBRE' as const,
      fotosMinimas: 0,
      obligatorio: false,
      verificado: false,
    };
    expect(faltaEnCasillero({ ...libre, fotos: 0 })).toBeNull();
    expect(casilleroCompleto({ ...libre, fotos: 0 })).toBe(false);
    expect(casilleroCompleto({ ...libre, fotos: 1 })).toBe(true);
  });
});
