import { describe, expect, it } from 'vitest';
import {
  clasificarFila,
  codigoCatalogo,
  codigoLote,
  coincideEncabezado,
  diferenciasServicio,
  leerEstadoSolgas,
  leerFechaArchivo,
  leerFilaAsignado,
  limpiarTexto,
  normalizarNombre,
  type DatosSolgasServicio,
  type FilaAsignado,
  type ValoresFila,
} from './importacion-asignados';

// Datos ficticios: no corresponden a instalaciones ni clientes reales.
const valores: ValoresFila = {
  instalacion: '60000001',
  razonSocial: 'Restaurante de Prueba S.A.C.',
  servicio: 'Mantenimiento Preventivo',
  clasificacion: 'AFI',
  activo: 'INSTALACION',
  alcance: 'Alcance de ejemplo',
  codigoActa: ' 60000001mpvintctl50000001 ',
  contacto: 'Contacto Ficticio',
  direccion: 'Av. Ejemplo 123',
  departamento: 'LIMA',
  provincia: 'LIMA',
  rubro: 'DC - RESTAURANTES',
  ingeniero: 'Ingeniero  Ficticio',
  estado: 'PENDIENTE',
  fechaLimite: '—',
  fechaAsignacion: '05/11/2026',
};

describe('coincideEncabezado', () => {
  it('ignora mayúsculas, tildes y espacios', () => {
    expect(coincideEncabezado('Instalación', '  INSTALACION ')).toBe(true);
    expect(coincideEncabezado('Fecha de asignación', 'Fecha de Asignación')).toBe(true);
    expect(coincideEncabezado('Cod. Acta', 'cod. acta')).toBe(true);
  });

  it('tolera la codificación rota', () => {
    expect(coincideEncabezado('Instalación', 'InstalaciÃ³n')).toBe(true);
    expect(coincideEncabezado('Instalación', 'Instalaci�n')).toBe(true);
    expect(coincideEncabezado('Fecha Límite', 'Fecha LÃ­mite')).toBe(true);
    expect(coincideEncabezado('Clasificación', 'ClasificaciÃ³n')).toBe(true);
  });

  it('no confunde columnas distintas', () => {
    expect(coincideEncabezado('Instalación', 'Instalaciones')).toBe(false);
    expect(coincideEncabezado('Cod. Acta', 'Cod Acta')).toBe(false);
    expect(coincideEncabezado('Estado', 'Estado de la OT')).toBe(false);
  });
});

describe('valores', () => {
  it('limpiarTexto convierte guiones y vacíos en null', () => {
    expect(limpiarTexto('—')).toBeNull();
    expect(limpiarTexto(' - ')).toBeNull();
    expect(limpiarTexto('   ')).toBeNull();
    expect(limpiarTexto(undefined)).toBeNull();
    expect(limpiarTexto('  a   b ')).toBe('a b');
  });

  it('leerFechaArchivo admite dd/mm/aaaa y aaaa-mm-dd', () => {
    expect(leerFechaArchivo('5/1/2026')).toBe('2026-01-05');
    expect(leerFechaArchivo('2026-11-30')).toBe('2026-11-30');
    expect(leerFechaArchivo('2026-11-30 10:20:00')).toBe('2026-11-30');
    expect(leerFechaArchivo('—')).toBeNull();
    expect(leerFechaArchivo('31/02/2026')).toBeUndefined();
    expect(leerFechaArchivo('mañana')).toBeUndefined();
  });

  it('leerEstadoSolgas reconoce PENDIENTE y STAND_BY', () => {
    expect(leerEstadoSolgas('pendiente')).toBe('PENDIENTE');
    expect(leerEstadoSolgas('STAND_BY')).toBe('STAND_BY');
    expect(leerEstadoSolgas('Stand by')).toBe('STAND_BY');
    expect(leerEstadoSolgas('CERRADO')).toBeNull();
  });

  it('normalizarNombre compara sin tildes ni mayúsculas', () => {
    expect(normalizarNombre('  Inspección  Técnica ')).toBe('inspeccion tecnica');
  });
});

describe('codigoCatalogo', () => {
  it('genera el código desde el nombre, hasta 30 caracteres', () => {
    expect(codigoCatalogo('Cambio de Válvulas')).toBe('CAMBIO_DE_VALVULAS');
    expect(codigoCatalogo('DC - RESTAURANTES')).toBe('DC_RESTAURANTES');
    expect(codigoCatalogo('Mantenimiento Correctivo Programado')).toBe(
      'MANTENIMIENTO_CORRECTIVO_PROGR',
    );
    expect(codigoCatalogo('¡¡!!')).toBe('VALOR');
  });

  it('agrega un sufijo si el código ya está ocupado', () => {
    expect(codigoCatalogo('AFI', new Set(['AFI']))).toBe('AFI_2');
    expect(codigoCatalogo('AFI', new Set(['AFI', 'AFI_2']))).toBe('AFI_3');
    const largo = codigoCatalogo(
      'Mantenimiento Correctivo Programado',
      new Set(['MANTENIMIENTO_CORRECTIVO_PROGR']),
    );
    expect(largo).toBe('MANTENIMIENTO_CORRECTIVO_PRO_2');
    expect(largo.length).toBeLessThanOrEqual(30);
  });
});

describe('codigoLote', () => {
  it('arma L-AAAAMMDD-NN', () => {
    expect(codigoLote('2026-12-01', 1)).toBe('L-20261201-01');
    expect(codigoLote('2026-12-01', 12)).toBe('L-20261201-12');
    expect(codigoLote('2026-12-01', 123)).toBe('L-20261201-123');
    expect(() => codigoLote('01/12/2026', 1)).toThrow();
  });
});

describe('leerFilaAsignado', () => {
  it('normaliza la fila', () => {
    const { fila, errores } = leerFilaAsignado(valores);
    expect(errores).toEqual([]);
    expect(fila).toMatchObject({
      numeroInstalacion: '60000001',
      codigoActa: '60000001MPVINTCTL50000001',
      ingeniero: 'Ingeniero Ficticio',
      estado: 'PENDIENTE',
      fechaLimite: null,
      fechaAsignacion: '2026-11-05',
    });
  });

  it('reporta cada problema de la fila', () => {
    const { fila, errores } = leerFilaAsignado({
      ...valores,
      codigoActa: 'CON ESPACIO',
      estado: 'CERRADO',
      fechaAsignacion: '',
      fechaLimite: '40/40/2026',
      servicio: '—',
    });
    expect(fila).toBeNull();
    expect(errores).toEqual([
      'Servicio: dato obligatorio',
      'Cod. Acta: El código de acta no lleva espacios',
      'Estado: «CERRADO» no se reconoce (se espera PENDIENTE o STAND_BY)',
      'Fecha de asignación: dato obligatorio',
      'Fecha límite: no es una fecha válida (dd/mm/aaaa)',
    ]);
  });
});

const actual: DatosSolgasServicio = {
  servicioSolgas: 'Mantenimiento Preventivo',
  clasificacion: 'AFI',
  alcance: 'Alcance de ejemplo',
  ingenieroSolgas: 'Ingeniero Ficticio',
  fechaAsignacion: '2026-11-05',
  fechaLimite: '2026-12-20',
};

describe('diferenciasServicio', () => {
  it('sin cambios si los datos coinciden (catálogos sin distinguir tildes)', () => {
    expect(
      diferenciasServicio(actual, { ...actual, servicioSolgas: 'MANTENIMIENTO PREVENTIVO' }),
    ).toEqual([]);
  });

  it('un vacío en el archivo no borra el dato existente', () => {
    expect(diferenciasServicio(actual, { ...actual, fechaLimite: null, alcance: '—' })).toEqual([]);
  });

  it('detalla cada campo que cambia', () => {
    expect(
      diferenciasServicio(
        { ...actual, alcance: null },
        { ...actual, clasificacion: 'GASTO', alcance: 'Nuevo alcance', fechaLimite: '2026-12-31' },
      ),
    ).toEqual([
      { campo: 'clasificacion', antes: 'AFI', despues: 'GASTO' },
      { campo: 'alcance', antes: null, despues: 'Nuevo alcance' },
      { campo: 'fechaLimite', antes: '2026-12-20', despues: '2026-12-31' },
    ]);
  });
});

describe('clasificarFila', () => {
  const fila = leerFilaAsignado(valores).fila as FilaAsignado;

  it('STAND_BY se omite aunque el servicio no exista', () => {
    expect(
      clasificarFila({ fila: { ...fila, estado: 'STAND_BY' }, existente: null, erroresNuevo: [] }),
    ).toEqual({ tipo: 'OMITIDO', motivo: 'STAND_BY' });
  });

  it('nuevo, o con error si no se puede crear', () => {
    expect(clasificarFila({ fila, existente: null, erroresNuevo: [] })).toEqual({ tipo: 'NUEVO' });
    expect(clasificarFila({ fila, existente: null, erroresNuevo: ['Sin base'] })).toEqual({
      tipo: 'ERROR',
      motivos: ['Sin base'],
    });
  });

  it('existente: anulado, sin cambios o actualizado', () => {
    const datos = { ...actual, fechaLimite: null };
    expect(clasificarFila({ fila, existente: { anulado: true, datos }, erroresNuevo: [] })).toEqual(
      { tipo: 'OMITIDO', motivo: 'ANULADO' },
    );
    expect(
      clasificarFila({ fila, existente: { anulado: false, datos }, erroresNuevo: ['ignorado'] }),
    ).toEqual({ tipo: 'OMITIDO', motivo: 'SIN_CAMBIOS' });
    expect(
      clasificarFila({
        fila: { ...fila, ingeniero: 'Otro Ingeniero' },
        existente: { anulado: false, datos },
        erroresNuevo: [],
      }),
    ).toEqual({
      tipo: 'ACTUALIZADO',
      cambios: [
        { campo: 'ingenieroSolgas', antes: 'Ingeniero Ficticio', despues: 'Otro Ingeniero' },
      ],
    });
  });
});
