import { describe, expect, it } from 'vitest';
import { simularApi, USUARIO_DE_PRUEBA } from '@/test/api-simulada';
import { api, ApiError } from './api';
import { establecerSesion, obtenerSesion } from './sesion';

describe('cliente de la API', () => {
  it('envía el token y las cookies', async () => {
    establecerSesion('token-vigente', { ...USUARIO_DE_PRUEBA, bases: ['CTL'] });
    const fetchSimulado = simularApi({
      'GET /servicios': ({ cabeceras }) => ({
        status: 200,
        cuerpo: { autorizacion: cabeceras.get('Authorization') },
      }),
    });

    const datos = await api.get<{ autorizacion: string }>('/servicios', { query: { base: 'CTL' } });

    expect(datos.autorizacion).toBe('Bearer token-vigente');
    expect(fetchSimulado).toHaveBeenCalledWith(
      '/api/servicios?base=CTL',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('una respuesta 200 sin cuerpo se entrega como null (la API devolvió «no hay dato»)', async () => {
    establecerSesion('token-vigente', { ...USUARIO_DE_PRUEBA, bases: ['CTL'] });
    simularApi({
      'GET /servicios/160/valorizacion': { status: 200 },
      'POST /auth/logout': { status: 204 },
    });

    await expect(api.get('/servicios/160/valorizacion')).resolves.toBeNull();
    await expect(api.post('/auth/logout')).resolves.toBeUndefined();
  });

  it('ante un 401 refresca el token una vez y reintenta', async () => {
    establecerSesion('token-vencido', { ...USUARIO_DE_PRUEBA, bases: ['CTL'] });
    const fetchSimulado = simularApi({
      'GET /servicios': ({ cabeceras }) =>
        cabeceras.get('Authorization') === 'Bearer token-nuevo'
          ? { status: 200, cuerpo: [{ id: 1 }] }
          : { status: 401, cuerpo: { statusCode: 401, message: 'Token vencido' } },
      'POST /auth/refresh': { status: 200, cuerpo: { accessToken: 'token-nuevo' } },
    });

    await expect(api.get('/servicios')).resolves.toEqual([{ id: 1 }]);

    expect(fetchSimulado).toHaveBeenCalledTimes(3);
    expect(obtenerSesion().token).toBe('token-nuevo');
    expect(obtenerSesion().usuario?.usuario).toBe('analista.demo');
  });

  it('si no puede refrescar, limpia la sesión', async () => {
    establecerSesion('token-vencido', { ...USUARIO_DE_PRUEBA, bases: ['CTL'] });
    simularApi({
      'GET /servicios': { status: 401, cuerpo: { statusCode: 401, message: 'Token vencido' } },
    });

    await expect(api.get('/servicios')).rejects.toMatchObject({ statusCode: 401 });

    expect(obtenerSesion()).toEqual({ token: null, usuario: null });
  });

  it('convierte los errores de la API en ApiError con su mensaje', async () => {
    simularApi({
      'POST /maestros/materiales': {
        status: 400,
        cuerpo: { statusCode: 400, message: ['El código es obligatorio', 'La unidad no existe'] },
      },
    });

    const error = await api.post('/maestros/materiales', {}).catch((causa: unknown) => causa);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      statusCode: 400,
      message: 'El código es obligatorio. La unidad no existe',
    });
  });
});
