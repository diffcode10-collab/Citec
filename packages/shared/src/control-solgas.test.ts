import { describe, expect, it } from 'vitest';
import {
  CAMPOS_CONTROL_SOLGAS,
  entraEnActa,
  esEstadoLiquidacion,
  ESTADOS_LIQUIDACION,
  estadoLiquidacion,
  ETIQUETAS_CONTROL_SOLGAS,
  ETIQUETAS_LIQUIDACION,
  grupoActa,
  GRUPOS_ACTA,
  TITULOS_GRUPO_ACTA,
} from './control-solgas';

describe('estado de liquidación con Solgas (REQ-068)', () => {
  it('sin valorización FINAL ni datos de Solgas no tiene estado', () => {
    expect(estadoLiquidacion({ valorizado: false })).toBeNull();
    expect(estadoLiquidacion({ valorizado: false, fechaEnvio: null, hes: '  ' })).toBeNull();
  });

  it('con valorización FINAL y sin envío está por enviar, salvo que esté cancelado', () => {
    expect(estadoLiquidacion({ valorizado: true })).toBe('POR_ENVIAR');
    expect(estadoLiquidacion({ valorizado: true, cancelado: true })).toBeNull();
    expect(estadoLiquidacion({ valorizado: true, cancelado: true, fechaEnvio: '2026-12-01' })).toBe(
      'ENVIADO',
    );
    expect(
      estadoLiquidacion({ valorizado: true, fechaEnvio: null, ordenCompra: '', hes: null }),
    ).toBe('POR_ENVIAR');
  });

  it('avanza por etapas: enviado, con orden de compra y con HES', () => {
    const enviado = { valorizado: true, fechaEnvio: '2026-12-10' };
    expect(estadoLiquidacion(enviado)).toBe('ENVIADO');
    expect(estadoLiquidacion({ ...enviado, ordenCompra: 'OC-0001' })).toBe('CON_ORDEN_COMPRA');
    expect(estadoLiquidacion({ ...enviado, ordenCompra: 'OC-0001', hes: 'HES-0001' })).toBe(
      'CON_HES',
    );
  });

  it('cuenta la etapa más avanzada aunque falte una anterior', () => {
    expect(estadoLiquidacion({ valorizado: true, hes: 'HES-0001' })).toBe('CON_HES');
    expect(estadoLiquidacion({ valorizado: true, ordenCompra: 'OC-1' })).toBe('CON_ORDEN_COMPRA');
    expect(estadoLiquidacion({ valorizado: true, fechaEnvio: new Date() })).toBe('ENVIADO');
  });

  it('tiene etiquetas en español para cada estado y campo', () => {
    expect(ESTADOS_LIQUIDACION).toEqual(['POR_ENVIAR', 'ENVIADO', 'CON_ORDEN_COMPRA', 'CON_HES']);
    expect(ETIQUETAS_LIQUIDACION.CON_HES).toBe('Con HES');
    expect(esEstadoLiquidacion('ENVIADO')).toBe(true);
    expect(esEstadoLiquidacion('enviado')).toBe(false);
    for (const campo of CAMPOS_CONTROL_SOLGAS) expect(ETIQUETAS_CONTROL_SOLGAS[campo]).toBeTruthy();
  });
});

describe('bloques del acta de liquidación (REQ-068)', () => {
  it('las partidas del contrato van a servicios, salvo los adicionales autorizados', () => {
    expect(grupoActa('ACTIVIDAD_SECUNDARIA', 'PREVALORIZADA')).toBe('SERVICIOS');
    expect(grupoActa('ACTIVIDAD_SECUNDARIA', 'SUGERIDA')).toBe('SERVICIOS');
    expect(grupoActa('ACTIVIDAD_SECUNDARIA', 'AJUSTE')).toBe('SERVICIOS');
    expect(grupoActa('ACTIVIDAD_SECUNDARIA', 'ADICIONAL')).toBe('ADICIONALES');
  });

  it('separa los materiales prevalorizados de los que se agregaron después', () => {
    expect(grupoActa('SUMINISTRO', 'PREVALORIZADA')).toBe('MATERIALES');
    expect(grupoActa('SUMINISTRO', 'AJUSTE')).toBe('MATERIALES_ADICIONALES');
    expect(grupoActa('SUMINISTRO', 'REGISTRO_DIARIO')).toBe('MATERIALES_ADICIONALES');
  });

  it('las facilidades son movilización; mano de obra, grúa y otros, adicionales', () => {
    expect(grupoActa('FACILIDAD', 'PREVALORIZADA')).toBe('MOVILIZACION');
    expect(grupoActa('FACILIDAD', 'REGISTRO_DIARIO')).toBe('MOVILIZACION');
    expect(grupoActa('MANO_OBRA', 'PREVALORIZADA')).toBe('ADICIONALES');
    expect(grupoActa('GRUA', 'AJUSTE')).toBe('ADICIONALES');
    expect(grupoActa('OTRO', 'ADICIONAL')).toBe('ADICIONALES');
    for (const grupo of GRUPOS_ACTA) expect(TITULOS_GRUPO_ACTA[grupo]).toBeTruthy();
  });

  it('solo entran las líneas que se cobran', () => {
    expect(entraEnActa({ cobrable: true })).toBe(true);
    expect(entraEnActa({ cobrable: true, realizada: null })).toBe(true);
    expect(entraEnActa({ cobrable: true, realizada: true })).toBe(true);
    expect(entraEnActa({ cobrable: true, realizada: false })).toBe(false);
    expect(entraEnActa({ cobrable: false })).toBe(false);
  });
});
