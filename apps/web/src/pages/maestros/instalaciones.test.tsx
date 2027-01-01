import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { crearQueryClient } from '@/lib/query';
import { crearRouter } from '@/router';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';

// Datos ficticios.
const INSTALACION = {
  id: 7,
  numero: 'INS-0007',
  razonSocial: 'Cliente Ficticio S.A.',
  tipoId: null,
  baseId: 2,
  direccion: null,
  distrito: null,
  provincia: null,
  departamento: null,
  ubigeo: null,
  latitud: '-12.0500000',
  longitud: '-77.0500000',
  ubicacionSolgas: { latitud: '-12.0500000', longitud: '-77.0500000' },
  enlaceMapa: null,
  zonaMovilizacion: null,
  contactoNombre: null,
  contactoTelefono: null,
  contactoCorreo: null,
  requisitosAcceso: null,
  observaciones: null,
  activo: true,
  tipo: null,
  base: { id: 2, codigo: 'CTL', nombre: 'Lima' },
  tanquesActivos: 0,
};

const OTRA = { ...INSTALACION, id: 8, numero: 'INS-0008', razonSocial: 'Otro Ficticio S.A.' };

function abrir(instalacion: typeof INSTALACION) {
  const busquedas: (string | null)[] = [];
  simularApi({
    'POST /auth/refresh': {
      status: 200,
      cuerpo: { accessToken: 'token', usuario: USUARIO_DE_PRUEBA },
    },
    'GET /bases': { status: 200, cuerpo: [INSTALACION.base] },
    'GET /catalogos/TIPO_INSTALACION': { status: 200, cuerpo: [] },
    'GET /catalogos/TIPO_TANQUE': { status: 200, cuerpo: [] },
    'GET /instalaciones': ({ consulta }) => {
      const q = consulta.get('q');
      busquedas.push(q);
      const datos = [instalacion, OTRA].filter((i) => !q || i.numero.includes(q));
      return { status: 200, cuerpo: { total: datos.length, pagina: 1, porPagina: 25, datos } };
    },
  });
  const router = crearRouter({
    history: createMemoryHistory({ initialEntries: ['/maestros/instalaciones'] }),
  });
  render(<App router={router} queryClient={crearQueryClient()} />);
  return busquedas;
}

describe('Ubicación por revisar en Instalaciones (REQ-132)', () => {
  it('avisa al salir del campo y deja de avisar al corregirlo', async () => {
    const persona = userEvent.setup();
    abrir(INSTALACION);
    expect(await screen.findByText('Cliente Ficticio S.A.')).toBeInTheDocument();
    expect(screen.queryByText('Ubicación por revisar')).not.toBeInTheDocument();

    await persona.click(screen.getAllByRole('button', { name: 'Editar' })[0]!);
    const dialogo = within(await screen.findByRole('region', { name: 'Editar instalación' }));
    const latitud = dialogo.getByLabelText('Latitud');
    await persona.clear(latitud);
    await persona.type(latitud, '12.05');
    expect(dialogo.queryByText(/signo menos/)).not.toBeInTheDocument();
    await persona.tab();
    expect(dialogo.getByText(/falta el signo menos en la latitud/)).toBeInTheDocument();

    await persona.clear(latitud);
    await persona.type(latitud, '-12.05');
    await persona.tab();
    expect(dialogo.queryByText(/signo menos/)).not.toBeInTheDocument();
  });

  it('marca en la lista la que está lejos de la de Solgas', async () => {
    abrir({ ...INSTALACION, latitud: '-13.0500000' });
    expect(await screen.findByText('Ubicación por revisar')).toBeInTheDocument();
  });
});

describe('Búsqueda de instalaciones (REQ-133)', () => {
  it('filtra mientras se escribe y al borrar vuelven todas', async () => {
    const persona = userEvent.setup();
    const busquedas = abrir(INSTALACION);
    expect(await screen.findByText('2 instalaciones')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Limpiar' })).not.toBeInTheDocument();

    const buscar = screen.getByRole('searchbox', { name: 'Buscar' });
    await persona.type(buscar, '0008');
    expect(await screen.findByText('1 instalación')).toBeInTheDocument();
    expect(screen.queryByText('INS-0007')).not.toBeInTheDocument();
    // Una sola consulta por pausa, no una por letra.
    expect(busquedas).toEqual([null, '0008']);

    await persona.clear(buscar);
    expect(await screen.findByText('2 instalaciones')).toBeInTheDocument();

    await persona.type(buscar, '0007');
    expect(await screen.findByText('1 instalación')).toBeInTheDocument();
    await persona.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(await screen.findByText('2 instalaciones')).toBeInTheDocument();
    expect(buscar).toHaveValue('');
  });
});
