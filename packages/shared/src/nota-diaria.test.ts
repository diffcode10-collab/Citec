import { describe, expect, it } from 'vitest';
import { armarDatosNota, lineasNotaServicio } from './nota-diaria';

// Datos ficticios.
const COMPLETA = {
  instalacion: {
    numero: '60000001',
    razonSocial: 'Cliente Ficticio S.A.',
    direccion: 'Av. Ficticia 123',
    distrito: 'Distrito',
    provincia: 'Provincia',
    departamento: 'Departamento',
    enlaceMapa: 'https://maps.example/abc',
    latitud: '-12.1',
    longitud: '-77.0',
    contactoNombre: 'Persona Ficticia',
    contactoTelefono: '900 000 001',
    contactoCorreo: 'contacto@example.com',
  },
  solgas: { nombreInstalacion: 'AGRICOLA FICTICIA S.A.', direccionOsinergmin: 'Otra dirección' },
  tanque: { serie: 'T1234567', capacidadGal: '1000.00' },
  actividad: 'Cambio de válvulas',
  indicaciones: ' Trasiego entre tanques ',
};

describe('nota diaria (REQ-086)', () => {
  it('arma las líneas con los datos de la instalación, la separación y el servicio', () => {
    expect(lineasNotaServicio(armarDatosNota(COMPLETA))).toEqual([
      'N° Instalación: 60000001',
      'Nombre de Instalación: AGRICOLA FICTICIA S.A.',
      'Dirección: Av. Ficticia 123',
      'Maps: https://maps.example/abc',
      'Ubigeo: Distrito - Provincia - Departamento',
      'Contacto: Persona Ficticia - 900 000 001 / contacto@example.com',
      'Serie: T1234567 - 1000',
      '---',
      'Servicio: Cambio de válvulas',
      'Comentario: Trasiego entre tanques',
    ]);
  });

  it('lo que falta en el maestro sale de los datos de Solgas', () => {
    const datos = armarDatosNota({
      instalacion: { numero: '60000002', razonSocial: 'Cliente Ficticio S.A.' },
      solgas: {
        direccionOsinergmin: 'Carretera Ficticia km 1',
        distritoOsinergmin: 'D',
        provinciaOsinergmin: 'P',
        departamentoOsinergmin: 'R',
        latitud: -12.5,
        longitud: -76.5,
      },
      actividad: 'Mantenimiento',
    });
    expect(datos.nombreInstalacion).toBe('Cliente Ficticio S.A.');
    expect(datos.direccion).toBe('Carretera Ficticia km 1');
    expect(datos.ubigeo).toBe('D - P - R');
    expect(datos.mapa).toBe('https://www.google.com/maps?q=-12.5,-76.5');
  });

  it('omite los datos que no existen: no deja etiquetas vacías', () => {
    const lineas = lineasNotaServicio(
      armarDatosNota({
        instalacion: { numero: '60000003', razonSocial: 'Cliente Ficticio S.A.', direccion: ' ' },
        solgas: null,
        tanque: null,
        actividad: 'Mantenimiento',
        indicaciones: null,
      }),
    );
    expect(lineas).toEqual([
      'N° Instalación: 60000003',
      'Nombre de Instalación: Cliente Ficticio S.A.',
      '---',
      'Servicio: Mantenimiento',
    ]);
  });

  it('el contacto se arma con lo que haya', () => {
    const contacto = (instalacion: Record<string, string>) =>
      armarDatosNota({
        instalacion: { numero: '1', razonSocial: 'X', ...instalacion },
        actividad: 'M',
      }).contacto;
    expect(contacto({ contactoNombre: 'Ana' })).toBe('Ana');
    expect(contacto({ contactoTelefono: '900 000 001' })).toBe('900 000 001');
    expect(contacto({ contactoNombre: 'Ana', contactoCorreo: 'a@example.com' })).toBe(
      'Ana - a@example.com',
    );
    expect(contacto({})).toBeNull();
  });
});
