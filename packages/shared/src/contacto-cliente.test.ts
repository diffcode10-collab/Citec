import { describe, expect, it } from 'vitest';
import {
  celularParaWhatsapp,
  enlaceWhatsapp,
  marcaCoordinado,
  mensajeCita,
  mensajeEstadoCliente,
  separarContacto,
} from './contacto-cliente';

describe('contacto con el cliente (REQ-117)', () => {
  it('toma el primer celular del texto y le pone el 51', () => {
    expect(celularParaWhatsapp('900 000 001')).toBe('51900000001');
    expect(celularParaWhatsapp('+51 900-000-001')).toBe('51900000001');
    expect(celularParaWhatsapp('(01) 555 0000 / 900000002')).toBe('51900000002');
    expect(celularParaWhatsapp('900000003 y 900000004')).toBe('51900000003');
    expect(celularParaWhatsapp('01 555 0000')).toBeNull();
    expect(celularParaWhatsapp(null)).toBeNull();
  });

  it('separa el teléfono y el correo escritos junto al nombre (REQ-129)', () => {
    const separar = (nombre: string, telefono = '', correo = '') =>
      Object.values(separarContacto({ nombre, telefono, correo }));
    const separado = ['Ana Demo', '900000001', 'ana_1@cliente.test'];
    expect(separar('Ana Demo - 900000001 / ana_1@cliente.test')).toEqual(separado);
    expect(separar('Ana Demo 900000001 ana_1@cliente.test')).toEqual(separado);
    expect(separar('Ana Demo Cel. 900000001, correo: ana_1@cliente.test')).toEqual(separado);
    expect(separar('Ana Demo 900000001 ana_1@cliente.test.')).toEqual(separado);
    expect(separar('Ana Demo - 900 000 001')).toEqual(['Ana Demo', '900 000 001', '']);
    expect(separar('Ana Demo 900000001 / 01 555 0000')).toEqual([
      'Ana Demo',
      '900000001 / 01 555 0000',
      '',
    ]);
    // Lo que ya está en su campo solo se quita del nombre.
    expect(separar('Ana Demo 900000001', '+51 900 000 001')).toEqual([
      'Ana Demo',
      '+51 900 000 001',
      '',
    ]);
    // Con otro dato registrado, o sin nada que separar, no cambia.
    for (const nombre of ['Ana Demo 900000001', 'Ana Demo ana@cliente.test']) {
      expect(separar(nombre, '900000002', 'otra@cliente.test')).toEqual([
        nombre,
        '900000002',
        'otra@cliente.test',
      ]);
    }
    expect(separar('Ana Demo (Administración)')).toEqual(['Ana Demo (Administración)', '', '']);
    expect(separar('Ana Demo DNI 40000001')).toEqual(['Ana Demo DNI 40000001', '', '']);
    expect(separar('Ana ana900000001@cliente.test', '', 'otra@cliente.test')[1]).toBe('');
  });

  it('arma el enlace con el mensaje codificado', () => {
    expect(enlaceWhatsapp('51900000001', '¿Confirma?\nA&B')).toBe(
      'https://wa.me/51900000001?text=%C2%BFConfirma%3F%0AA%26B',
    );
  });

  it('propone el mensaje según haya fecha, varios días o requisitos', () => {
    const base = {
      razonSocial: 'Cliente Ficticio',
      actividad: 'Mantenimiento preventivo',
      dias: ['2026-12-29', '2026-12-30'],
      horaInicio: '08:00',
      requisitosAcceso: 'SCTR y casco.',
    };
    const mensaje = mensajeCita(base);
    expect(mensaje).toContain('para el martes 29 de diciembre, desde las 08:00.');
    expect(mensaje).toContain('El trabajo toma 2 días.');
    expect(mensaje).toContain('Para el ingreso tenemos registrado: SCTR y casco.');
    const sinFecha = mensajeCita({ ...base, dias: [], requisitosAcceso: null });
    expect(sinFecha).toContain('¿Qué día y a qué hora podemos ir?');
    expect(sinFecha).not.toContain('ingreso');
  });

  it('solo confirmar o pedir otra fecha cambia la marca', () => {
    expect(marcaCoordinado('CONFIRMA')).toBe(true);
    expect(marcaCoordinado('PIDE_OTRA_FECHA')).toBe(false);
    expect(marcaCoordinado('SIN_RESPUESTA')).toBeNull();
  });
});

describe('avisos de estado al cliente (REQ-122)', () => {
  const datos = {
    razonSocial: 'Cliente Ficticio',
    numeroInstalacion: 'INS-1',
    actividad: 'Mantenimiento',
    dias: ['2027-01-05', '2027-01-06'],
    horaInicio: '08:00',
    culminado: '2027-01-06',
  };

  it('dice la fecha en cada etapa', () => {
    expect(mensajeEstadoCliente('PROGRAMADO', datos).parrafos[1]).toMatch(
      /para el martes.*5 de enero.*desde las 08:00\. El trabajo toma 2 días\./,
    );
    expect(mensajeEstadoCliente('REPROGRAMADO', datos).parrafos[1]).toContain('La nueva fecha es');
    expect(mensajeEstadoCliente('EJECUTADO', datos).parrafos[1]).toMatch(
      /el miércoles.*6 de enero/,
    );
    expect(mensajeEstadoCliente('CANCELADO', datos).asunto).toBe('Su servicio fue cancelado');
  });
});
