import { describe, expect, it } from 'vitest';
import {
  avanceALaFecha,
  avanceSemanal,
  causasDelMes,
  clasificarCumplimiento,
  conteoPorGrupo,
  corteDelMes,
  type CuadrillaDelDia,
  cuadrillasDelMes,
  curvaDelAnio,
  curvaDelMes,
  ejecutadoATiempo,
  enIndicadorCumplimiento,
  estadoDelMes,
  mesDeReprogramacion,
  nivelDePorcentaje,
  pendientesSinProgramar,
  porcentaje,
  programadoEnMes,
  resumirCumplimiento,
  semanaDelAnio,
  semanasDelMes,
  type ServicioCumplimiento,
  vencidoAlCorte,
} from './cumplimiento';

/** Servicio base: programado, sin culminar, fecha límite lejana. */
const servicio = (cambios: Partial<ServicioCumplimiento> = {}): ServicioCumplimiento => ({
  estado: 'PROGRAMADO',
  fechaLimite: '2026-12-31',
  fechaProgramada: '2026-12-10',
  culminadoEn: null,
  diasDelPlan: ['2026-12-10'],
  ...cambios,
});

/** Culminado el día indicado a las 10:00 de Lima (15:00 UTC). */
const culminado = (dia: string, cambios: Partial<ServicioCumplimiento> = {}) =>
  servicio({ estado: 'EJECUTADO', culminadoEn: `${dia}T15:00:00.000Z`, ...cambios });

const contexto = { mes: '2026-12', hoy: '2026-12-17' };

describe('indicadores de cumplimiento (REQ-066)', () => {
  it('arma las semanas del mes de lunes a domingo, recortadas al mes', () => {
    expect(semanasDelMes('2026-12')).toEqual([
      { numero: 49, desde: '2026-12-01', hasta: '2026-12-06' },
      { numero: 50, desde: '2026-12-07', hasta: '2026-12-13' },
      { numero: 51, desde: '2026-12-14', hasta: '2026-12-20' },
      { numero: 52, desde: '2026-12-21', hasta: '2026-12-27' },
      { numero: 53, desde: '2026-12-28', hasta: '2026-12-31' },
    ]);
    // Febrero de 2027 empieza en lunes y termina en domingo: cuatro semanas completas.
    expect(semanasDelMes('2027-02')).toHaveLength(4);
    expect(() => semanasDelMes('2026-13')).toThrow(RangeError);
  });

  it('el corte es hoy en el mes actual y el último día en uno pasado', () => {
    expect(corteDelMes('2026-12', '2026-12-17')).toBe('2026-12-17');
    expect(corteDelMes('2026-11', '2026-12-17')).toBe('2026-11-30');
    expect(corteDelMes('2027-01', '2026-12-17')).toBe('2026-12-17');
  });

  it('porcentaje con un decimal y sin base, null', () => {
    expect(porcentaje(2, 3)).toBe(66.7);
    expect(porcentaje(0, 4)).toBe(0);
    expect(porcentaje(0, 0)).toBeNull();
  });

  it('un servicio cuenta en el mes si tuvo algún día del plan en él (también reprogramado)', () => {
    // Dos días en diciembre y uno en enero: cuenta en ambos meses, con su primer día del mes.
    const largo = servicio({ diasDelPlan: ['2027-01-02', '2026-12-30', '2026-12-31'] });
    expect(programadoEnMes(largo, '2026-12')).toBe('2026-12-30');
    expect(programadoEnMes(largo, '2027-01')).toBe('2027-01-02');
    expect(programadoEnMes(largo, '2026-11')).toBeNull();
    // Sin días (datos anteriores a REQ-057): la fecha programada.
    expect(programadoEnMes(servicio({ diasDelPlan: null }), '2026-12')).toBe('2026-12-10');
    expect(programadoEnMes(servicio({ diasDelPlan: null, fechaProgramada: null }), '2026-12')).toBe(
      null,
    );
    // Los cancelados no cuentan.
    expect(programadoEnMes(servicio({ estado: 'CANCELADO' }), '2026-12')).toBeNull();
  });

  it('a tiempo si culminó hasta la fecha límite (sin fecha límite, a tiempo)', () => {
    expect(ejecutadoATiempo(culminado('2026-12-31'))).toBe(true);
    expect(ejecutadoATiempo(culminado('2027-01-01'))).toBe(false);
    expect(ejecutadoATiempo(culminado('2026-12-31', { fechaLimite: null }))).toBe(true);
    expect(ejecutadoATiempo(servicio())).toBeNull();
    // 31/12 a las 23:30 de Lima ya es 01/01 en UTC: se toma el día de Lima.
    expect(
      ejecutadoATiempo(servicio({ estado: 'EJECUTADO', culminadoEn: '2027-01-01T04:30:00Z' })),
    ).toBe(true);
  });

  it('vencido acumulado: hoy como la tarjeta del día; al cierre en un mes pasado', () => {
    const vencido = servicio({ fechaLimite: '2026-12-05' });
    expect(vencidoAlCorte(vencido, '2026-12-17', '2026-12-17')).toBe(true);
    // Vence hoy: todavía no está vencido.
    expect(
      vencidoAlCorte(servicio({ fechaLimite: '2026-12-17' }), '2026-12-17', '2026-12-17'),
    ).toBe(false);
    // Culminado (aunque tarde): hoy ya no cuenta.
    expect(
      vencidoAlCorte(
        culminado('2026-12-16', { fechaLimite: '2026-12-05' }),
        '2026-12-17',
        '2026-12-17',
      ),
    ).toBe(false);
    // Al cierre de noviembre: vencido el 20/11 y culminado el 03/12 → seguía vencido el 30/11.
    const tarde = culminado('2026-12-03', { fechaLimite: '2026-11-20' });
    expect(vencidoAlCorte(tarde, '2026-11-30', '2026-12-17')).toBe(true);
    // Culminado el 25/11: al cierre ya no.
    expect(
      vencidoAlCorte(
        culminado('2026-11-25', { fechaLimite: '2026-11-20' }),
        '2026-11-30',
        '2026-12-17',
      ),
    ).toBe(false);
    // Sin fecha límite o cancelado: nunca.
    expect(vencidoAlCorte(servicio({ fechaLimite: null }), '2026-12-17', '2026-12-17')).toBe(false);
    expect(
      vencidoAlCorte(
        servicio({ estado: 'CANCELADO', fechaLimite: '2026-12-01' }),
        '2026-12-17',
        '2026-12-17',
      ),
    ).toBe(false);
  });

  it('clasifica y resume el mes: programados = ejecutados + pendientes', () => {
    const servicios = [
      culminado('2026-12-03', { diasDelPlan: ['2026-12-02', '2026-12-03'] }), // a tiempo
      culminado('2026-12-15', { fechaLimite: '2026-12-12', diasDelPlan: ['2026-12-11'] }), // tarde
      // Programado en diciembre y reprogramado a enero: pendiente de diciembre.
      servicio({ estado: 'REPROGRAMADO', diasDelPlan: ['2026-12-08', '2027-01-05'] }),
      // Programado en noviembre y culminado en diciembre: no es de diciembre.
      culminado('2026-12-01', { diasDelPlan: ['2026-11-30'] }),
      // Vencido sin programar.
      servicio({
        estado: 'PENDIENTE',
        fechaLimite: '2026-12-01',
        diasDelPlan: [],
        fechaProgramada: null,
      }),
      servicio({ estado: 'CANCELADO', diasDelPlan: ['2026-12-09'] }),
    ];
    const reprogramaciones = [
      {
        fecha: '2026-12-07T20:00:00Z',
        fechaMovida: '2026-12-08',
        motivo: { id: 1, nombre: 'Clima' },
      },
      // Registrada en diciembre pero movió un día de noviembre: es de noviembre.
      {
        fecha: '2026-12-01T15:00:00Z',
        fechaMovida: '2026-11-30',
        motivo: { id: 2, nombre: 'Cliente' },
      },
      // Sin fecha movida: el día en que se registró (Lima).
      { fecha: '2026-12-01T03:00:00Z', fechaMovida: null, motivo: null },
    ];
    expect(resumirCumplimiento(servicios, reprogramaciones, contexto)).toEqual({
      programados: 3,
      ejecutados: 2,
      cumplimiento: 66.7,
      aTiempo: 1,
      porcentajeATiempo: 50,
      pendientes: 1,
      reprogramaciones: 1,
      vencidos: 1,
    });
    expect(mesDeReprogramacion(reprogramaciones[2]!)).toBe('2026-11');

    const tercero = clasificarCumplimiento(servicios[2]!, contexto);
    expect(tercero).toEqual({
      programado: '2026-12-08',
      ejecutado: null,
      aTiempo: null,
      pendiente: true,
      vencido: false,
      delMes: true,
      sinProgramar: false,
    });
    expect(enIndicadorCumplimiento('PENDIENTES', tercero, true)).toBe(true);
    expect(enIndicadorCumplimiento('EJECUTADOS', tercero, true)).toBe(false);
    expect(enIndicadorCumplimiento('REPROGRAMADOS', tercero, true)).toBe(true);
    expect(enIndicadorCumplimiento('PROGRAMADOS', tercero, false)).toBe(true);
    expect(enIndicadorCumplimiento('VENCIDOS', tercero, false)).toBe(false);

    // Sin programados ni ejecutados los porcentajes quedan vacíos.
    expect(resumirCumplimiento([], [], contexto)).toMatchObject({
      cumplimiento: null,
      porcentajeATiempo: null,
    });
  });

  it('curva S del mes (REQ-088): acumulado por día, sin ejecutado en los días que no llegan', () => {
    const servicios = [
      culminado('2026-12-03', { diasDelPlan: ['2026-12-02'] }),
      culminado('2026-12-16', { diasDelPlan: ['2026-12-09', '2026-12-16'] }),
      servicio({ diasDelPlan: ['2026-12-22'] }),
      servicio({ estado: 'CANCELADO', diasDelPlan: ['2026-12-05'] }),
    ];
    const curva = curvaDelMes(servicios, contexto);
    expect(curva).toHaveLength(31);
    const punto = (dia: string) => curva.find((p) => p.periodo === dia);
    expect(punto('2026-12-01')).toEqual({
      periodo: '2026-12-01',
      programadoAcumulado: 0,
      ejecutadoAcumulado: 0,
    });
    expect(punto('2026-12-03')).toMatchObject({ programadoAcumulado: 1, ejecutadoAcumulado: 1 });
    expect(punto('2026-12-09')).toMatchObject({ programadoAcumulado: 2, ejecutadoAcumulado: 1 });
    // Hoy (17) todavía cuenta; desde mañana no hay ejecutado.
    expect(punto('2026-12-17')).toMatchObject({ programadoAcumulado: 2, ejecutadoAcumulado: 2 });
    expect(punto('2026-12-18')).toMatchObject({ programadoAcumulado: 2, ejecutadoAcumulado: null });
    // Cierra en los totales del mes.
    expect(punto('2026-12-31')).toMatchObject({ programadoAcumulado: 3, ejecutadoAcumulado: null });
    expect(resumirCumplimiento(servicios, [], contexto).programados).toBe(3);
  });

  it('curva S del año (REQ-088): suma los meses de enero a diciembre', () => {
    const servicios = [
      culminado('2026-10-20', { diasDelPlan: ['2026-10-19'] }),
      // Días en noviembre y diciembre: cuenta en los dos meses; se ejecutó en diciembre.
      culminado('2026-12-02', { diasDelPlan: ['2026-11-30', '2026-12-01'] }),
      servicio({ diasDelPlan: ['2026-12-22'] }),
    ];
    const curva = curvaDelAnio(servicios, contexto);
    expect(curva.map((p) => p.periodo)).toEqual(
      Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`),
    );
    expect(curva.map((p) => p.programadoAcumulado)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 4]);
    expect(curva.map((p) => p.ejecutadoAcumulado)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2]);
    // En un año que aún no llega a diciembre, los meses futuros no tienen ejecutado.
    const anterior = curvaDelAnio(servicios, { mes: '2026-12', hoy: '2026-10-25' });
    expect(anterior.map((p) => p.ejecutadoAcumulado).slice(9)).toEqual([1, null, null]);
    expect(() => curvaDelAnio([], { mes: '2026-13', hoy: '2026-12-17' })).toThrow(RangeError);
  });

  it('avance semanal (REQ-109): lo programado en cada semana y cuánto se ejecutó', () => {
    const servicios = [
      culminado('2026-12-03', { diasDelPlan: ['2026-12-02'] }),
      // Se programó en la S50 y se culminó en la S51: cuenta en la semana en que se programó.
      culminado('2026-12-16', { diasDelPlan: ['2026-12-09', '2026-12-16'] }),
      servicio({ diasDelPlan: ['2026-12-10'] }),
      servicio({ diasDelPlan: ['2026-12-22'] }),
      servicio({ estado: 'CANCELADO', diasDelPlan: ['2026-12-22'] }),
    ];
    const semanas = avanceSemanal(servicios, contexto);
    expect(semanas[1]).toEqual({
      numero: 50,
      desde: '2026-12-07',
      hasta: '2026-12-13',
      programados: 2,
      ejecutados: 1,
      cumplimiento: 50,
    });
    expect(semanas.map((s) => [s.numero, s.programados, s.ejecutados, s.cumplimiento])).toEqual([
      [49, 1, 1, 100],
      [50, 2, 1, 50],
      [51, 0, 0, null],
      [52, 1, 0, 0],
      [53, 0, 0, null],
    ]);
  });

  it('número de semana del año, también en el cambio de año', () => {
    expect(semanaDelAnio('2026-01-01')).toBe(1);
    expect(semanaDelAnio('2026-11-02')).toBe(45);
    expect(semanaDelAnio('2027-01-03')).toBe(53);
    expect(semanaDelAnio('2027-01-04')).toBe(1);
  });

  it('conteo por grupo (REQ-109): cada servicio cuenta una vez en cada uno de sus grupos', () => {
    const servicios = [
      { ...culminado('2026-12-03', { diasDelPlan: ['2026-12-02'] }), grupos: ['a', 'b', 'a'] },
      { ...servicio(), grupos: ['a'] },
      { ...servicio({ diasDelPlan: ['2026-11-10'] }), grupos: ['a'] },
      { ...servicio({ estado: 'CANCELADO' }), grupos: ['c'] },
    ];
    expect([...conteoPorGrupo(servicios, contexto, (s) => s.grupos)]).toEqual([
      ['a', { programados: 2, ejecutados: 1 }],
      ['b', { programados: 1, ejecutados: 1 }],
    ]);
  });

  it('estado del mes (REQ-109): con los cancelados y los culminados en otro mes aparte', () => {
    const estado = (s: ServicioCumplimiento) => estadoDelMes(s, contexto);
    expect(estado(culminado('2026-12-03'))).toBe('EJECUTADO');
    expect(estado(culminado('2027-01-04'))).toBe('EJECUTADO_OTRO_MES');
    expect(estado(servicio({ estado: 'OBSERVADO' }))).toBe('OBSERVADO');
    expect(estado(servicio({ estado: 'CANCELADO' }))).toBe('CANCELADO');
    expect(estado(servicio({ diasDelPlan: ['2026-11-10'] }))).toBeNull();
    const cancelado = clasificarCumplimiento(servicio({ estado: 'CANCELADO' }), contexto);
    expect(cancelado).toMatchObject({ programado: null, delMes: true });
    expect(enIndicadorCumplimiento('DEL_MES', cancelado, false)).toBe(true);
    expect(enIndicadorCumplimiento('PROGRAMADOS', cancelado, false)).toBe(false);
  });

  it('pendientes sin programar (REQ-109): de cualquier mes, con los vencidos a hoy', () => {
    const pendiente = (fechaLimite: string | null) =>
      servicio({ estado: 'PENDIENTE', fechaProgramada: null, diasDelPlan: null, fechaLimite });
    const servicios = [
      pendiente('2026-04-30'),
      pendiente('2026-12-17'), // vence hoy: todavía no está vencido
      pendiente(null),
      servicio({ fechaLimite: '2026-04-30' }),
      servicio({ estado: 'PENDIENTE' }), // con fecha: no está sin programar
    ];
    expect(pendientesSinProgramar(servicios, contexto.hoy)).toEqual({ total: 3, vencidos: 1 });
    const c = clasificarCumplimiento(servicios[0]!, contexto);
    expect(c).toMatchObject({ programado: null, delMes: false, sinProgramar: true });
    expect(enIndicadorCumplimiento('SIN_PROGRAMAR', c, false)).toBe(true);
    expect(enIndicadorCumplimiento('DEL_MES', c, false)).toBe(false);
  });

  it('cuadrillas del mes (REQ-109)', () => {
    const d = (fecha: string, cuadrilla: CuadrillaDelDia, reprogramado = false) => ({
      fecha,
      cuadrilla,
      reprogramado,
    });
    const mes = '2026-12';
    // Dos cuadrillas en el mes: las dos. Las de otro mes no cuentan.
    expect(
      cuadrillasDelMes([d('2026-12-01', 1), d('2026-12-02', 2), d('2026-11-30', 3)], mes),
    ).toEqual([1, 2]);
    // El día que se movió dentro del mes deja la cuadrilla nueva; si salió del mes, queda la suya.
    expect(cuadrillasDelMes([d('2026-12-01', 1, true), d('2026-12-05', 2)], mes)).toEqual([2]);
    expect(cuadrillasDelMes([d('2026-12-01', 1, true), d('2027-01-05', 2)], mes)).toEqual([1]);
    expect(
      cuadrillasDelMes([d('2026-12-01', 'SIN_ASIGNAR'), d('2026-12-02', 'ARMADA')], mes),
    ).toEqual(['ARMADA']);
    expect(cuadrillasDelMes([d('2026-12-01', 'SIN_ASIGNAR')], mes)).toEqual(['SIN_ASIGNAR']);
  });

  it('reprogramaciones del mes por causa, de mayor a menor', () => {
    const clima = { id: 1, nombre: 'Clima', categoria: 'EXTERNO' as const };
    const cliente = { id: 2, nombre: 'Cliente no disponible', categoria: 'CLIENTE_FINAL' as const };
    expect(
      causasDelMes(
        [
          { fecha: '2026-12-02T15:00:00Z', fechaMovida: '2026-12-02', motivo: cliente },
          { fecha: '2026-12-03T15:00:00Z', fechaMovida: '2026-12-04', motivo: clima },
          { fecha: '2026-12-05T15:00:00Z', fechaMovida: '2026-12-05', motivo: clima },
          { fecha: '2026-12-06T15:00:00Z', fechaMovida: '2026-11-30', motivo: cliente },
          { fecha: '2026-12-07T15:00:00Z', fechaMovida: '2026-12-07', motivo: null },
        ],
        '2026-12',
      ),
    ).toEqual([
      { motivoId: 1, nombre: 'Clima', categoria: 'EXTERNO', cantidad: 2 },
      { motivoId: 2, nombre: 'Cliente no disponible', categoria: 'CLIENTE_FINAL', cantidad: 1 },
      { motivoId: null, nombre: 'Sin motivo', categoria: null, cantidad: 1 },
    ]);
  });
});

describe('semáforo de los porcentajes (REQ-162)', () => {
  it.each([
    [100, 'BUENO'],
    [90, 'BUENO'],
    [89.9, 'REGULAR'],
    [70, 'REGULAR'],
    [69.9, 'BAJO'],
    [0, 'BAJO'],
    [null, null],
  ])('%s %% es %s', (valor, nivel) => {
    expect(nivelDePorcentaje(valor)).toBe(nivel);
  });

  const punto = (programadoAcumulado: number, ejecutadoAcumulado: number | null) => ({
    programadoAcumulado,
    ejecutadoAcumulado,
  });

  it('a mitad de mes compara con lo que ya debía estar ejecutado, no con todo el mes', () => {
    // De 20 programados en el mes, 10 ya tocaban y los 10 están hechos: 50 % del mes, 100 % al día.
    expect(avanceALaFecha([punto(5, 4), punto(10, 10), punto(20, null)])).toBe(100);
    expect(avanceALaFecha([punto(5, 4), punto(10, 7), punto(20, null)])).toBe(70);
  });

  it('en un mes cerrado es el mismo % de cumplimiento', () => {
    expect(avanceALaFecha([punto(5, 2), punto(8, 6)])).toBe(75);
  });

  it('sin nada que ejecutar todavía no hay avance que medir', () => {
    expect(avanceALaFecha([punto(0, 0), punto(4, null)])).toBeNull();
    expect(avanceALaFecha([punto(4, null)])).toBeNull();
    expect(avanceALaFecha([])).toBeNull();
  });
});
