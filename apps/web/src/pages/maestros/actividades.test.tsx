import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

const TARIFA_ANTERIOR = {
  id: 1,
  partidaId: 5,
  monto: '10.0000',
  moneda: 'USD',
  vigenteDesde: '2026-01-01',
  vigenteHasta: '2026-05-31',
  referencia: 'Contrato ficticio',
  creadoEn: '2026-01-01T12:00:00.000Z',
};
const TARIFA_VIGENTE = {
  ...TARIFA_ANTERIOR,
  id: 2,
  monto: '12.3456',
  vigenteDesde: '2026-06-01',
  vigenteHasta: null,
  referencia: 'Adenda ficticia 1',
};

const PARTIDA = {
  id: 5,
  codigo: 'EJ-001',
  descripcion: 'Partida ficticia de prueba',
  unidad: 'UND',
  capacidadMinGal: '0',
  capacidadMaxGal: '500',
  contractual: true,
  activo: true,
  creadoEn: '2026-01-01T12:00:00.000Z',
  tarifaVigente: TARIFA_VIGENTE,
};

const PERFIL = {
  id: 3,
  codigo: 'TEC',
  nombre: 'Técnico ficticio',
  tipo: 'DIRECTA',
  unidad: 'H-H',
  costo: '25.5000',
  moneda: 'PEN',
  activo: true,
};

function abrir(
  usuario: Record<string, unknown> = USUARIO_DE_PRUEBA,
  rutas: Parameters<typeof simularApi>[0] = {},
) {
  const simulacion = simularApi({
    'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token', usuario } },
    'GET /actividades': { status: 200, cuerpo: [] },
    'GET /catalogos/CODIGO_SERVICIO': { status: 200, cuerpo: [] },
    'GET /catalogos/ACTIVO_ACTA': { status: 200, cuerpo: [] },
    'GET /partidas': { status: 200, cuerpo: [PARTIDA] },
    'GET /partidas/5': {
      status: 200,
      cuerpo: { ...PARTIDA, tarifas: [TARIFA_VIGENTE, TARIFA_ANTERIOR] },
    },
    'GET /perfiles-mano-obra': { status: 200, cuerpo: [PERFIL] },
    ...rutas,
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/maestros/actividades'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return simulacion;
}

describe('Actividades y partidas: tarifario y perfiles', () => {
  it('lista las partidas con su tarifa vigente y oculta la escritura a un analista', async () => {
    const usuario = userEvent.setup();
    abrir();

    await usuario.click(await screen.findByRole('tab', { name: 'Partidas y tarifas' }));
    const tabla = within(await screen.findByRole('table', { name: /Partidas y tarifas/ }));
    expect(await tabla.findByText('EJ-001')).toBeInTheDocument();
    expect(tabla.getByText('0–500 gal')).toBeInTheDocument();
    expect(tabla.getByText('USD 12.3456')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nueva partida/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Importar/ })).not.toBeInTheDocument();

    // El historial se puede consultar, pero sin «Nueva tarifa» ni «Corregir».
    await usuario.click(tabla.getByRole('button', { name: /Tarifas/ }));
    const historial = within(await screen.findByRole('region', { name: 'Historial de vigencias' }));
    expect(historial.getByText('Adenda ficticia 1')).toBeInTheDocument();
    expect(historial.getByText('Cerrada')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nueva tarifa/ })).not.toBeInTheDocument();
    expect(historial.queryByRole('button', { name: /Corregir/ })).not.toBeInTheDocument();
  });

  it('Coordinación corrige el monto y la fecha de una tarifa con motivo (REQ-062)', async () => {
    const cuerpos: unknown[] = [];
    const usuario = userEvent.setup();
    abrir(
      { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' },
      {
        'PATCH /partidas/5/tarifas/2': ({ cuerpo: recibido }) => {
          cuerpos.push(recibido);
          return {
            status: 200,
            cuerpo: {
              ...PARTIDA,
              tarifas: [
                { ...TARIFA_VIGENTE, monto: '12.5', vigenteDesde: '2026-05-15' },
                { ...TARIFA_ANTERIOR, vigenteHasta: '2026-05-14' },
              ],
            },
          };
        },
      },
    );

    await usuario.click(await screen.findByRole('tab', { name: 'Partidas y tarifas' }));
    await usuario.click(await screen.findByRole('button', { name: /Tarifas/ }));
    const historial = within(await screen.findByRole('region', { name: 'Historial de vigencias' }));
    await usuario.click(
      historial.getByRole('button', { name: 'Corregir la tarifa desde el 01/06/2026' }),
    );

    const dialogo = within(await screen.findByRole('dialog', { name: 'Corregir tarifa' }));
    const monto = dialogo.getByLabelText('Monto');
    const desde = dialogo.getByLabelText('Vigente desde');
    expect(monto).toHaveValue('12.3456');
    expect(desde).toHaveValue('2026-06-01');
    // La anterior empieza el 01/01/2026: el nuevo inicio debe quedar después.
    expect(desde).toHaveAttribute('min', '2026-01-02');
    expect(desde).not.toHaveAttribute('max');

    // Sin motivo, o sin cambiar nada, no se envía.
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar corrección' }));
    expect(
      await dialogo.findByText('Escribe el motivo (al menos 3 caracteres).'),
    ).toBeInTheDocument();
    await usuario.type(dialogo.getByLabelText('Motivo de la corrección'), 'Se cargó mal');
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar corrección' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent(/No cambiaste ningún dato/);

    // Un inicio que se cruza con la vigencia anterior se avisa antes de enviar.
    await usuario.clear(desde);
    await usuario.type(desde, '2026-01-01');
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar corrección' }));
    expect(
      await dialogo.findByText(
        /Debe ser posterior al 01\/01\/2026, inicio de la vigencia anterior/,
      ),
    ).toBeInTheDocument();
    expect(cuerpos).toHaveLength(0);

    await usuario.clear(monto);
    await usuario.type(monto, '12.5');
    await usuario.clear(desde);
    await usuario.type(desde, '2026-05-15');
    await usuario.click(dialogo.getByRole('button', { name: 'Guardar corrección' }));

    expect(await screen.findByText('Tarifa corregida')).toBeInTheDocument();
    // Solo viaja lo que cambió, con el motivo.
    expect(cuerpos).toEqual([
      { monto: '12.5', vigenteDesde: '2026-05-15', motivo: 'Se cargó mal' },
    ]);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Corregir tarifa' })).not.toBeInTheDocument(),
    );
  });

  it('Coordinación registra una tarifa nueva con vigencia y referencia', async () => {
    let cuerpo: unknown;
    const usuario = userEvent.setup();
    abrir(
      { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' },
      {
        'POST /partidas/5/tarifas': ({ cuerpo: recibido }) => {
          cuerpo = recibido;
          return {
            status: 201,
            cuerpo: { ...PARTIDA, tarifas: [TARIFA_VIGENTE, TARIFA_ANTERIOR] },
          };
        },
      },
    );

    await usuario.click(await screen.findByRole('tab', { name: 'Partidas y tarifas' }));
    expect(await screen.findByRole('button', { name: /Nueva partida/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Importar/ })).toBeInTheDocument();
    await usuario.click(await screen.findByRole('button', { name: /Tarifas/ }));
    await usuario.click(await screen.findByRole('button', { name: /Nueva tarifa/ }));

    const formulario = within(screen.getByRole('form', { name: 'Nueva tarifa' }));
    await usuario.type(formulario.getByLabelText('Monto'), '15.75');
    const desde = formulario.getByLabelText('Vigente desde');
    await usuario.clear(desde);
    await usuario.type(desde, '2026-12-01');
    await usuario.type(formulario.getByLabelText(/Referencia/), 'Adenda ficticia 2');
    await usuario.click(formulario.getByRole('button', { name: 'Registrar tarifa' }));

    expect(await screen.findByText('Tarifa registrada')).toBeInTheDocument();
    expect(cuerpo).toEqual({
      monto: '15.75',
      moneda: 'USD',
      vigenteDesde: '2026-12-01',
      referencia: 'Adenda ficticia 2',
    });
  });

  it('el import valida primero (simulación) y muestra los errores por fila', async () => {
    const usuario = userEvent.setup();
    const simulacion = abrir(
      { ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' },
      {
        'POST /partidas/importar': {
          status: 201,
          cuerpo: {
            filas: 2,
            nuevas: 1,
            existentes: 0,
            errores: [{ fila: 3, columna: 'Tarifa', mensaje: 'Indica un número' }],
            simulado: true,
            cargado: false,
          },
        },
      },
    );

    await usuario.click(await screen.findByRole('tab', { name: 'Partidas y tarifas' }));
    await usuario.click(await screen.findByRole('button', { name: /Importar/ }));
    const dialogo = within(await screen.findByRole('dialog'));
    const archivo = new File(['x'], 'partidas.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    await usuario.upload(dialogo.getByLabelText('Archivo Excel (.xlsx)'), archivo);
    await usuario.click(dialogo.getByRole('button', { name: 'Validar' }));

    const errores = within(await dialogo.findByRole('region', { name: 'Errores por fila' }));
    expect(errores.getByText('Indica un número')).toBeInTheDocument();
    expect(dialogo.getByRole('button', { name: 'Cargar' })).toBeDisabled();
    expect(
      simulacion.mock.calls.some(([url]) =>
        String(url).includes('/partidas/importar?simular=true'),
      ),
    ).toBe(true);
  });

  it('importa la ayuda memoria: valida, muestra errores por fila y carga al corregir', async () => {
    const usuario = userEvent.setup();
    const resultado = {
      filas: 4,
      nuevas: 1,
      existentes: 3,
      actualizadas: 1,
      sinCambios: 1,
      inactivadas: 1,
      errores: [] as { fila: number; columna: string; mensaje: string }[],
    };
    let conErrores = true;
    const simulacion = abrir(
      { ...USUARIO_DE_PRUEBA, rol: 'COORDINACION' },
      {
        'POST /actividades/ayuda-memoria/importar': ({ consulta }) => {
          const simulado = consulta.get('simular') === 'true';
          return {
            status: 201,
            cuerpo: {
              ...resultado,
              errores: conErrores
                ? [
                    {
                      fila: 3,
                      columna: 'Partida',
                      mensaje: 'No existe una partida con el código X',
                    },
                  ]
                : [],
              simulado,
              cargado: !simulado,
            },
          };
        },
      },
    );

    await usuario.click(await screen.findByRole('button', { name: /Importar ayuda memoria/ }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Importar ayuda memoria' }));
    const archivo = (nombre: string) =>
      new File(['x'], nombre, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    await usuario.upload(dialogo.getByLabelText('Archivo Excel (.xlsx)'), archivo('am.xlsx'));
    await usuario.click(dialogo.getByRole('button', { name: 'Validar' }));

    const errores = within(await dialogo.findByRole('region', { name: 'Errores por fila' }));
    expect(errores.getByText('No existe una partida con el código X')).toBeInTheDocument();
    expect(dialogo.getByText('Partidas por agregar: 1')).toBeInTheDocument();
    expect(dialogo.getByText('Partidas por quitar (se inactivan): 1')).toBeInTheDocument();
    expect(dialogo.getByRole('button', { name: 'Cargar' })).toBeDisabled();

    // Con el archivo corregido, la validación pasa y se puede cargar.
    conErrores = false;
    await usuario.upload(dialogo.getByLabelText('Archivo Excel (.xlsx)'), archivo('am-2.xlsx'));
    await usuario.click(dialogo.getByRole('button', { name: 'Validar' }));
    const cargar = dialogo.getByRole('button', { name: 'Cargar' });
    await waitFor(() => expect(cargar).toBeEnabled());
    await usuario.click(cargar);

    expect(await screen.findByText(/Ayuda memoria importada: 1 agregadas/)).toBeInTheDocument();
    expect(dialogo.getByText('Importación realizada')).toBeInTheDocument();
    expect(dialogo.getByText('Partidas actualizadas: 1')).toBeInTheDocument();
    const rutas = simulacion.mock.calls.map(([url]) => String(url));
    expect(
      rutas.filter((url) => url.includes('/ayuda-memoria/importar?simular=true')),
    ).toHaveLength(2);
    expect(rutas.some((url) => url.includes('/ayuda-memoria/importar?simular=false'))).toBe(true);
  });

  it('un analista no ve «Importar ayuda memoria»', async () => {
    abrir();
    expect(await screen.findByRole('table', { name: /Actividades/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Importar ayuda memoria/ }),
    ).not.toBeInTheDocument();
  });

  it('lista los perfiles de mano de obra y permite crearlos a Gerencia', async () => {
    let cuerpo: unknown;
    const usuario = userEvent.setup();
    abrir(
      { ...USUARIO_DE_PRUEBA, rol: 'GERENCIA' },
      {
        'POST /perfiles-mano-obra': ({ cuerpo: recibido }) => {
          cuerpo = recibido;
          return { status: 201, cuerpo: { ...PERFIL, id: 4 } };
        },
      },
    );

    await usuario.click(await screen.findByRole('tab', { name: 'Perfiles de mano de obra' }));
    expect(await screen.findByText('Técnico ficticio')).toBeInTheDocument();
    expect(screen.getByText('PEN 25.50')).toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: /Nuevo perfil/ }));
    const dialogo = within(
      await screen.findByRole('region', { name: 'Nuevo perfil de mano de obra' }),
    );
    await usuario.type(dialogo.getByLabelText('Código'), 'ayu');
    await usuario.type(dialogo.getByLabelText('Nombre'), 'Ayudante ficticio');
    await usuario.type(dialogo.getByLabelText('Costo unitario'), '18.5');
    await usuario.click(dialogo.getByRole('button', { name: 'Crear perfil' }));

    expect(await screen.findByText('Perfil creado')).toBeInTheDocument();
    expect(cuerpo).toEqual({
      codigo: 'AYU',
      nombre: 'Ayudante ficticio',
      tipo: 'DIRECTA',
      unidad: 'H-H',
      costo: '18.5',
      moneda: 'PEN',
    });
  });
});
