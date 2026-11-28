import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const SERVICIO = {
  id: 10,
  ot: '12345678',
  baseId: 1,
  codigoActa: 'ACTA-CTL-12345678',
  estado: 'PENDIENTE',
  fechaLimite: '2026-12-31T00:00:00.000Z',
  anuladoEn: null,
  instalacion: { id: 3, numero: '000777', razonSocial: 'Cliente Ficticio S.A.' },
  base: { id: 1, codigo: 'CTL', nombre: 'Base Central' },
  actividad: { id: 7, codigo: 'MANT', nombre: 'Mantenimiento' },
  tanque: null,
};

function versionBase(estado: string, numeroCotizacion: string | null) {
  return {
    id: 50,
    servicioId: 10,
    numero: 1,
    estado,
    numeroCotizacion,
    tipoCambio: '3.7500',
    fechaTipoCambio: '2026-03-01T00:00:00.000Z',
    factorRentabilidad: '1.3000',
    recargoPorcentaje: '0',
    igvPorcentaje: '18',
    ingresoUsd: '130.00',
    costoUsd: '100.00',
    margenUsd: '30.00',
    igvUsd: '23.40',
    totalUsd: '153.40',
    creadoEn: '2026-03-01T12:00:00.000Z',
    cerradoEn: estado === 'BORRADOR' ? null : '2026-03-02T12:00:00.000Z',
    lineas: [
      {
        id: 1,
        seccion: 'SUMINISTRO',
        origen: 'MANUAL',
        orden: 0,
        partidaId: null,
        materialId: null,
        perfilId: null,
        tipoOtroId: null,
        descripcion: 'Válvula de prueba',
        unidad: 'UND',
        cantidad: '2',
        moneda: 'USD',
        costoUnitario: '50',
        precioUnitario: '65',
        montoPropuesto: null,
        cobrable: true,
        aplicaRecargo: false,
        costoUsd: '100.00',
        ingresoUsd: '130.00',
      },
    ],
  };
}

function abrir(rutas: Record<string, unknown>, usuario: unknown = USUARIO_DE_PRUEBA) {
  simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /servicios/10': { status: 200, cuerpo: SERVICIO },
    'GET /partidas': { status: 200, cuerpo: [] },
    'GET /materiales': { status: 200, cuerpo: [] },
    'GET /actividades/7/sugerencias': { status: 200, cuerpo: [] },
    ...rutas,
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/servicios/10/prevalorizacion'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
}

describe('Ficha de prevalorización', () => {
  it('muestra el encabezado del servicio y la versión preliminar en solo lectura', async () => {
    abrir({
      'GET /servicios/10/valorizacion': {
        status: 200,
        cuerpo: versionBase('PRELIMINAR', 'COT-CTL-2026-001'),
      },
    });

    expect(
      await screen.findByRole('heading', { name: 'Prevalorización · OT 12345678' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Válvula de prueba')).toBeInTheDocument();
    expect(screen.getAllByText(/COT-CTL-2026-001/).length).toBeGreaterThan(0);
    // En solo lectura no se puede agregar ni cerrar.
    expect(screen.queryByRole('button', { name: /Agregar línea/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Cerrar como preliminar/ }),
    ).not.toBeInTheDocument();
  });

  it('ofrece iniciar la prevalorización cuando no hay versión', async () => {
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: null },
    });

    expect(
      await screen.findByRole('button', { name: /Iniciar prevalorización/ }),
    ).toBeInTheDocument();
  });

  it('permite agregar líneas y cerrar cuando la versión es borrador', async () => {
    abrir({
      'GET /servicios/10/valorizacion': { status: 200, cuerpo: versionBase('BORRADOR', null) },
    });

    expect(await screen.findByText('Válvula de prueba')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Agregar línea/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Cerrar como preliminar/ })).toBeInTheDocument();
    // Totales que llegan del servidor.
    expect(screen.getByText('USD 153.40')).toBeInTheDocument();
  });
});
