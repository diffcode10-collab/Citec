import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import type { RegistroAdministrativo } from './administrativo';

const REGISTRO: RegistroAdministrativo = {
  servicioId: 7,
  instalacion: '900123',
  codigoActa: 'ACTA-DEMO-0001',
  cliente: 'Cliente ficticio S.A.C.',
  tipoTrabajo: 'Mantenimiento preventivo',
  correo: null,
  contacto: 'Contacto Demo - 999000111',
  estadoServicio: 'EJECUTADO',
  fechaAsignacion: '2026-11-10',
  fechaLimite: '2026-11-20',
  vencido: false,
  fechaInicio: '2026-11-18',
  fechaCulminacion: '2026-11-18',
  fechaEntregaActa: '2026-11-19',
  ingeniero: 'Ingeniero Demo',
  base: { codigo: 'CTL', nombre: 'Lima' },
  montoSinIgv: '1000.00',
  montoConIgv: '1180.00',
  detraccionSugerida: '142.00',
  detraccionPorcentaje: '12',
  detraccion: '142.00',
  totalSinDetraccion: '1038.00',
  statusOrdenCompra: 'SOLICITADO',
  ordenCompra: null,
  statusHes: 'NO',
  hes: null,
  estadoFacturacion: 'PENDIENTE',
  estadoPago: 'PENDIENTE',
  ot: null,
  estadoManttone: null,
  estadoPagoManttone: null,
  statusInforme: null,
  statusActa: null,
  fechaFirmaActa: null,
  detraccionEstado: null,
  detraccionFechaPago: null,
  detraccionMonto: null,
  fechaOrdenCompra: null,
  fechaHes: null,
  numeroFactura: null,
  fechaFacturacion: null,
  fechaVencimiento: null,
  pagoReal: null,
  fechaPago: null,
  ordenTelebanking: null,
  observaciones: null,
};

function abrir(modulos: string[]) {
  const cambios: unknown[] = [];
  simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol: 'ADMINISTRACION' } },
    },
    'GET /permisos-modulos/mios': { status: 200, cuerpo: { modulos } },
    'GET /bases': { status: 200, cuerpo: [{ id: 1, codigo: 'CTL', nombre: 'Lima' }] },
    'GET /catalogos/STATUS_ACTA': { status: 200, cuerpo: [] },
    'GET /catalogos/ESTADO_MANTTONE': { status: 200, cuerpo: [] },
    'GET /catalogos/ESTADO_PAGO_MANTTONE': { status: 200, cuerpo: [] },
    'GET /administrativo': {
      status: 200,
      cuerpo: { total: 1, pagina: 1, porPagina: 50, datos: [REGISTRO] },
    },
    'PATCH /administrativo/7': ({ cuerpo }) => {
      cambios.push(cuerpo);
      return {
        status: 200,
        cuerpo: { ...REGISTRO, numeroFactura: 'E001-72', estadoFacturacion: 'FACTURADO' },
      };
    },
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/administrativo'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return cambios;
}

describe('Módulo Administrativo (REQ-097)', () => {
  it('lista los servicios y guarda solo lo que cambió', async () => {
    const cambios = abrir(['ADMINISTRATIVO']);

    const fila = (await screen.findByText('ACTA-DEMO-0001')).closest('tr') as HTMLElement;
    expect(within(fila).getByText('1,000.00')).toBeInTheDocument();
    expect(within(fila).getByText('Solicitado')).toBeInTheDocument();
    expect(within(fila).getAllByText('Pendiente')).toHaveLength(2);

    await userEvent.click(within(fila).getByRole('button', { name: /instalación 900123/ }));
    const panel = await screen.findByRole('region', { name: 'Instalación 900123' });
    expect(within(panel).getByText('1,180.00')).toBeInTheDocument();
    expect(within(panel).getByText(/Sugerido: 142\.00 \(12 % del monto con IGV\)/)).toBeVisible();

    const guardar = within(panel).getByRole('button', { name: 'Guardar' });
    expect(guardar).toBeDisabled();

    // Un monto mal escrito se avisa sin llamar a la API.
    await userEvent.type(within(panel).getByLabelText('Pago real (USD)'), '12,5');
    await userEvent.click(guardar);
    expect(await within(panel).findByRole('alert')).toHaveTextContent('El pago real debe ser');
    expect(cambios).toHaveLength(0);

    await userEvent.clear(within(panel).getByLabelText('Pago real (USD)'));
    await userEvent.type(within(panel).getByLabelText('N.° de factura'), 'E001-72');
    await userEvent.click(guardar);

    expect(await screen.findByText('Registro guardado')).toBeInTheDocument();
    expect(cambios).toEqual([{ numeroFactura: 'E001-72' }]);
  });

  it('sin permiso del módulo no se muestra la pantalla ni el menú', async () => {
    abrir([]);

    expect(await screen.findByText('No tienes acceso a esta pantalla')).toBeInTheDocument();
    expect(screen.queryByText('ACTA-DEMO-0001')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Control de cobro' })).not.toBeInTheDocument();
  });
});
