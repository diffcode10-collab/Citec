import { describe, expect, it } from 'vitest';
import {
  accesoriosDelActa,
  CAMPOS_EXPEDIENTE,
  CONCLUSION_APERTURA,
  CONCLUSION_CIERRE,
  conSeriesDeRotacion,
  estadoExpediente,
  grupoCotizacion,
  hojasDeFotos,
  marcasDeSustento,
  normalizarAccesorios,
  opcionTipoInstalacion,
  partesDeFecha,
  proponerConclusiones,
  TIPOS_ANEXO,
  valorDelCampo,
} from './expediente-acta';

describe('campos del expediente', () => {
  it('no repite claves', () => {
    const claves = CAMPOS_EXPEDIENTE.map((c) => c.clave);
    expect(new Set(claves).size).toBe(claves.length);
  });

  it('lo corregido a mano manda sobre lo automático, incluso para vaciarlo', () => {
    expect(valorDelCampo('Automático', undefined)).toBe('Automático');
    expect(valorDelCampo('Automático', ' Corregido ')).toBe('Corregido');
    expect(valorDelCampo('Automático', '')).toBe('');
    expect(valorDelCampo(null, undefined)).toBe('');
  });

  it('reconoce el tipo de instalación sin importar tildes ni mayúsculas', () => {
    expect(opcionTipoInstalacion('AVICOLA')).toBe('Avícola');
    expect(opcionTipoInstalacion(' doméstico ')).toBe('Doméstico');
    expect(opcionTipoInstalacion('Restaurante')).toBeNull();
    expect(opcionTipoInstalacion(null)).toBeNull();
  });

  it('separa la fecha de emisión y rechaza las que no existen', () => {
    expect(partesDeFecha('10/12/2026')).toEqual({ dia: '10', mes: '12', anio: '2026' });
    expect(partesDeFecha('31/02/2026')).toBeNull();
    expect(partesDeFecha('2026-12-10')).toBeNull();
  });
});

describe('documentos de sustento', () => {
  it('marca solo la cotización cuando el expediente está vacío', () => {
    const marcados = marcasDeSustento({ fotos: 0, anexos: [] }).filter((d) => d.marcado);
    expect(marcados.map((d) => d.numero)).toEqual([2]);
  });

  it('marca la memoria fotográfica, el acta de entrega y «Otros» según lo adjunto', () => {
    const marcados = marcasDeSustento({ fotos: 3, anexos: ['ENTREGA_OPERATIVA', 'PSSR'] });
    expect(marcados.filter((d) => d.marcado).map((d) => d.numero)).toEqual([2, 5, 9, 16]);
  });

  it('REQ-149: cada tipo de anexo marca su casilla de la carátula', () => {
    const marcadas = (anexos: (typeof TIPOS_ANEXO)[number][]) =>
      marcasDeSustento({ fotos: 0, anexos })
        .filter((d) => d.marcado)
        .map((d) => d.numero);
    expect(marcadas(['INFORME_INSPECCION'])).toEqual([2, 3]);
    expect(marcadas(['CONSIDERACIONES_NORMATIVAS'])).toEqual([2, 4]);
    expect(marcadas(['HERMETICIDAD'])).toEqual([2, 11]);
    expect(marcadas(['SEGURIDAD'])).toEqual([2, 16]);
    // El sustento económico es parte de la cotización: no suma otra casilla.
    expect(marcadas(['SUSTENTO_ECONOMICO'])).toEqual([2]);
    expect(marcadas([...TIPOS_ANEXO])).toEqual([2, 3, 4, 9, 11, 16]);
  });

  it('respeta lo que el usuario marca o desmarca', () => {
    const marcas = marcasDeSustento({ fotos: 1, anexos: [] }, { '5': false, '13': true });
    expect(marcas.filter((d) => d.marcado).map((d) => d.numero)).toEqual([2, 13]);
    expect(marcas.find((d) => d.numero === 5)).toMatchObject({ automatico: true, marcado: false });
  });
});

describe('cotización', () => {
  it('agrupa las secciones de la valorización con el modelo del cliente', () => {
    expect(grupoCotizacion('SUMINISTRO')).toBe('MATERIALES');
    expect(grupoCotizacion('MANO_OBRA')).toBe('MANO_OBRA');
    expect(grupoCotizacion('FACILIDAD')).toBe('FACILIDADES');
    expect(grupoCotizacion('OTRO')).toBe('FACILIDADES');
    expect(grupoCotizacion('ACTIVIDAD_SECUNDARIA')).toBe('ACTIVIDADES');
    expect(grupoCotizacion('GRUA')).toBe('ACTIVIDADES');
  });
});

describe('accesorios del tanque', () => {
  it('descarta claves desconocidas y textos vacíos', () => {
    expect(
      normalizarAccesorios({
        LLENADO: { marca: ' MARCA-A ', codigo: '', otro: 'x' },
        INVENTADO: { marca: 'x' },
        SEGURIDAD: 'texto',
      }),
    ).toEqual({ LLENADO: { marca: 'MARCA-A' } });
    expect(normalizarAccesorios(null)).toEqual({});
  });

  it('mezcla dato por dato lo del tanque con lo corregido en el acta', () => {
    const delTanque = { LLENADO: { marca: 'MARCA-A', serie: '001' } };
    expect(accesoriosDelActa(delTanque, undefined)).toBe(delTanque);
    expect(
      accesoriosDelActa(delTanque, { LLENADO: { serie: '002' }, MEDIDOR: { marca: 'MARCA-B' } }),
    ).toEqual({ LLENADO: { marca: 'MARCA-A', serie: '002' }, MEDIDOR: { marca: 'MARCA-B' } });
  });
});

describe('fotos', () => {
  it('pone dos fotos por hoja y la descripción solo en la primera hoja del grupo', () => {
    const hojas = hojasDeFotos([
      { descripcion: 'Actividad 1', fotos: ['a', 'b', 'c'] },
      { descripcion: 'Sin fotos', fotos: [] },
      { descripcion: 'Actividad 2', fotos: ['d'] },
    ]);
    expect(hojas).toEqual([
      { descripcion: 'Actividad 1', fotos: ['a', 'b'] },
      { descripcion: null, fotos: ['c'] },
      { descripcion: 'Actividad 2', fotos: ['d'] },
    ]);
  });
});

describe('conclusiones', () => {
  it('arma apertura, una frase por actividad y cierre', () => {
    const propuesta = proponerConclusiones([
      { descripcion: 'TRASIEGO DE TANQUE A TANQUE', frase: 'Se realizó el trasiego de GLP' },
      { descripcion: 'BARRIDO DE NITROGENO', frase: null },
    ]);
    expect(propuesta).toEqual([
      { texto: CONCLUSION_APERTURA, pendiente: false },
      { texto: 'Se realizó el trasiego de GLP.', pendiente: false },
      { texto: 'Se realizó: barrido de nitrogeno.', pendiente: true },
      { texto: CONCLUSION_CIERRE, pendiente: false },
    ]);
  });

  it('no repite la misma frase', () => {
    const propuesta = proponerConclusiones([
      { descripcion: 'PARTIDA A', frase: 'Se cambió la válvula.' },
      { descripcion: 'PARTIDA B', frase: 'Se cambió la válvula.' },
    ]);
    expect(propuesta).toHaveLength(3);
  });
});

describe('rotación (REQ-149)', () => {
  const frase = 'Se efectuó el trasiego del tanque {retirado} al tanque {nuevo}.';

  it('pone la serie de cada tanque en la conclusión', () => {
    expect(conSeriesDeRotacion(frase, { RETIRADO: 'T-001', NUEVO: ' T-002 ' })).toBe(
      'Se efectuó el trasiego del tanque de serie T-001 al tanque de serie T-002.',
    );
  });

  it('sin la serie deja la frase legible', () => {
    expect(conSeriesDeRotacion(frase, { RETIRADO: 'T-001', NUEVO: '' })).toBe(
      'Se efectuó el trasiego del tanque de serie T-001 al tanque nuevo.',
    );
    expect(conSeriesDeRotacion('Sin comodines.', {})).toBe('Sin comodines.');
  });
});

describe('estado del expediente', () => {
  const antes = new Date('2026-12-01T10:00:00Z');
  const despues = new Date('2026-12-02T10:00:00Z');

  it('sigue el avance: sin empezar, en armado, generado y enviado', () => {
    expect(estadoExpediente({ existe: false })).toBe('SIN_EMPEZAR');
    expect(estadoExpediente({ existe: true, actualizadoEn: antes })).toBe('EN_ARMADO');
    expect(estadoExpediente({ existe: true, actualizadoEn: antes, ultimaVersionEn: despues })).toBe(
      'GENERADO',
    );
    expect(estadoExpediente({ existe: false, enviadoEn: despues })).toBe('ENVIADO');
  });

  it('vuelve a «en armado» si se cambia algo después de generar', () => {
    expect(estadoExpediente({ existe: true, actualizadoEn: despues, ultimaVersionEn: antes })).toBe(
      'EN_ARMADO',
    );
  });
});
