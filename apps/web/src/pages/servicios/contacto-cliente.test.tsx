import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { crearQueryClient } from '@/lib/query';
import { simularApi } from '@/test/api-simulada';
import { AntesDeProgramar, ContactoConCliente } from './contacto-cliente';
import type { ServicioDetalle } from './servicio-comun';

// Valores ficticios.
const DATOS = {
  nombre: 'Contacto Ficticio',
  telefono: '900 000 001',
  celular: '51900000001' as string | null,
  correo: 'contacto@cliente.test',
  requisitosAcceso: 'SCTR y casco',
  proximoDia: '2026-12-30',
  mensaje: 'Buen día. ¿Nos confirma la visita?',
  correoNoDisponible: null as string | null,
  contactos: [] as object[],
};
const CONFIRMADO = {
  id: 1,
  fecha: '2026-12-27T15:00:00.000Z',
  medio: 'LLAMADA',
  resultado: 'CONFIRMA',
  comentario: null,
  fechaCita: '2026-12-29',
  registradoPor: { id: 1, nombre: 'Ana Lista Demo' },
};

function abrir(datos: Partial<typeof DATOS> = {}, operar = true, estado = 'PROGRAMADO') {
  const enviados: { ruta: string; cuerpo: unknown }[] = [];
  simularApi({
    'GET /servicios/10/contactos': { status: 200, cuerpo: { ...DATOS, ...datos } },
    'PATCH /instalaciones/7': ({ cuerpo }) => {
      enviados.push({ ruta: 'editar', cuerpo });
      return { status: 200, cuerpo: {} };
    },
    'POST /servicios/10/contactos': ({ cuerpo }) => {
      enviados.push({ ruta: 'registrar', cuerpo });
      return { status: 201, cuerpo: CONFIRMADO };
    },
    'POST /servicios/10/contactos/correo': ({ cuerpo }) => {
      enviados.push({ ruta: 'correo', cuerpo });
      return { status: 201, cuerpo: CONFIRMADO };
    },
  });
  const servicio = {
    id: 10,
    estado,
    anuladoEn: null,
    instalacion: { id: 7, numero: '60000001' },
  } as unknown as ServicioDetalle;
  render(
    <QueryClientProvider client={crearQueryClient()}>
      <AntesDeProgramar servicioId={10} />
      <ContactoConCliente servicio={servicio} operar={operar} />
    </QueryClientProvider>,
  );
  return enviados;
}

describe('Contacto con el cliente (REQ-117)', () => {
  it('registra la confirmación con el día programado', async () => {
    const enviados = abrir();
    const user = userEvent.setup();
    expect(await screen.findByText('Requisitos de acceso:')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Registrar contacto' }));
    const dialogo = within(await screen.findByRole('dialog'));
    await user.click(dialogo.getByRole('button', { name: 'Registrar' }));
    expect(await dialogo.findByText('Elige el resultado', { selector: 'p' })).toBeInTheDocument();
    await user.click(dialogo.getByRole('combobox', { name: 'Resultado' }));
    await user.click(await screen.findByRole('option', { name: 'Confirma la cita' }));
    expect(await dialogo.findByLabelText('Día confirmado')).toHaveValue('2026-12-30');
    await user.click(dialogo.getByRole('button', { name: 'Registrar' }));
    await vi.waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]!.cuerpo).toMatchObject({
      medio: 'LLAMADA',
      resultado: 'CONFIRMA',
      fechaCita: '2026-12-30',
    });
  });

  it('abre WhatsApp con el mensaje y luego pide registrar el envío', async () => {
    const abrirVentana = vi.fn();
    vi.stubGlobal('open', abrirVentana);
    const enviados = abrir();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'WhatsApp' }));
    await user.click(await screen.findByRole('button', { name: 'Abrir WhatsApp' }));
    expect(abrirVentana.mock.calls[0]![0]).toBe(
      `https://wa.me/51900000001?text=${encodeURIComponent(DATOS.mensaje)}`,
    );
    expect(await screen.findByRole('dialog', { name: 'Registrar contacto' })).toBeInTheDocument();
    // Abrirlo no es enviarlo: nada se registra solo.
    expect(enviados).toEqual([]);
  });

  it('envía el correo con el mensaje editado', async () => {
    const enviados = abrir();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Correo' }));
    const mensaje = await screen.findByLabelText('Mensaje');
    await user.clear(mensaje);
    await user.click(screen.getByRole('button', { name: 'Enviar correo' }));
    expect(mensaje).toHaveAttribute('aria-invalid', 'true');
    await user.type(mensaje, 'Mensaje escrito a mano');
    await user.click(screen.getByRole('button', { name: 'Enviar correo' }));
    await vi.waitFor(() =>
      expect(enviados).toEqual([{ ruta: 'correo', cuerpo: { mensaje: 'Mensaje escrito a mano' } }]),
    );
  });

  it('avisa si la cita confirmada ya no es la fecha programada', async () => {
    abrir({ contactos: [CONFIRMADO] });
    expect(await screen.findByText(/Vuelve a confirmar la cita/)).toBeInTheDocument();
    expect(screen.getByText('Confirma la cita del 29/12/2026')).toBeInTheDocument();
  });

  it('dice qué falta para escribirle y no deja registrar en un servicio cerrado', async () => {
    abrir({ celular: null, correoNoDisponible: 'Falta configurar el servidor de correo' });
    expect(await screen.findByRole('button', { name: 'WhatsApp' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Correo' })).toBeDisabled();
    expect(screen.getByText(/WhatsApp necesita un celular/)).toBeInTheDocument();
  });

  it('en un servicio ejecutado solo muestra lo registrado', async () => {
    abrir({ contactos: [CONFIRMADO] }, true, 'EJECUTADO');
    expect(await screen.findByText('Confirma la cita del 29/12/2026')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar contacto' })).not.toBeInTheDocument();
    // El dato es de la instalación: se corrige aunque el servicio esté cerrado.
    expect(screen.getByRole('button', { name: 'Editar contacto' })).toBeInTheDocument();
  });

  it('propone separado lo que vino junto y guarda solo lo que cambió (REQ-129)', async () => {
    const enviados = abrir({
      nombre: 'Contacto Ficticio - 900000001 / contacto@cliente.test',
      telefono: null as unknown as string,
      correo: null as unknown as string,
      celular: null,
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Editar contacto' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Editar contacto' }));
    expect(dialogo.getByText(/se separaron en sus campos/)).toBeInTheDocument();
    expect(dialogo.getByLabelText('Contacto')).toHaveValue('Contacto Ficticio');
    expect(dialogo.getByLabelText('Teléfono')).toHaveValue('900000001');
    const correo = dialogo.getByLabelText('Correo');
    expect(correo).toHaveValue('contacto@cliente.test');
    await user.clear(correo);
    await user.type(correo, 'sin-arroba');
    await user.click(dialogo.getByRole('button', { name: 'Guardar' }));
    expect(await dialogo.findByText('El correo no es válido')).toBeInTheDocument();
    expect(enviados).toEqual([]);
    await user.clear(correo);
    await user.type(correo, 'nuevo@cliente.test');
    await user.click(dialogo.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() =>
      expect(enviados).toEqual([
        {
          ruta: 'editar',
          cuerpo: {
            contactoNombre: 'Contacto Ficticio',
            contactoTelefono: '900000001',
            contactoCorreo: 'nuevo@cliente.test',
          },
        },
      ]),
    );
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('sin cambios no guarda nada y quien consulta no puede editar (REQ-129)', async () => {
    const enviados = abrir();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Editar contacto' }));
    const dialogo = within(await screen.findByRole('dialog'));
    expect(dialogo.queryByText(/se separaron en sus campos/)).not.toBeInTheDocument();
    await user.click(dialogo.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(enviados).toEqual([]);
    cleanup();
    abrir({}, false);
    expect(await screen.findByText('Contacto Ficticio')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
