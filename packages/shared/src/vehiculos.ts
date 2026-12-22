/**
 * Vehículos de las cuadrillas (REQ-083, fuera del contrato): placa, vencimientos del SOAT y de la
 * revisión técnica, y mantenimiento por kilometraje. Código puro, sin base de datos ni reloj.
 */

/** Placa de rodaje: 6 o 7 letras y números, con o sin guion («ABC-123», «A1B-234»). */
export const REGEX_PLACA = /^[A-Z0-9]{2,4}-?[A-Z0-9]{3,4}$/;

/** Mayúsculas y sin espacios, como se guarda. */
export function normalizarPlaca(texto: string): string {
  return texto.replace(/\s+/g, '').toUpperCase();
}

/** Mensaje si la placa no es válida, o `null`. */
export function errorPlaca(texto: string): string | null {
  const placa = normalizarPlaca(texto);
  if (placa === '') return 'Indica la placa';
  const largo = placa.replace('-', '').length;
  if (!REGEX_PLACA.test(placa) || largo < 6 || largo > 7) {
    return 'La placa lleva 6 o 7 letras y números (por ejemplo, ABC-123)';
  }
  return null;
}

/** Año de fabricación más antiguo que se acepta (evita errores de captura). */
export const ANIO_VEHICULO_MIN = 1980;

export type NivelVehiculo = 'VENCIDO' | 'PROXIMO' | 'AL_DIA' | 'SIN_DATO';

export interface EstadoMantenimiento {
  nivel: NivelVehiculo;
  /** Odómetro en que toca el siguiente mantenimiento. */
  proximoKm: number | null;
  /** Kilómetros que faltan (negativo: ya se pasó). */
  faltanKm: number | null;
}

/**
 * Mantenimiento por kilometraje: toca cada `frecuenciaKm` desde el odómetro del último
 * mantenimiento. «Próximo» cuando faltan `avisoKm` o menos; «vencido» al llegar o pasarse. Sin
 * frecuencia o sin último mantenimiento no hay cálculo.
 */
export function estadoMantenimiento(datos: {
  odometroKm: number;
  ultimoMantenimientoKm: number | null;
  frecuenciaKm: number | null;
  avisoKm: number;
}): EstadoMantenimiento {
  if (
    datos.ultimoMantenimientoKm === null ||
    datos.frecuenciaKm === null ||
    datos.frecuenciaKm <= 0
  ) {
    return { nivel: 'SIN_DATO', proximoKm: null, faltanKm: null };
  }
  const proximoKm = datos.ultimoMantenimientoKm + datos.frecuenciaKm;
  const faltanKm = proximoKm - datos.odometroKm;
  const nivel = faltanKm <= 0 ? 'VENCIDO' : faltanKm <= datos.avisoKm ? 'PROXIMO' : 'AL_DIA';
  return { nivel, proximoKm, faltanKm };
}

export interface EstadoVencimiento {
  nivel: NivelVehiculo;
  /** Días que faltan para el vencimiento (negativo: ya venció). */
  dias: number | null;
}

/**
 * Vencimiento de un documento (SOAT, revisión técnica). Fechas `AAAA-MM-DD`. El día del
 * vencimiento todavía está vigente; «próximo» cuando faltan `avisoDias` o menos.
 */
export function estadoVencimiento(
  vence: string | null,
  hoy: string,
  avisoDias: number,
): EstadoVencimiento {
  if (!vence) return { nivel: 'SIN_DATO', dias: null };
  const dia = (texto: string) => Date.parse(`${texto.slice(0, 10)}T00:00:00.000Z`);
  const dias = Math.round((dia(vence) - dia(hoy)) / 86_400_000);
  const nivel = dias < 0 ? 'VENCIDO' : dias <= avisoDias ? 'PROXIMO' : 'AL_DIA';
  return { nivel, dias };
}

export type TipoAlertaVehiculo = 'MANTENIMIENTO' | 'SOAT' | 'REVISION_TECNICA';

export interface AlertaVehiculo {
  tipo: TipoAlertaVehiculo;
  nivel: 'VENCIDO' | 'PROXIMO';
  mensaje: string;
}

export interface UmbralesVehiculo {
  /** Kilómetros antes del mantenimiento en que se empieza a avisar. */
  avisoKm: number;
  /** Días antes del vencimiento del SOAT o de la revisión técnica en que se empieza a avisar. */
  avisoDias: number;
}

const km = (valor: number) => valor.toLocaleString('es-PE');
const plural = (n: number, uno: string, varios: string) => (Math.abs(n) === 1 ? uno : varios);

function alertaDocumento(
  tipo: 'SOAT' | 'REVISION_TECNICA',
  nombre: string,
  vence: string | null,
  hoy: string,
  avisoDias: number,
): AlertaVehiculo[] {
  const estado = estadoVencimiento(vence, hoy, avisoDias);
  if (estado.dias === null || estado.nivel === 'AL_DIA' || estado.nivel === 'SIN_DATO') return [];
  if (estado.nivel === 'VENCIDO') {
    const dias = -estado.dias;
    return [
      {
        tipo,
        nivel: 'VENCIDO',
        mensaje: `${nombre} vencido hace ${dias} ${plural(dias, 'día', 'días')}`,
      },
    ];
  }
  return [
    {
      tipo,
      nivel: 'PROXIMO',
      mensaje:
        estado.dias === 0
          ? `${nombre} vence hoy`
          : `${nombre} vence en ${estado.dias} ${plural(estado.dias, 'día', 'días')}`,
    },
  ];
}

/** Alertas de un vehículo: mantenimiento por kilometraje, SOAT y revisión técnica. */
export function alertasVehiculo(
  vehiculo: {
    odometroKm: number;
    ultimoMantenimientoKm: number | null;
    frecuenciaMantenimientoKm: number | null;
    soatVence: string | null;
    revisionTecnicaVence: string | null;
  },
  hoy: string,
  umbrales: UmbralesVehiculo,
): AlertaVehiculo[] {
  const alertas: AlertaVehiculo[] = [];
  const mantenimiento = estadoMantenimiento({
    odometroKm: vehiculo.odometroKm,
    ultimoMantenimientoKm: vehiculo.ultimoMantenimientoKm,
    frecuenciaKm: vehiculo.frecuenciaMantenimientoKm,
    avisoKm: umbrales.avisoKm,
  });
  if (mantenimiento.faltanKm !== null && mantenimiento.nivel === 'VENCIDO') {
    alertas.push({
      tipo: 'MANTENIMIENTO',
      nivel: 'VENCIDO',
      mensaje:
        mantenimiento.faltanKm === 0
          ? 'Mantenimiento: le toca ahora'
          : `Mantenimiento pasado por ${km(-mantenimiento.faltanKm)} km`,
    });
  } else if (mantenimiento.faltanKm !== null && mantenimiento.nivel === 'PROXIMO') {
    alertas.push({
      tipo: 'MANTENIMIENTO',
      nivel: 'PROXIMO',
      mensaje: `Mantenimiento en ${km(mantenimiento.faltanKm)} km`,
    });
  }
  alertas.push(
    ...alertaDocumento('SOAT', 'SOAT', vehiculo.soatVence, hoy, umbrales.avisoDias),
    ...alertaDocumento(
      'REVISION_TECNICA',
      'Revisión técnica',
      vehiculo.revisionTecnicaVence,
      hoy,
      umbrales.avisoDias,
    ),
  );
  return alertas;
}

/** Mensaje si la lectura del odómetro no es válida respecto a la anterior, o `null`. */
export function errorLecturaOdometro(km: number, anteriorKm: number): string | null {
  if (!Number.isInteger(km) || km < 0) return 'El odómetro es un número entero de kilómetros';
  if (km < anteriorKm) {
    return `El odómetro no puede ser menor que el anterior (${anteriorKm.toLocaleString('es-PE')} km)`;
  }
  return null;
}
