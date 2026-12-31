import { describe, expect, it } from 'vitest';
import { nombreAccion, nombreEntidad, textoLegible } from './bitacora';

describe('Nombres de la bitácora', () => {
  it('traduce entidades y acciones conocidas', () => {
    expect(nombreEntidad('VersionValorizacion')).toBe('Versión de valorización');
    expect(nombreEntidad('CatalogoItem')).toBe('Valor de catálogo');
    expect(nombreAccion('CERRAR_PRELIMINAR')).toBe('Cierre de la prevalorización');
    expect(nombreAccion('CAMBIO_CLAVE')).toBe('Cambio de contraseña');
  });

  it('convierte en texto legible los nombres que no conoce', () => {
    expect(textoLegible('OrdenDeCompra')).toBe('Orden de compra');
    expect(textoLegible('ENVIO_MASIVO')).toBe('Envio masivo');
    expect(nombreEntidad('NuevaEntidad')).toBe('Nueva entidad');
    expect(nombreAccion('ACCION_NUEVA')).toBe('Accion nueva');
  });
});
