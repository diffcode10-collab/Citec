import { createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

/** Hoy en Lima (igual que `hoyISO`), que es la fecha por defecto del selector. */
const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());

const BASES = [{ id: 2, codigo: 'CTL', nombre: 'Lima' }];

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
  {
    id: 11,
    ot: '22223333',
    codigoActa: 'ACTA-CTL-22223333',
    estado: 'PROGRAMADO',
    fechaLimite: '2099-12-31T00:00:00.000Z',
    fechaProgramada: `${HOY}T13:00:00.000Z`,
    horaProgramada: '13:00',
    duracionHoras: '1',
    prioridad: 2,
    coordinadoConCliente: true,
    requiereHomologacion: false,
    estadoHomologacion: null,
    cuadrillaId: 20,
    instalacion: { id: 4, numero: '000888', razonSocial: 'Otro Cliente S.A.' },
    base: { codigo: 'CTL', nombre: 'Lima' },
    actividad: { codigo: 'MANT', nombre: 'Mantenimiento' },
    cuadrilla: { id: 20, codigo: 'CTL-01', nombre: 'Alfa' },
  },
];

function abrir(usuario: typeof USUARIO_DE_PRUEBA | Record<string, unknown> = USUARIO_DE_PRUEBA) {
  simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /bases': { status: 200, cuerpo: BASES },
    'GET /programacion': { status: 200, cuerpo: AGENDA },
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/programacion/nota'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
}

describe('Nota diaria para WhatsApp', () => {
  it('arma la nota con el resumen por cuadrilla y el detalle de cada servicio', async () => {
    abrir();

    expect(await screen.findByRole('heading', { name: 'Nota diaria' })).toBeInTheDocument();

    const textarea = (await screen.findByLabelText('Nota para WhatsApp')) as HTMLTextAreaElement;
    // Resumen por cuadrilla (nombre y cuántos servicios).
    expect(textarea.value).toContain('CTL-01');
    expect(textarea.value).toContain('Alfa');
    expect(textarea.value).toContain('2 servicios');
    // Detalle de un servicio (instalación, actividad y sus marcas).
    expect(textarea.value).toContain('000777');
    expect(textarea.value).toContain('Mantenimiento');
    expect(textarea.value).toContain('Requiere homologación');
    expect(textarea.value).toContain('Coordinado con cliente');
  });

  it('copia la nota con la Clipboard API y muestra la confirmación «Copiado»', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    abrir();

    const boton = await screen.findByRole('button', { name: 'Copiar' });
    fireEvent.click(boton);

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0])).toContain('CTL-01');
    expect(await screen.findByText('Copiado')).toBeInTheDocument();
  });

  it('respeta permisos: un analista solo ve su base, no las demás', async () => {
    // El backend solo devuelve la base permitida (Lima) para este analista.
    abrir(USUARIO_DE_PRUEBA);

    await screen.findByRole('button', { name: 'Copiar' });
    expect(screen.getByText('Lima')).toBeInTheDocument();
    expect(screen.queryByText('Norte')).not.toBeInTheDocument();
    expect(screen.queryByText('Sur')).not.toBeInTheDocument();
  });
});
