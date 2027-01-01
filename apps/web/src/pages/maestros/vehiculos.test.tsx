import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Datos ficticios.
const BASE = { id: 2, codigo: 'CTL', nombre: 'Lima' };
const VEHICULO = {
  id: 1,
  placa: 'ABC-123',
  marca: 'Marca ficticia',
  modelo: 'Modelo Uno',
  anio: 2022,
  baseId: 2,
  soat: 'Póliza ficticia',
  soatVence: '2027-08-01',
  revisionTecnica: null,
  revisionTecnicaVence: '2027-09-01',
  odometroKm: 44700,
  ultimoMantenimientoFecha: '2026-10-01',
  ultimoMantenimientoKm: 40000,
  frecuenciaMantenimientoKm: 5000,
  activo: true,
  base: BASE,
  cuadrillas: [{ id: 7, codigo: 'CQ-01', nombre: 'Cuadrilla Uno' }],
  mantenimiento: { nivel: 'PROXIMO', proximoKm: 45000, faltanKm: 300 },
  alertas: [{ tipo: 'MANTENIMIENTO', nivel: 'PROXIMO', mensaje: 'Mantenimiento en 300 km' }],
};
const AL_DIA = {
  ...VEHICULO,
  id: 2,
  placa: 'XYZ-987',
  modelo: 'Modelo Dos',
  cuadrillas: [],
  odometroKm: 1000,
  ultimoMantenimientoKm: null,
  frecuenciaMantenimientoKm: null,
  mantenimiento: { nivel: 'SIN_DATO', proximoKm: null, faltanKm: null },
  alertas: [],
};

let enviados: { ruta: string; cuerpo: unknown }[] = [];

function abrir() {
  enviados = [];
  const anotar =
    (ruta: string, status = 201) =>
    ({ cuerpo }: { cuerpo: unknown }) => {
      enviados.push({ ruta, cuerpo });
      return { status, cuerpo: VEHICULO };
    };
  simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
    },
    'GET /bases': { status: 200, cuerpo: [BASE] },
    'GET /vehiculos': { status: 200, cuerpo: [VEHICULO, AL_DIA] },
    'GET /vehiculos/1': {
      status: 200,
      cuerpo: {
        ...VEHICULO,
        lecturas: [
          {
            id: 9,
            km: 44700,
            kmAnterior: 44520,
            origen: 'SERVICIO',
            nota: null,
            registradoEn: '2026-12-20T15:00:00.000Z',
            servicio: { id: 30, codigoActa: 'ACTA-FICTICIA-1' },
            usuario: { id: 1, nombre: 'Usuario Ficticio' },
          },
        ],
      },
    },
    'POST /vehiculos': anotar('POST /vehiculos'),
    'POST /vehiculos/1/documentos/soat': anotar('POST /vehiculos/1/documentos/soat'),
    'POST /vehiculos/1/odometro': anotar('POST /vehiculos/1/odometro'),
    'POST /vehiculos/1/mantenimiento': anotar('POST /vehiculos/1/mantenimiento'),
    'POST /vehiculos/1/inactivar': anotar('POST /vehiculos/1/inactivar'),
  });
  render(
    <App
      router={crearRouter({
        history: createMemoryHistory({ initialEntries: ['/maestros/vehiculos'] }),
      })}
      queryClient={crearQueryClient()}
    />,
  );
}

async function abrirAccion(usuario: ReturnType<typeof userEvent.setup>, accion: string) {
  await usuario.click(await screen.findByRole('button', { name: 'Acciones del vehículo ABC-123' }));
  await usuario.click(await screen.findByRole('menuitem', { name: accion }));
  return screen.findByRole('dialog');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Maestro de vehículos (REQ-083)', () => {
  it('lista los vehículos con su próximo mantenimiento y sus alertas', async () => {
    const usuario = userEvent.setup();
    abrir();
    const fila = (await screen.findByText('ABC-123')).closest('tr')!;
    expect(within(fila).getByText('CQ-01')).toBeInTheDocument();
    expect(within(fila).getByText('44,700 km')).toBeInTheDocument();
    expect(within(fila).getByText('faltan 300 km')).toBeInTheDocument();
    expect(within(fila).getByText('Mantenimiento en 300 km')).toBeInTheDocument();
    expect(screen.getByText(/1 vehículo necesita atención/)).toBeInTheDocument();

    const otra = screen.getByText('XYZ-987').closest('tr')!;
    expect(within(otra).getByText('Sin frecuencia')).toBeInTheDocument();
    expect(within(otra).getByText('Al día')).toBeInTheDocument();

    await usuario.click(screen.getByRole('checkbox', { name: 'Solo con alertas' }));
    expect(screen.queryByText('XYZ-987')).not.toBeInTheDocument();
    expect(screen.getByText('ABC-123')).toBeInTheDocument();
  });

  it('registra un vehículo nuevo: valida la placa y envía los números como enteros', async () => {
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Nuevo vehículo' }));
    const dialogo = await screen.findByRole('region', { name: 'Nuevo vehículo' });
    const campo = (nombre: string | RegExp) => within(dialogo).getByLabelText(nombre);
    await usuario.type(campo('Placa'), 'ab-1');
    await usuario.type(campo('Marca'), 'Marca ficticia');
    await usuario.type(campo('Modelo'), 'Modelo Tres');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar vehículo' }));
    expect(await within(dialogo).findByText(/6 o 7 letras y números/)).toBeInTheDocument();
    expect(enviados).toEqual([]);

    await usuario.clear(campo('Placa'));
    await usuario.type(campo('Placa'), 'def-456');
    // REQ-092: los campos numéricos no dejan escribir otra cosa.
    await usuario.type(campo('Año'), 'a2b0-2x3');
    expect(campo('Año')).toHaveValue('2023');
    // El SOAT y la revisión técnica ya no se escriben: se adjuntan como archivo.
    expect(within(dialogo).queryByLabelText(/póliza/)).toBeNull();
    await usuario.upload(
      campo('SOAT: archivo (opcional)'),
      new File(['%PDF-1.4 ficticio'], 'soat-ficticio.pdf', { type: 'application/pdf' }),
    );
    expect(within(dialogo).getByText('Se adjunta al guardar.')).toBeInTheDocument();
    await usuario.type(campo('Mantenimiento cada (km)'), '5000');
    await usuario.type(campo('Odómetro actual (km)'), '12000');
    await usuario.type(campo('Odómetro de ese mantenimiento (km)'), '13000');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar vehículo' }));
    expect(
      await within(dialogo).findByText('No puede ser mayor que el odómetro actual'),
    ).toBeInTheDocument();

    await usuario.clear(campo('Odómetro de ese mantenimiento (km)'));
    await usuario.type(campo('Odómetro de ese mantenimiento (km)'), '10000');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar vehículo' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(2));
    // Primero se guarda el vehículo y después se sube su archivo.
    expect(enviados[1]!.ruta).toBe('POST /vehiculos/1/documentos/soat');
    expect(enviados[0]).toEqual({
      ruta: 'POST /vehiculos',
      cuerpo: {
        placa: 'DEF-456',
        marca: 'Marca ficticia',
        modelo: 'Modelo Tres',
        anio: 2023,
        soatVence: null,
        revisionTecnicaVence: null,
        frecuenciaMantenimientoKm: 5000,
        baseId: 2,
        odometroKm: 12000,
        ultimoMantenimientoFecha: null,
        ultimoMantenimientoKm: 10000,
      },
    });
  });

  it('el odómetro no acepta una lectura menor que la anterior', async () => {
    const usuario = userEvent.setup();
    abrir();
    const dialogo = await abrirAccion(usuario, 'Registrar odómetro');
    const km = within(dialogo).getByLabelText('Odómetro (km)');
    await usuario.type(km, '44000');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar odómetro' }));
    expect(
      await within(dialogo).findByText(/No puede ser menor que el anterior/),
    ).toBeInTheDocument();
    expect(enviados).toEqual([]);

    await usuario.clear(km);
    await usuario.type(km, '44950');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar odómetro' }));
    await vi.waitFor(() =>
      expect(enviados).toEqual([
        { ruta: 'POST /vehiculos/1/odometro', cuerpo: { km: 44950, nota: null } },
      ]),
    );
  });

  it('registra el mantenimiento con el odómetro actual y la frecuencia propuestos', async () => {
    const usuario = userEvent.setup();
    abrir();
    const dialogo = await abrirAccion(usuario, 'Registrar mantenimiento');
    expect(within(dialogo).getByLabelText('Odómetro (km)')).toHaveValue('44700');
    expect(within(dialogo).getByLabelText('Siguiente mantenimiento cada (km)')).toHaveValue('5000');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar mantenimiento' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({
      ruta: 'POST /vehiculos/1/mantenimiento',
      cuerpo: { km: 44700, frecuenciaKm: 5000, nota: null },
    });
  });

  it('muestra la ficha con el historial de lecturas', async () => {
    const usuario = userEvent.setup();
    abrir();
    const dialogo = await abrirAccion(usuario, 'Ver ficha e historial');
    expect(await within(dialogo).findByText(/acta ACTA-FICTICIA-1/)).toBeInTheDocument();
    expect(within(dialogo).getByText('(+180)')).toBeInTheDocument();
    expect(within(dialogo).getByText(/Al culminar un servicio/)).toBeInTheDocument();
  });

  it('inactiva con motivo', async () => {
    const usuario = userEvent.setup();
    abrir();
    const dialogo = await abrirAccion(usuario, 'Inactivar');
    await usuario.type(within(dialogo).getByRole('textbox'), 'Vendido (ficticio)');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Inactivar' }));
    await vi.waitFor(() =>
      expect(enviados).toEqual([
        { ruta: 'POST /vehiculos/1/inactivar', cuerpo: { motivo: 'Vendido (ficticio)' } },
      ]),
    );
  });
});
