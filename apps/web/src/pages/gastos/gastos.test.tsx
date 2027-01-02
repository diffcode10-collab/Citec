import { createMemoryHistory } from '@tanstack/react-router';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import type { Gasto, TotalGastos } from './gastos';

const GASTO: Gasto = {
  id: 5,
  deServicio: true,
  fecha: '2026-12-05',
  creadoEn: '2026-12-05T15:00:00.000Z',
  registradoPor: 'Analista Demo',
  base: { id: 1, codigo: 'CTL', nombre: 'Lima' },
  servicio: {
    id: 7,
    codigoActa: 'ACTA-DEMO-0001',
    instalacion: '900123',
    cliente: 'Cliente ficticio S.A.C.',
    dia: 1,
  },
  placa: null,
  tipo: 'Otro',
  concepto: 'Alimentación',
  detalle: null,
  cantidad: '2 UND',
  moneda: 'PEN',
  montoEstimado: '51.00',
  responsable: { id: 3, nombre: 'Tecnico Demo' },
  modalidad: 'ADELANTO',
  montoDepositado: '60.00',
  fechaDeposito: '2026-12-04',
  nombreAbonado: null,
  montoReal: null,
  diferencia: null,
  saldo: null,
  aFavorDe: null,
  estado: 'SIN_SUSTENTO',
  saldadoEn: null,
  observaciones: null,
  abono: null,
  sustento: null,
  saldoArchivo: null,
  sustentoDelServicio: null,
};

const TOTAL: TotalGastos = {
  moneda: 'PEN',
  cantidad: 1,
  estimado: '51.00',
  depositado: '60.00',
  gastado: '0.00',
  porRendir: '60.00',
  aFavorDelTrabajador: '0.00',
  aFavorDeCitec: '0.00',
};

function abrir(modulos: string[]) {
  const cambios: unknown[] = [];
  const creados: unknown[] = [];
  const eliminados: unknown[] = [];
  const consultas: Record<string, string>[] = [];
  simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol: 'ANALISTA' } },
    },
    'GET /permisos-modulos/mios': { status: 200, cuerpo: { modulos } },
    'GET /bases': { status: 200, cuerpo: [{ id: 1, codigo: 'CTL', nombre: 'Lima' }] },
    'GET /personas': {
      status: 200,
      cuerpo: [{ id: 3, nombres: 'Tecnico', apellidos: 'Demo' }],
    },
    'GET /gastos': ({ consulta }) => {
      consultas.push(Object.fromEntries(consulta));
      return {
        status: 200,
        cuerpo: { total: 1, pagina: 1, porPagina: 50, totales: [TOTAL], datos: [GASTO] },
      };
    },
    'GET /gastos/servicios': {
      status: 200,
      cuerpo: [
        {
          id: 9,
          codigoActa: 'ACTA-DEMO-0009',
          instalacion: '900999',
          cliente: 'Otro cliente ficticio S.A.C.',
          estado: 'EJECUTADO',
          base: { id: 1, nombre: 'Lima' },
          admitePrevisto: false,
        },
        {
          id: 11,
          codigoActa: 'ACTA-DEMO-0011',
          instalacion: '900888',
          cliente: 'Cliente por ejecutar ficticio',
          estado: 'PROGRAMADO',
          base: { id: 1, nombre: 'Lima' },
          admitePrevisto: true,
        },
      ],
    },
    'POST /gastos': ({ cuerpo }) => {
      creados.push(cuerpo);
      return { status: 201, cuerpo: { ...GASTO, id: 6, deServicio: false } };
    },
    'POST /gastos/5/eliminar': ({ cuerpo }) => {
      eliminados.push(cuerpo);
      return { status: 201, cuerpo: { id: 5, eliminado: true, valorizacion: null } };
    },
    'POST /gastos/5/comprobantes/sustento': {
      status: 201,
      cuerpo: { ...GASTO, sustento: { id: 1, nombreOriginal: 'boleta.pdf' } },
    },
    'PATCH /gastos/5': ({ cuerpo }) => {
      cambios.push(cuerpo);
      return {
        status: 200,
        cuerpo: {
          ...GASTO,
          montoReal: '48.50',
          diferencia: '11.50',
          saldo: '11.50',
          aFavorDe: 'CITEC',
          estado: 'POR_SALDAR',
        },
      };
    },
  });
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: ['/gastos'] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return { cambios, consultas, creados, eliminados, router };
}

describe('Módulo Gastos (REQ-098)', () => {
  it('muestra los totales, calcula la diferencia al escribir y guarda solo lo que cambió', async () => {
    const { cambios } = abrir(['GASTOS']);

    const fila = (await screen.findByText('ACTA-DEMO-0001')).closest('tr') as HTMLElement;
    expect(within(fila).getByText('PEN 51.00')).toBeInTheDocument();
    expect(within(fila).getByText('Pendiente de sustento')).toBeInTheDocument();

    const totales = screen.getByRole('region', { name: 'Totales en PEN' });
    expect(within(totales).getByText('Por rendir').parentElement).toHaveTextContent('PEN 60.00');

    await userEvent.click(
      within(fila).getByRole('button', { name: /Abrir el gasto «Alimentación»/ }),
    );
    const panel = await screen.findByRole('region', { name: 'Alimentación' });
    const guardar = within(panel).getByRole('button', { name: 'Guardar' });
    expect(guardar).toBeDisabled();
    // El concepto y el servicio de un gasto del registro diario se corrigen en el servicio.
    expect(within(panel).queryByLabelText('Servicio (opcional)')).not.toBeInTheDocument();
    expect(within(panel).queryByLabelText('Concepto')).not.toBeInTheDocument();

    // Un monto mal escrito se avisa sin llamar a la API.
    const gastado = within(panel).getByLabelText('Monto gastado (PEN)');
    await userEvent.type(gastado, '48,5');
    await userEvent.click(guardar);
    expect(await within(panel).findByRole('alert')).toHaveTextContent('El monto gastado debe ser');
    expect(cambios).toHaveLength(0);

    await userEvent.clear(gastado);
    await userEvent.type(gastado, '48.5');
    expect(within(panel).getByText(/a favor de CITEC/)).toHaveTextContent('PEN 11.50');
    expect(within(panel).getByText('El trabajador devuelve.')).toBeInTheDocument();

    await userEvent.click(guardar);
    expect(await screen.findByText('Gasto guardado')).toBeInTheDocument();
    expect(cambios).toEqual([{ montoReal: '48.5' }]);
  });

  it('la rendición sigue abierta al guardar y solo pregunta al salir si hay cambios', async () => {
    const { router } = abrir(['GASTOS']);
    const abrirGasto = () =>
      screen.findByRole('button', { name: /Abrir el gasto «Alimentación»/ }).then(userEvent.click);
    const rendicion = () => screen.findByRole('region', { name: 'Alimentación' });
    const cerrada = () =>
      waitFor(() =>
        expect(screen.queryByRole('region', { name: 'Alimentación' })).not.toBeInTheDocument(),
      );
    await userEvent.type(await screen.findByLabelText('Buscar'), 'Alimen');
    await abrirGasto();
    const panel = within(await rendicion());

    // Con algo escrito, «Volver» pregunta; al descartarlo, ya no hay qué perder.
    await userEvent.type(panel.getByLabelText('Monto gastado (PEN)'), '48.5');
    await userEvent.click(panel.getByRole('button', { name: 'Volver' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Seguir editando' }));
    expect(panel.getByLabelText('Monto gastado (PEN)')).toHaveValue('48.5');
    await userEvent.click(panel.getByRole('button', { name: 'Descartar cambios' }));
    expect(panel.getByLabelText('Monto gastado (PEN)')).toHaveValue('');
    await userEvent.click(panel.getByRole('button', { name: 'Volver' }));
    await cerrada();

    // Guardado: la pantalla muestra lo guardado y un solo «Atrás» vuelve a la lista filtrada.
    await abrirGasto();
    const otra = within(await rendicion());
    await userEvent.type(otra.getByLabelText('Monto gastado (PEN)'), '48.5');
    await userEvent.click(otra.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(otra.getByLabelText('Monto gastado (PEN)')).toHaveValue('48.50'));
    expect(otra.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    await act(async () => router.history.back());
    await cerrada();
    expect(screen.queryByText('¿Salir sin guardar?')).not.toBeInTheDocument();
    expect(router.history.location.state).not.toHaveProperty('pantallas');
    expect(screen.getByLabelText('Buscar')).toHaveValue('Alimen');
  });

  it('adjuntar un comprobante no cuenta como un cambio sin guardar', async () => {
    abrir(['GASTOS']);
    await userEvent.click(
      await screen.findByRole('button', { name: /Abrir el gasto «Alimentación»/ }),
    );
    const panel = within(await screen.findByRole('region', { name: 'Alimentación' }));
    await userEvent.upload(
      panel.getByLabelText('Sustento del gasto'),
      new File(['ficticio'], 'boleta.pdf', { type: 'application/pdf' }),
    );
    expect(await panel.findByRole('button', { name: 'boleta.pdf' })).toBeInTheDocument();
    await userEvent.click(panel.getByRole('button', { name: 'Volver' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Alimentación' })).not.toBeInTheDocument(),
    );
  });

  it('registra un gasto asociado a un servicio: la base es la del servicio', async () => {
    const { creados } = abrir(['GASTOS']);
    await screen.findByText('ACTA-DEMO-0001');
    await userEvent.click(screen.getByRole('button', { name: 'Registrar gasto' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Registrar gasto' }));

    await userEvent.type(dialogo.getByLabelText('Servicio (opcional)'), '900999');
    await userEvent.click(await dialogo.findByRole('option', { name: /ACTA-DEMO-0009/ }));
    expect(dialogo.getByText('La del servicio elegido.')).toBeInTheDocument();
    expect(dialogo.getByLabelText('Base')).toBeDisabled();

    await userEvent.type(dialogo.getByLabelText('Responsable'), 'Tecnico');
    await userEvent.click(await dialogo.findByRole('option', { name: 'Tecnico Demo' }));
    await userEvent.type(dialogo.getByLabelText('Concepto'), 'Peaje');
    await userEvent.type(dialogo.getByLabelText('Monto estimado'), '18.40');
    await userEvent.click(dialogo.getByRole('button', { name: 'Registrar gasto' }));
    expect(await screen.findByText('Gasto registrado')).toBeInTheDocument();
    expect(creados[0]).toMatchObject({ servicioId: 9, baseId: null, montoEstimado: '18.40' });
  });

  it('anticipa un gasto de un servicio sin iniciar (REQ-140)', async () => {
    const { creados } = abrir(['GASTOS']);
    await screen.findByText('ACTA-DEMO-0001');
    await userEvent.click(screen.getByRole('button', { name: 'Registrar gasto' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Registrar gasto' }));
    expect(dialogo.queryByRole('checkbox')).not.toBeInTheDocument();
    await userEvent.type(dialogo.getByLabelText('Servicio (opcional)'), '900888');
    await userEvent.click(await dialogo.findByRole('option', { name: /ACTA-DEMO-0011/ }));
    await userEvent.click(dialogo.getByRole('checkbox', { name: /Es un gasto previsto/ }));
    await userEvent.type(dialogo.getByLabelText('Concepto'), 'Hospedaje');
    await userEvent.type(dialogo.getByLabelText('Monto estimado'), '200');
    await userEvent.click(dialogo.getByRole('button', { name: 'Registrar gasto' }));
    expect(await screen.findByText('Gasto previsto registrado')).toBeInTheDocument();
    expect(creados[0]).toMatchObject({
      servicioId: 11,
      previsto: true,
      tipo: 'OTRO',
      responsableId: null,
    });
  });

  it('elimina con motivo un gasto del registro diario y avisa del depósito', async () => {
    const { eliminados } = abrir(['GASTOS']);
    const fila = (await screen.findByText('ACTA-DEMO-0001')).closest('tr') as HTMLElement;
    await userEvent.click(
      within(fila).getByRole('button', { name: /Eliminar el gasto «Alimentación»/ }),
    );
    const dialogo = await screen.findByRole('dialog', { name: 'Eliminar gasto' });
    expect(dialogo).toHaveTextContent('tiene un depósito registrado de PEN 60.00');
    expect(dialogo).toHaveTextContent('deja de sumar en su valorización abierta');
    await userEvent.type(
      within(dialogo).getByLabelText('Motivo de la eliminación'),
      'Registrado dos veces',
    );
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Eliminar gasto' }));
    expect(await screen.findByText('Gasto eliminado')).toBeInTheDocument();
    expect(eliminados).toEqual([{ motivo: 'Registrado dos veces' }]);
  });

  it('filtra por rango de fechas y avisa si el rango está al revés', async () => {
    const { consultas } = abrir(['GASTOS']);
    await screen.findByText('ACTA-DEMO-0001');

    await userEvent.type(screen.getByLabelText('Desde'), '2026-12-01');
    await userEvent.type(screen.getByLabelText('Hasta'), '2026-12-15');
    await screen.findByText('ACTA-DEMO-0001');
    expect(consultas.at(-1)).toMatchObject({ desde: '2026-12-01', hasta: '2026-12-15' });

    const antes = consultas.length;
    await userEvent.clear(screen.getByLabelText('Hasta'));
    await userEvent.type(screen.getByLabelText('Hasta'), '2026-11-20');
    expect(await screen.findByRole('alert')).toHaveTextContent('«Desde» no puede ser posterior');
    expect(consultas.filter((c) => c.hasta === '2026-11-20')).toHaveLength(0);
    expect(consultas.length).toBeGreaterThanOrEqual(antes);
  });

  it('sin permiso del módulo no se muestra la pantalla ni el menú', async () => {
    abrir([]);

    expect(await screen.findByText('No tienes acceso a esta pantalla')).toBeInTheDocument();
    expect(screen.queryByText('ACTA-DEMO-0001')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Gastos' })).not.toBeInTheDocument();
  });
});
