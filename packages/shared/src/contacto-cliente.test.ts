import { describe, expect, it } from 'vitest';
import {
  celularParaWhatsapp,
  enlaceWhatsapp,
  marcaCoordinado,
  mensajeCita,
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
