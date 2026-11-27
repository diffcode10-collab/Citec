import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const BASES = [{ id: 1, codigo: 'CTL', nombre: 'Base Central' }];

const ACTIVIDADES = [
  {
    id: 7,
    codigo: 'MANT',
    nombre: 'Mantenimiento',
    usaSerieTanque: false,
    codigoServicioId: null,
    activoActaId: null,
  },
];

const BOLSA = {
  total: 1,
  pagina: 1,
  porPagina: 25,
  datos: [
    {
      id: 10,
      ot: '12345678',
      baseId: 1,
      codigoActa: 'ACTA-CTL-12345678',
      estado: 'PENDIENTE',
      fechaAsignacion: '2026-03-01T00:00:00.000Z',
      fechaLimite: '2026-12-31T00:00:00.000Z',
      requiereHomologacion: true,
      estadoHomologacion: 'EN_TRAMITE',
      reprogramaciones: 0,
      cuadrillaId: null,
      fechaProgramada: null,
      anuladoEn: null,
      instalacion: { id: 3, numero: '000777', razonSocial: 'Cliente Ficticio S.A.' },
      base: { id: 1, codigo: 'CTL', nombre: 'Base Central' },
      actividad: { id: 7, codigo: 'MANT', nombre: 'Mantenimiento' },
    },
  ],
};

function abrir(usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown>) {
  simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /servicios': { status: 200, cuerpo: BOLSA },
    'GET /bases': { status: 200, cuerpo: BASES },
    'GET /actividades': { status: 200, cuerpo: ACTIVIDADES },
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/servicios'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
}

describe('Bolsa de servicios', () => {
  it('lista los servicios de la bolsa', async () => {
    abrir(USUARIO_DE_PRUEBA);

    expect(await screen.findByRole('heading', { name: 'Servicios' })).toBeInTheDocument();
    expect(await screen.findByText('12345678')).toBeInTheDocument();
    expect(screen.getByText('Cliente Ficticio S.A.')).toBeInTheDocument();
    expect(screen.getByText('Pendiente', { selector: 'span[data-estado]' })).toBeInTheDocument();
    expect(screen.getByText('En trámite')).toBeInTheDocument();
  });

  it('muestra «Registrar servicio» a un rol de operación', async () => {
    abrir(USUARIO_DE_PRUEBA);

    expect(
      await screen.findByRole('button', { name: /Registrar servicio/ }),
    ).toBeInTheDocument();
  });

  it('oculta «Registrar servicio» a un rol sin permiso de operación', async () => {
    abrir({ ...USUARIO_DE_PRUEBA, rol: 'ALMACEN' });

    await screen.findByText('12345678');
    expect(screen.queryByRole('button', { name: /Registrar servicio/ })).not.toBeInTheDocument();
  });
});
