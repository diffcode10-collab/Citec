import { describe, expect, it } from 'vitest';
import {
  ELEMENTOS_INSTALACION,
  elementosDelActa,
  elementosDeParte,
  MAXIMO_ELEMENTOS_POR_TIPO,
  normalizarElementos,
  observacionDeEquipo,
  repartirEnHojas,
  type BloqueDeHoja,
  type ElementoDeFotos,
} from './informe-largo';
import { casilleroCompleto, casillerosDePlantilla, faltaEnCasillero } from './plantilla-informe';

// Valores ficticios.
describe('accesorios en redes y equipos (REQ-153)', () => {
  it('trae los 7 accesorios de red y los 9 equipos del formato, sin repetir claves', () => {
    expect(elementosDeParte('RED')).toHaveLength(7);
    expect(elementosDeParte('EQUIPO')).toHaveLength(9);
    expect(new Set(ELEMENTOS_INSTALACION.map((e) => e.clave)).size).toBe(16);
    for (const { datos } of ELEMENTOS_INSTALACION) {
      expect(new Set(datos.map((d) => d.clave)).size).toBe(datos.length);
    }
  });

  it('descarta tipos y datos desconocidos, recorta los textos y quita las filas vacías', () => {
    expect(
      normalizarElementos({
        REGULADOR_PRIMERA: [
          { marca: '  Marca Demo ', codigo: 'C-1', color: 'rojo' },
          { marca: '   ' },
          null,
        ],
        TABLERO: [{ tag: 'T-01', marca: 'no va en el tablero' }],
        COHETE: [{ marca: 'X' }],
        BOMBA: 'no es una lista',
      }),
    ).toEqual({
      REGULADOR_PRIMERA: [{ marca: 'Marca Demo', codigo: 'C-1' }],
      TABLERO: [{ tag: 'T-01' }],
    });
    expect(normalizarElementos(null)).toEqual({});
    const muchos = Array.from({ length: 50 }, (_, i) => ({ serie: `S-${i}` }));
    expect(normalizarElementos({ EXTINTOR: muchos }).EXTINTOR).toHaveLength(
      MAXIMO_ELEMENTOS_POR_TIPO,
    );
  });

  it('el tipo corregido en el acta manda completo, también para decir que no hay', () => {
    const deInstalacion = {
      EXTINTOR: [{ serie: 'E-1' }, { serie: 'E-2' }],
      BOMBA: [{ marca: 'Bomba Demo' }],
    };
    const delActa = elementosDelActa(deInstalacion, {
      EXTINTOR: [{ serie: 'E-3' }],
      BOMBA: normalizarElementos({ BOMBA: [] }).BOMBA,
    });
    expect(delActa.EXTINTOR).toEqual([{ serie: 'E-3' }]);
    expect(delActa.BOMBA).toEqual([]);
    expect(delActa.VAPORIZADOR).toEqual([]);
    expect(elementosDelActa(deInstalacion, {}).BOMBA).toEqual([{ marca: 'Bomba Demo' }]);
  });

  it('sin observación, dice «NINGUNA» si hay equipo y «NO APLICA» si no', () => {
    expect(observacionDeEquipo(' Fuga en la base ', true)).toBe('Fuga en la base');
    expect(observacionDeEquipo('', true)).toBe('NINGUNA');
    expect(observacionDeEquipo(undefined, false)).toBe('NO APLICA');
  });
});

describe('casilleros con sección y motivo (REQ-153)', () => {
  const item = {
    id: 1,
    descripcion: 'Vaporizador',
    modo: 'FOTO' as const,
    fotosMinimas: 1,
    porTanque: false,
    obligatorio: true,
  };

  it('el casillero hereda la sección del ítem; sin sección, es un trabajo', () => {
    expect(casillerosDePlantilla([{ ...item, seccion: 'ELEMENTOS' }], [])[0]!.seccion).toBe(
      'ELEMENTOS',
    );
    expect(casillerosDePlantilla([item], [])[0]!.seccion).toBe('TRABAJOS');
  });

  it('un elemento que no existe o es inaccesible deja de faltar', () => {
    const casillero = { ...item, fotos: 0, verificado: false };
    expect(faltaEnCasillero(casillero)).toBe('falta 1 foto');
    expect(faltaEnCasillero({ ...casillero, sinFoto: 'NO_CUENTA' })).toBeNull();
    expect(casilleroCompleto({ ...casillero, sinFoto: 'INACCESIBLE' })).toBe(true);
    // Un video sin verificar no se salva con un motivo.
    expect(casilleroCompleto({ ...casillero, modo: 'VIDEO', sinFoto: 'NO_CUENTA' })).toBe(false);
  });
});

describe('reparto de las fotos en hojas (REQ-153)', () => {
  const elemento = (
    titulo: string,
    fotos: number[],
    extra: Partial<ElementoDeFotos<number>> = {},
  ): ElementoDeFotos<number> => ({ encabezados: [], titulo, nota: null, fotos, ...extra });
  const fotosDe = (hoja: BloqueDeHoja<number>[]) =>
    hoja.flatMap((b) => (b.tipo === 'FOTO' ? [b.foto] : []));

  it('pone hasta dos fotos por hoja, aunque sean de elementos distintos', () => {
    const hojas = repartirEnHojas([
      elemento('Placa 1', [1]),
      elemento('Placa 2', [2]),
      elemento('Placa 3', [3]),
    ]);
    expect(hojas.map(fotosDe)).toEqual([[1, 2], [3]]);
  });

  it('no separa el antes del después', () => {
    const hojas = repartirEnHojas([elemento('Placa', [1]), elemento('Pintado', [2, 3])]);
    expect(hojas.map(fotosDe)).toEqual([[1], [2, 3]]);
  });

  it('con más de dos fotos sigue en otra hoja, sin repetir el título ni perder fotos', () => {
    const hojas = repartirEnHojas([elemento('Anclajes', [1, 2, 3, 4, 5])]);
    expect(hojas.map(fotosDe)).toEqual([[1, 2], [3, 4], [5]]);
    expect(hojas.flat().filter((b) => b.tipo === 'TITULO')).toHaveLength(1);
  });

  it('los que no llevan foto comparten hoja y el título de la sección va con el primero', () => {
    const sinFoto = Array.from({ length: 12 }, (_, i) =>
      elemento(`Equipo ${i + 1}`, [], {
        nota: '*NO CUENTA CON DICHO ELEMENTO',
        encabezados: i === 0 ? [{ tipo: 'SECCION', texto: '8. ELEMENTOS' }] : [],
      }),
    );
    const hojas = repartirEnHojas(sinFoto);
    expect(hojas).toHaveLength(1);
    expect(hojas[0]!.slice(0, 3).map((b) => b.tipo)).toEqual(['SECCION', 'TITULO', 'NOTA']);
    expect(repartirEnHojas([...sinFoto, ...sinFoto, ...sinFoto]).length).toBeGreaterThan(1);
  });

  it('sin elementos no hay hojas', () => {
    expect(repartirEnHojas([])).toEqual([]);
  });
});
