import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const LIMA = { id: 2, codigo: 'CTL', nombre: 'Lima' };

const persona = (id: number, nombre: string, resumen: object, dias: object[] = []) => ({
  id,
  nombre,
  cargo: 'Técnico',
  activo: true,
  base: LIMA,
  resumen: {
    servicios: 0,
    serviciosEjecutados: 0,
    diasAsignados: 0,
    diasEjecutados: 0,
    instalaciones: 0,
    horasProgramadas: '0.00',
    horasEjecutadas: '0.00',
    ...resumen,
  },
  dias,
});

const REPORTE = {
  periodo: {
    desde: '2026-12-28',
    hasta: '2027-01-03',
    corte: '2027-01-03',
    jornada: '8',
    ocupacionMinima: '50',
  },
  totales: {
    personas: 3,
    conServicio: 2,
    sinAsignacion: 1,
    pocaAsignacion: 1,
    horasProgramadas: '48.00',
    horasEjecutadas: '46.00',
  },
  personas: [
    persona(1, 'Demo, Ana', { servicios: 5, ocupacion: '83.33', nivel: 'NORMAL' }),
    persona(2, 'Demo, Juan', { servicios: 1, ocupacion: '12.50', nivel: 'POCA' }, [
      {
        diaId: 9,
        fecha: '2026-12-29',
        horario: '08:00–14:00',
        estado: 'EJECUTADO',
        esLider: false,
        servicioId: 4,
        codigoActa: 'ACTA-DEMO',
        base: 'CTL',
        actividad: 'Mantenimiento demo',
        instalacion: 'INS-1',
        cliente: 'Cliente ficticio',
        distrito: 'Ate',
        realizado: 'Se revisó el tanque',
        horasEstimadas: '8',
        horas: '6.00',
      },
    ]),
    persona(3, 'Demo, Luis', { ocupacion: '0.00', nivel: 'SIN_ASIGNACION' }),
  ],
  actividades: [
    {
      actividad: 'Mantenimiento demo',
      servicios: 5,
      personas: 2,
      horasProgramadas: '48.00',
      horasEjecutadas: '46.00',
    },
  ],
  usuarios: [
    {
      id: 7,
      nombre: 'Analista de prueba',
      rol: 'ANALISTA',
      total: 3,
      diasConRegistros: 2,
      ultimo: '2026-12-29T15:00:00.000Z',
      acciones: [{ nombre: 'Servicio: edición', veces: 3 }],
    },
  ],
};

function abrir(rol: string) {
  const consultas: URLSearchParams[] = [];
  simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol } },
    },
    'GET /bases': { status: 200, cuerpo: [{ ...LIMA, activo: true }] },
    'GET /reportes/personal': ({ consulta }) => {
      consultas.push(new URLSearchParams(consulta));
      return { status: 200, cuerpo: REPORTE };
    },
  });
  render(
    <App
      queryClient={crearQueryClient()}
      router={crearRouter({
        history: createMemoryHistory({ initialEntries: ['/reportes/personal'] }),
      })}
    />,
  );
  return consultas;
}

describe('Reporte de personal (REQ-152)', () => {
  it('pone primero a quien tiene menos trabajo y muestra qué hizo cada día', async () => {
    const usuario = userEvent.setup();
    abrir('COORDINACION');
    await screen.findByText('Demo, Luis');
    const nombres = screen.getAllByText(/^Demo, /).map((n) => n.textContent);
    expect(nombres).toEqual(['Demo, Luis', 'Demo, Juan', 'Demo, Ana']);

    const juan = screen.getByText('Demo, Juan').closest('li')!;
    expect(within(juan).getByText('Poca asignación')).toBeInTheDocument();
    await usuario.click(screen.getByText('Demo, Juan'));
    expect(within(juan).getByRole('link', { name: /INS-1 · Cliente ficticio/ })).toHaveAttribute(
      'href',
      '/servicios/4',
    );
    expect(within(juan).getByText('Se revisó el tanque')).toBeInTheDocument();
  });

  it('cambia de semana a día y muestra actividades y usuarios', async () => {
    const usuario = userEvent.setup();
    const consultas = abrir('GERENCIA');
    await screen.findByText('Demo, Ana');
    const semana = consultas[0]!;
    expect(semana.get('desde')).not.toBe(semana.get('hasta'));
    await usuario.click(screen.getByRole('button', { name: 'Día' }));
    await screen.findByText('Demo, Ana');
    const dia = consultas.at(-1)!;
    expect(dia.get('desde')).toBe(dia.get('hasta'));

    await usuario.click(screen.getByRole('tab', { name: 'Horas por actividad' }));
    const fila = screen.getByRole('row', { name: /Mantenimiento demo/ });
    expect(within(fila).getByText('46 h')).toBeInTheDocument();
    await usuario.click(screen.getByRole('tab', { name: 'Usuarios del sistema' }));
    expect(screen.getByText('3 registros en 2 días')).toBeInTheDocument();
  });

  it('no aparece en el menú de un analista', async () => {
    abrir('ANALISTA');
    expect((await screen.findAllByText('Reportes en Excel')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Reporte de personal' })).not.toBeInTheDocument();
  });
});
