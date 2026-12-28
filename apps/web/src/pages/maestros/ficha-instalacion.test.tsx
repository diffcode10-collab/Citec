import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Datos ficticios.
const FICHA = {
  id: 7,
  numero: 'INS-0007',
  razonSocial: 'Cliente Ficticio S.A.',
  tipoId: null,
  baseId: 2,
  direccion: 'Av. Ficticia 123',
  distrito: 'Distrito Demo',
  provincia: null,
  departamento: null,
  contactoNombre: 'Contacto Demo',
  contactoTelefono: '900 000 001',
  contactoCorreo: null,
  requisitosAcceso: 'SCTR e inducción',
  observaciones: null,
  activo: true,
  tipo: null,
  base: { id: 2, codigo: 'CTL', nombre: 'Lima' },
  tanques: [
    {
      id: 3,
      instalacionId: 7,
      serie: 'T-DEMO',
      capacidadGal: '500',
      tipoId: null,
      anioFabricacion: 2010,
      activo: true,
      tipo: null,
    },
  ],
  indicadores: {
    servicios: 1,
    ejecutados: 1,
    reprogramaciones: 2,
    cumplimiento: 100,
    montoTotal: '150',
  },
  servicios: [
    {
      id: 10,
      codigoActa: 'ACTA-DEMO-10',
      estado: 'EJECUTADO',
      fechaAsignacion: '2026-11-02',
      fechaProgramada: '2026-11-19',
      culminadoEn: '2026-11-20T18:00:00.000Z',
      reprogramaciones: 2,
      actividad: { nombre: 'Cambio de válvulas' },
      tanque: { serie: 'T-DEMO' },
      monto: '150',
      montoEsFinal: true,
    },
  ],
  documentos: [],
  vencimientos: [
    {
      id: 5,
      tipo: 'RECERTIFICACION',
      vence: '2027-01-04',
      nota: null,
      realizadoEn: null,
      tanque: { id: 3, serie: 'T-DEMO' },
      semaforo: { nivel: 'ALERTA', dias: 7, umbral: 7 },
    },
  ],
};

function abrir(ficha: object = FICHA, usuario: object = USUARIO_DE_PRUEBA) {
  const enviados: { ruta: string; cuerpo: unknown }[] = [];
  const anotar =
    (ruta: string) =>
    ({ cuerpo }: { cuerpo: unknown }) => {
      enviados.push({ ruta, cuerpo });
      return { status: 201, cuerpo: ficha };
    };
  simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /instalaciones/7/ficha': { status: 200, cuerpo: ficha },
    'POST /instalaciones/7/vencimientos': anotar('registrar'),
    'POST /instalaciones/7/vencimientos/5/realizar': anotar('realizar'),
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/instalaciones/7'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return enviados;
}

describe('Ficha de la instalación (REQ-121)', () => {
  it('reúne indicadores, historial con montos, contacto y vencimientos', async () => {
    abrir();
    expect(
      await screen.findByRole('heading', { name: 'Instalación INS-0007' }),
    ).toBeInTheDocument();
    const fila = within(screen.getByRole('rowheader', { name: 'ACTA-DEMO-10' }).closest('tr')!);
    expect(fila.getByText('USD 150.00')).toBeInTheDocument();
    expect(fila.getByText('2 reprogramaciones')).toBeInTheDocument();
    expect(screen.getByText('100 %')).toBeInTheDocument();
    expect(screen.getByText('SCTR e inducción')).toBeInTheDocument();
    expect(screen.getByText('Recertificación · tanque T-DEMO')).toBeInTheDocument();
    expect(screen.getByText(/Vence en 7 días/)).toBeInTheDocument();
  });

  it('sin permiso de montos no hay columna de monto', async () => {
    abrir({
      ...FICHA,
      indicadores: { ...FICHA.indicadores, montoTotal: undefined },
      servicios: FICHA.servicios.map((s) => ({ ...s, monto: undefined, montoEsFinal: undefined })),
    });
    expect(await screen.findByText('ACTA-DEMO-10')).toBeInTheDocument();
    expect(screen.queryByText(/Monto/)).not.toBeInTheDocument();
  });

  it('registra un vencimiento y cierra el realizado con el siguiente', async () => {
    const enviados = abrir();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Registrar' }));
    let dialogo = within(await screen.findByRole('dialog'));
    await user.click(dialogo.getByRole('button', { name: 'Guardar' }));
    expect(dialogo.getByText('Indica la fecha')).toBeInTheDocument();
    await vi.waitFor(() => expect(dialogo.getByLabelText('Vence el')).toHaveFocus());
    await user.type(dialogo.getByLabelText('Vence el'), '2027-06-30');
    await user.click(dialogo.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() =>
      expect(enviados).toEqual([
        {
          ruta: 'registrar',
          cuerpo: { tipo: 'PREVENTIVO', tanqueId: null, vence: '2027-06-30', nota: '' },
        },
      ]),
    );
    await user.click(await screen.findByRole('button', { name: /Marcar como realizado/ }));
    dialogo = within(await screen.findByRole('dialog'));
    const realizado = dialogo.getByLabelText('Día en que se realizó');
    await user.clear(realizado);
    await user.type(realizado, '2026-12-20');
    await user.type(dialogo.getByLabelText(/El siguiente vence/), '2027-12-20');
    await user.click(dialogo.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() =>
      expect(enviados[1]).toEqual({
        ruta: 'realizar',
        cuerpo: { realizadoEn: '2026-12-20', proximoVence: '2027-12-20' },
      }),
    );
  });
});
