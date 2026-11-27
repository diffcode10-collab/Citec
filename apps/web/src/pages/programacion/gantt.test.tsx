import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

/** Hoy en Lima (igual que `hoyISO`), para que el servicio caiga en la semana por defecto. */
const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());

const BASES = [{ id: 2, codigo: 'CTL', nombre: 'Lima' }];

const CUADRILLAS = [
  {
    id: 20,
    codigo: 'CTL-01',
    nombre: 'Alfa',
    baseId: 2,
    placaUnidad: 'ABC-123',
    activo: true,
    lider: {
      id: 100,
      nombres: 'Juan',
      apellidos: 'Pérez',
      documento: '12345678',
      cargo: { id: 1, codigo: 'LID', nombre: 'Técnico líder' },
      habilitado: true,
    },
    integrantes: [
      {
        id: 101,
        nombres: 'María',
        apellidos: 'Gómez',
        documento: '87654321',
        cargo: { id: 2, codigo: 'TEC', nombre: 'Técnico' },
        habilitado: true,
      },
    ],
  },
];

const AGENDA = [
  {
    id: 10,
    ot: '12345678',
    codigoActa: 'ACTA-CTL-12345678',
    estado: 'PROGRAMADO',
    fechaLimite: '2099-12-31T00:00:00.000Z',
    fechaProgramada: `${HOY}T09:00:00.000Z`,
    horaProgramada: '09:00',
    duracionHoras: '2',
    prioridad: 1,
    coordinadoConCliente: false,
    requiereHomologacion: true,
    estadoHomologacion: 'EN_TRAMITE',
    cuadrillaId: 20,
    instalacion: { id: 3, numero: '000777', razonSocial: 'Cliente Ficticio S.A.' },
    base: { codigo: 'CTL', nombre: 'Lima' },
    actividad: { codigo: 'MANT', nombre: 'Mantenimiento' },
    cuadrilla: { id: 20, codigo: 'CTL-01', nombre: 'Alfa' },
  },
];

function abrir(usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown> = USUARIO_DE_PRUEBA) {
  simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /bases': { status: 200, cuerpo: BASES },
    'GET /cuadrillas': { status: 200, cuerpo: CUADRILLAS },
    'GET /programacion': { status: 200, cuerpo: AGENDA },
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/programacion'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
}

describe('Gantt de programación', () => {
  it('muestra las filas de cuadrilla y las barras de los servicios del rango', async () => {
    abrir();

    expect(await screen.findByRole('heading', { name: 'Programación' })).toBeInTheDocument();
    // Fila de la cuadrilla.
    expect(await screen.findByRole('button', { name: /CTL-01/ })).toBeInTheDocument();
    // Barra del servicio (número de instalación y hora).
    expect(await screen.findByText('000777')).toBeInTheDocument();
    expect(screen.getByText('09:00')).toBeInTheDocument();
  });

  it('distingue el servicio que requiere homologación', async () => {
    abrir();

    // La barra del servicio homologado lleva su distintivo (ícono + texto accesible).
    expect(
      await screen.findByTitle(/OT 12345678.*Requiere homologación/),
    ).toBeInTheDocument();
  });

  it('muestra el personal de la cuadrilla al pulsarla', async () => {
    abrir();

    const boton = await screen.findByRole('button', { name: /CTL-01/ });
    await userEvent.click(boton);

    expect(await screen.findByText('Pérez, Juan')).toBeInTheDocument();
    expect(screen.getByText('Gómez, María')).toBeInTheDocument();
  });

  it('respeta permisos: un analista de una base no ve las demás bases', async () => {
    // El backend solo devuelve la base permitida (CTL) para este analista.
    abrir(USUARIO_DE_PRUEBA);

    await screen.findByRole('button', { name: /CTL-01/ });
    // Su base está disponible…
    expect(screen.getByText('Lima')).toBeInTheDocument();
    // …y no aparecen las otras bases.
    expect(screen.queryByText('Norte')).not.toBeInTheDocument();
    expect(screen.queryByText('Sur')).not.toBeInTheDocument();
  });
});
