import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { crearQueryClient } from '@/lib/query';
import { simularApi } from '@/test/api-simulada';
import { SeccionReglasGrua } from '../maestros/reglas-grua';
import { GruaDelServicioSeccion } from './grua';
import type { ServicioDetalle } from './servicio-comun';

// Valores ficticios.
const COTIZACION = {
  id: 1,
  proveedor: 'Grúas Ficticias',
  moneda: 'PEN',
  precioHora: '200',
  horasMinimas: '4',
  movilizacion: '0',
  certOperatividad: true,
  operadorCertificado: true,
  riggerCertificado: true,
  planIzaje: true,
  soat: true,
  poliza: false,
  observaciones: null,
  elegidaEn: null,
  motivoEleccion: null,
  elegidaPor: null,
  anuladoEn: null,
  motivoAnulacion: null,
  comparacion: {
    horasCobradas: '6',
    total: '1200',
    totalUsd: '320',
    faltan: ['Póliza vigente'],
    masEconomica: true,
    masEconomicaCompleta: false,
  },
};
const GRUA = {
  pedida: null,
  contratacion: null,
  necesidad: 'SI',
  segunRegla: 'SI',
  corregida: false,
  motivo: null,
  horas: '6',
  horasIndicadas: false,
  tipoCambio: '3.75',
  cotizaciones: [COTIZACION],
};

function montar(grua: object = GRUA, operar = true, contratar = false) {
  const enviados: { ruta: string; cuerpo: unknown }[] = [];
  const anotar =
    (ruta: string) =>
    ({ cuerpo }: { cuerpo: unknown }) => {
      enviados.push({ ruta, cuerpo });
      return { status: 200, cuerpo: grua };
    };
  simularApi({
    'GET /servicios/10/grua': { status: 200, cuerpo: grua },
    'PUT /servicios/10/grua': anotar('marca'),
    'PUT /servicios/10/grua/horas': anotar('horas'),
    'PUT /servicios/10/grua/contratacion': anotar('contratacion'),
    'POST /servicios/10/grua/cotizaciones': anotar('cotizar'),
    'POST /servicios/10/grua/cotizaciones/1/elegir': anotar('elegir'),
  });
  render(
    <QueryClientProvider client={crearQueryClient()}>
      <GruaDelServicioSeccion
        servicio={{ id: 10, anuladoEn: null } as unknown as ServicioDetalle}
        operar={operar}
        contratar={contratar}
      />
    </QueryClientProvider>,
  );
  return enviados;
}

describe('Grúa del servicio (REQ-118)', () => {
  it('muestra el cuadro y registra la elegida con su motivo', async () => {
    const enviados = montar();
    const user = userEvent.setup();
    const fila = within(
      (await screen.findByRole('rowheader', { name: /Grúas Ficticias/ })).closest('tr')!,
    );
    expect(fila.getByText('Más económica')).toBeInTheDocument();
    expect(fila.getByText('Faltan: póliza vigente')).toBeInTheDocument();
    await user.click(fila.getByRole('button', { name: 'Elegir a Grúas Ficticias' }));
    const dialogo = within(await screen.findByRole('dialog'));
    await user.type(dialogo.getByLabelText('Motivo'), 'Es la más barata');
    await user.click(dialogo.getByRole('button', { name: 'Elegir' }));
    await vi.waitFor(() =>
      expect(enviados).toEqual([{ ruta: 'elegir', cuerpo: { motivo: 'Es la más barata' } }]),
    );
  });

  it('corrige la marca con motivo y cambia las horas', async () => {
    const enviados = montar();
    const user = userEvent.setup();
    const horas = await screen.findByLabelText('Horas del trabajo con grúa');
    await user.clear(horas);
    await user.type(horas, '8');
    await user.click(screen.getByRole('button', { name: 'Calcular' }));
    await vi.waitFor(() => expect(enviados).toEqual([{ ruta: 'horas', cuerpo: { horas: '8' } }]));
    await user.click(screen.getByRole('button', { name: 'No necesita' }));
    const dialogo = within(await screen.findByRole('dialog'));
    await user.type(dialogo.getByLabelText('Motivo'), 'Se hace con tecle');
    await user.click(dialogo.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() =>
      expect(enviados[1]).toEqual({
        ruta: 'marca',
        cuerpo: { necesita: false, motivo: 'Se hace con tecle' },
      }),
    );
  });

  it('registra una cotización', async () => {
    const enviados = montar();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Cotización' }));
    const dialogo = within(await screen.findByRole('dialog'));
    await user.type(dialogo.getByLabelText('Proveedor'), 'Izajes Ficticios');
    await user.click(dialogo.getByRole('button', { name: 'Registrar' }));
    expect(await dialogo.findByText('Un número mayor que cero')).toBeInTheDocument();
    await user.type(dialogo.getByLabelText('Precio por hora'), '180');
    await user.click(dialogo.getByLabelText('SOAT vigente'));
    await user.click(dialogo.getByRole('button', { name: 'Registrar' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]!.cuerpo).toMatchObject({
      proveedor: 'Izajes Ficticios',
      moneda: 'PEN',
      precioHora: '180',
      horasMinimas: '0',
      soat: true,
      poliza: false,
    });
  });

  it('REQ-147: la grúa que pide la ficha se marca como contratada y se puede deshacer', async () => {
    const user = userEvent.setup();
    const pedida = { descripciones: ['Alquiler de grúa ficticia'], detalle: 'Turno noche' };
    const enviados = montar(
      { ...GRUA, pedida, cotizaciones: [{ ...COTIZACION, elegidaEn: '2026-12-30T00:00:00Z' }] },
      true,
      true,
    );
    expect(await screen.findByText('Por contratar')).toBeInTheDocument();
    expect(screen.getByText('Turno noche')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Marcar como contratada' }));
    const dialogo = within(await screen.findByRole('dialog'));
    // Propone el proveedor de la cotización elegida.
    expect(dialogo.getByLabelText('Proveedor (opcional)')).toHaveValue('Grúas Ficticias');
    await user.click(dialogo.getByRole('button', { name: 'Marcar como contratada' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toEqual({
      ruta: 'contratacion',
      cuerpo: { contratada: true, proveedor: 'Grúas Ficticias', nota: null },
    });
  });

  it('REQ-147: muestra quién la contrató y pide motivo para quitar la marca', async () => {
    const user = userEvent.setup();
    const enviados = montar(
      {
        ...GRUA,
        contratacion: {
          en: '2026-12-30T15:00:00.000Z',
          por: { id: 1, nombre: 'Gerente Demo' },
          proveedor: 'Grúas Uno',
          nota: null,
        },
      },
      true,
      true,
    );
    expect(await screen.findByText('Contratada con Grúas Uno')).toBeInTheDocument();
    expect(screen.getByText(/Gerente Demo/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Quitar marca' }));
    await user.type(screen.getByRole('textbox', { name: /Motivo/ }), 'El proveedor canceló');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]!.cuerpo).toEqual({ contratada: false, nota: 'El proveedor canceló' });
  });

  it('sin permiso solo consulta', async () => {
    montar(GRUA, false);
    expect(await screen.findByText('Grúas Ficticias')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('Reglas de grúa (REQ-118)', () => {
  it('lista la regla en palabras y crea una por capacidad', async () => {
    let enviado: unknown;
    simularApi({
      'GET /reglas-grua': {
        status: 200,
        cuerpo: [
          {
            id: 1,
            actividadId: 7,
            tipoTanqueId: null,
            capacidadMinGal: '500',
            capacidadMaxGal: null,
            activo: true,
            actividad: { id: 7, codigo: 'ROT', nombre: 'Rotación' },
            tipoTanque: null,
          },
        ],
      },
      'GET /actividades': { status: 200, cuerpo: [{ id: 7, codigo: 'ROT', nombre: 'Rotación' }] },
      'GET /catalogos/TIPO_TANQUE': { status: 200, cuerpo: [] },
      'POST /reglas-grua': ({ cuerpo }) => {
        enviado = cuerpo;
        return { status: 201, cuerpo: {} };
      },
    });
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={crearQueryClient()}>
        <SeccionReglasGrua admin />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText('Rotación · cualquier tipo de tanque · desde 500 gal'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Nueva regla' }));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(
      await screen.findByText('Indica la actividad, el tipo de tanque o la capacidad'),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Capacidad mín (gal)'), '1000');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() =>
      expect(enviado).toEqual({
        actividadId: null,
        tipoTanqueId: null,
        capacidadMinGal: '1000',
        capacidadMaxGal: null,
      }),
    );
  });
});
