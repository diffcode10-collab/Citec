import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Valores ficticios.
const BASE = { id: 2, codigo: 'CTL', nombre: 'Lima' };
const MATERIAL = { id: 7, codigo: 'MAT-7', descripcion: 'Válvula ficticia', unidad: 'UND' };
const OTRO = { id: 8, codigo: 'MAT-8', descripcion: 'Manguera ficticia', unidad: 'M' };

const MOVIMIENTO = {
  id: 90,
  tipo: 'SALIDA',
  cantidad: '3',
  fecha: '2026-12-20',
  referencia: 'Guía 001',
  motivo: null,
  creadoEn: '2026-12-20T15:00:00.000Z',
  anuladoEn: null,
  motivoAnulacion: null,
  material: MATERIAL,
  base: BASE,
  servicio: {
    id: 10,
    codigoActa: 'ACTA-0010',
    instalacion: { numero: '000777', razonSocial: 'Cliente Ficticio S.A.' },
  },
  registradoPor: { id: 1, nombre: 'Ana Lista Demo' },
};

function abrir(rol = 'COORDINACION', stock = '4', bases: object[] = [BASE]) {
  const enviados: { ruta: string; cuerpo: unknown }[] = [];
  simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: { ...USUARIO_DE_PRUEBA, rol } },
    },
    'GET /bases': { status: 200, cuerpo: bases },
    'GET /materiales': { status: 200, cuerpo: [MATERIAL, OTRO] },
    'GET /stock-materiales': { status: 200, cuerpo: [{ materialId: 7, stock }] },
    'GET /stock-materiales/entregas': {
      status: 200,
      cuerpo: [
        {
          id: 10,
          codigoActa: 'ACTA-0010',
          razonSocial: 'Cliente Ficticio S.A.',
          dias: ['2026-12-29'],
          estado: 'PARCIAL',
          materiales: 2,
          pendientes: 1,
          porVerificar: ['Cinta escrita a mano'],
        },
      ],
    },
    'GET /stock-materiales/servicios/10': {
      status: 200,
      cuerpo: {
        servicio: { id: 10, codigoActa: 'ACTA-0010', base: BASE },
        lineas: [
          {
            materialId: 7,
            codigo: 'MAT-7',
            descripcion: MATERIAL.descripcion,
            unidad: 'UND',
            requerido: '5',
            entregado: '3',
            pendiente: '2',
            stock,
            fechaConteo: '2026-12-01',
          },
        ],
        porVerificar: [],
        movimientos: [MOVIMIENTO],
      },
    },
    'GET /stock-materiales/movimientos': { status: 200, cuerpo: [MOVIMIENTO] },
    'POST /stock-materiales/movimientos': ({ cuerpo }) => {
      enviados.push({ ruta: 'registrar', cuerpo });
      return { status: 201, cuerpo: { movimientos: [], advertencias: [] } };
    },
    'POST /stock-materiales/movimientos/importar': ({ consulta, cuerpo }) => {
      enviados.push({ ruta: 'importar', cuerpo });
      const cargado = consulta.get('simular') === 'false';
      return {
        status: 201,
        cuerpo: {
          filas: 6,
          nuevas: 5,
          existentes: 1,
          porBase: [
            { base: 'Lima', ingresos: 2 },
            { base: 'Sur', ingresos: 3 },
          ],
          antesDelConteo: 0,
          errores: [],
          simulado: !cargado,
          cargado,
        },
      };
    },
    'POST /stock-materiales/movimientos/90/anular': ({ cuerpo }) => {
      enviados.push({ ruta: 'anular', cuerpo });
      return { status: 201, cuerpo: MOVIMIENTO };
    },
    'GET /requerimiento-materiales/pedido': {
      status: 200,
      cuerpo: {
        fechaCosto: '2026-12-28',
        lineas: [
          {
            materialId: 7,
            codigo: 'MAT-7',
            descripcion: MATERIAL.descripcion,
            unidad: 'UND',
            baseId: 2,
            base: 'CTL',
            requerido: '6',
            stock: '4',
            minimo: '3',
            pedir: '5',
            valorUsd: null,
          },
        ],
        valorUsd: '0',
        sinPrecio: 1,
        porVerificar: [],
      },
    },
  });
  const router = crearRouter({ history: createMemoryHistory({ initialEntries: ['/almacen'] }) });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return enviados;
}

describe('Almacén (REQ-116)', () => {
  it('con todas las bases, el ingreso se registra en la base de su sección (REQ-143)', async () => {
    const enviados = abrir('COORDINACION', '4', [BASE, { id: 3, codigo: 'CTS', nombre: 'Sur' }]);
    const user = userEvent.setup();
    const sur = within(await screen.findByRole('region', { name: 'Base Sur' }));
    expect(await sur.findByText('Falta 1 de 2 materiales')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: `Base ${BASE.nombre}` })).toBeInTheDocument();
    await user.click(sur.getByRole('button', { name: 'Registrar ingreso' }));
    expect(await screen.findByRole('region', { name: 'Registrar ingreso' })).toHaveTextContent(
      'Sur',
    );
    expect(enviados).toEqual([]);
  });

  it('importa los ingresos de varias bases desde un solo Excel (REQ-157)', async () => {
    const enviados = abrir('COORDINACION', '4', [BASE, { id: 3, codigo: 'CTS', nombre: 'Sur' }]);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Importar ingresos' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Importar ingresos' }));
    await user.upload(
      dialogo.getByLabelText('Archivo Excel (.xlsx)'),
      new File(['ficticio'], 'ingresos.xlsx'),
    );
    await user.click(dialogo.getByRole('button', { name: 'Validar' }));
    // Antes de guardar se ve cuánto entra en cada base y qué ya estaba.
    const estado = await dialogo.findByRole('status');
    expect(estado).toHaveTextContent('Ingresos por registrar: 5');
    expect(estado).toHaveTextContent('En Lima: 2');
    expect(estado).toHaveTextContent('En Sur: 3');
    expect(estado).toHaveTextContent('Ya registrados, no se repiten: 1');
    await user.click(dialogo.getByRole('button', { name: 'Cargar' }));
    await screen.findByText('Ingresos registrados: 5.');
    expect(enviados.map((e) => e.ruta)).toEqual(['importar', 'importar']);
  });

  it('entrega al servicio lo que le falta llevar', async () => {
    const enviados = abrir();
    const user = userEvent.setup();
    expect(await screen.findByText('Falta 1 de 2 materiales')).toBeInTheDocument();
    expect(screen.getByText('Por verificar: Cinta escrita a mano')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Entregar material a ACTA-0010' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Entregar material' }));
    // Requiere 5 y ya se llevó 3: propone 2.
    expect(await dialogo.findByLabelText('Válvula ficticia')).toHaveValue('2');
    await user.click(dialogo.getByRole('button', { name: 'Registrar salida' }));
    await screen.findByText('Salida registrada');
    expect(enviados[0]!.cuerpo).toMatchObject({
      tipo: 'SALIDA',
      servicioId: 10,
      motivo: null,
      lineas: [{ materialId: 7, cantidad: '2' }],
    });
  });

  it('pide el motivo si sale más de lo que hay', async () => {
    const enviados = abrir('COORDINACION', '1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Entregar material a ACTA-0010' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Entregar material' }));
    const cantidad = await dialogo.findByLabelText('Válvula ficticia');
    // Propone solo lo que hay.
    expect(cantidad).toHaveValue('1');
    await user.clear(cantidad);
    await user.type(cantidad, '2');
    const motivo = await dialogo.findByLabelText('Por qué sale más de lo que hay');
    await user.click(dialogo.getByRole('button', { name: 'Registrar salida' }));
    expect(motivo).toHaveAttribute('aria-invalid', 'true');
    expect(enviados).toEqual([]);
    await user.type(motivo, 'Había uno en el camión');
    await user.click(dialogo.getByRole('button', { name: 'Registrar salida' }));
    await screen.findByText('Salida registrada');
    expect(enviados[0]!.cuerpo).toMatchObject({ motivo: 'Había uno en el camión' });
  });

  it('registra un ingreso de la base con el buscador de materiales', async () => {
    const enviados = abrir();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Registrar ingreso' }));
    const dialogo = within(await screen.findByRole('region', { name: 'Registrar ingreso' }));
    await user.type(dialogo.getByLabelText('Agregar material'), 'manguera');
    await user.click(await dialogo.findByRole('option', { name: /Manguera ficticia/ }));
    await user.type(await dialogo.findByLabelText('Manguera ficticia'), '12.5');
    await user.click(dialogo.getByRole('button', { name: 'Registrar ingreso' }));
    await screen.findByText('Ingreso registrado');
    expect(enviados[0]!.cuerpo).toMatchObject({
      tipo: 'INGRESO',
      baseId: 2,
      lineas: [{ materialId: 8, cantidad: '12.5' }],
    });
  });

  it('anula un movimiento con motivo y muestra el pedido sugerido', async () => {
    const enviados = abrir();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Movimientos' }));
    await user.click(
      await screen.findByRole('button', { name: 'Anular salida de Válvula ficticia' }),
    );
    const dialogo = within(await screen.findByRole('dialog'));
    await user.type(dialogo.getByLabelText('Motivo'), 'Error de digitación');
    await user.click(dialogo.getByRole('button', { name: 'Anular' }));
    await screen.findByText('Movimiento anulado');
    expect(enviados).toEqual([{ ruta: 'anular', cuerpo: { motivo: 'Error de digitación' } }]);
    await user.click(screen.getByRole('tab', { name: 'Pedido sugerido' }));
    const tabla = within(await screen.findByRole('table'));
    expect(await tabla.findByText('Sin precio')).toBeInTheDocument();
    expect(screen.getByText(/sin contar 1 sin precio/)).toBeInTheDocument();
  });

  it('Administración consulta, pero no registra', async () => {
    abrir('ADMINISTRACION');
    expect(await screen.findByText('Falta 1 de 2 materiales')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar ingreso' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Entregar material/ })).not.toBeInTheDocument();
  });
});
