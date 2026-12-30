import {
  ESTADO_INICIAL_HOMOLOGACION,
  ETIQUETA_HOMOLOGACION_LISTA,
  etiquetaPrioridad,
  homologacionLista,
  NOMBRE_ESTADO_HOMOLOGACION,
  textoNumeroDia,
  textoTurno,
} from '@citec/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { EstadoHomologacion, Prioridad } from '../../generated/prisma/enums.js';
import { cantidad, dia, esc, escONada, fechaHoraLima, numero } from '../formato.js';
import { documentoHtml } from './base.js';

/** Un día programado de un servicio (REQ-057: los formatos muestran cada día). */
export interface ServicioFormato {
  id: number;
  fecha: Date;
  hora: string | null;
  horaFin: string | null;
  /** Número del día dentro del plan del servicio y total de días («2/4»). */
  numeroDia: number;
  totalDias: number;
  prioridad: Prioridad | null;
  /** Personal asignado ese día (REQ-059), con el líder primero. */
  personal: PersonaFormato[];
  duracionHoras: Prisma.Decimal | null;
  codigoActa: string;
  numeroInstalacion: string;
  razonSocial: string;
  direccion: string | null;
  distrito: string | null;
  ubigeo: string | null;
  contactoNombre: string | null;
  contactoTelefono: string | null;
  serieTanque: string | null;
  capacidadTanqueGal: Prisma.Decimal | null;
  actividad: string;
  alcance: string | null;
  indicaciones: string | null;
  requiereHomologacion: boolean;
  estadoHomologacion: EstadoHomologacion | null;
  coordinadoConCliente: boolean;
  /** REQ-113: si le alcanza el material de la base o qué le falta (solo en la diaria). */
  material?: string;
}

export interface PersonaFormato {
  nombre: string;
  cargo: string | null;
  esLider: boolean;
}

export interface CuadrillaFormato {
  id: number;
  codigo: string;
  nombre: string | null;
  placa: string | null;
  lider: string | null;
  integrantes: { nombre: string; cargo: string | null }[];
  servicios: ServicioFormato[];
}

/** FO-OP-07: los seis días (lunes a sábado) de una base. */
export interface DatosSemanal {
  base: string;
  dias: Date[];
  cuadrillas: CuadrillaFormato[];
  generadoEn: Date;
}

/** FO-OP-08: un día de una base. */
export interface DatosDiaria {
  base: string;
  fecha: Date;
  cuadrillas: CuadrillaFormato[];
  generadoEn: Date;
}

export const FO_OP_07 = 'FO-OP-07';
export const FO_OP_08 = 'FO-OP-08';

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

export const nombreDia = (fecha: Date) => `${DIAS[fecha.getUTCDay()]} ${dia(fecha).slice(0, 5)}`;

export function homologacion(s: ServicioFormato): string {
  if (!s.requiereHomologacion) return 'No';
  if (homologacionLista(s)) return ETIQUETA_HOMOLOGACION_LISTA;
  return `Sí · ${NOMBRE_ESTADO_HOMOLOGACION[s.estadoHomologacion ?? ESTADO_INICIAL_HOMOLOGACION]}`;
}

/** «Día 2/4» si el servicio dura varios días; vacío si es de un solo día. */
export const textoDia = (s: ServicioFormato) =>
  s.totalDias > 1 ? `Día ${textoNumeroDia(s.numeroDia, s.totalDias)}` : '';

/** «08:00–17:00», «08:00» o vacío. */
export const horario = (s: ServicioFormato) =>
  s.hora ? (s.horaFin ? textoTurno({ horaInicio: s.hora, horaFin: s.horaFin }) : s.hora) : null;

/** «Pérez J.» para las tarjetas angostas del formato semanal. */
const nombreCorto = (nombre: string) => {
  const partes = nombre.trim().split(/\s+/);
  if (partes.length < 2) return nombre;
  // Nombres y apellidos: con 3 o más palabras, el primer apellido es la penúltima.
  const apellido = partes.length >= 3 ? partes[partes.length - 2]! : partes[1]!;
  return `${apellido} ${partes[0]![0]}.`;
};

/** «Pérez J. (líder), Ruiz A.» del personal de un día. */
const personalCorto = (personal: PersonaFormato[]) =>
  personal.map((p) => `${nombreCorto(p.nombre)}${p.esLider ? ' (líder)' : ''}`).join(', ');

const conCargo = (p: { nombre: string; cargo: string | null }) =>
  `${p.nombre}${p.cargo ? ` (${p.cargo})` : ''}`;

/**
 * Equipo de la cuadrilla en el día (REQ-059): el personal asignado a sus servicios de ese día
 * (sin repetir). Si ningún servicio tiene personal (datos anteriores), el de la plantilla.
 */
export function equipoDelDia(c: CuadrillaFormato): { lider: string | null; integrantes: string[] } {
  const asignados = c.servicios.flatMap((s) => s.personal);
  if (asignados.length === 0) {
    return { lider: c.lider, integrantes: c.integrantes.map(conCargo) };
  }
  const lideres = [...new Set(asignados.filter((p) => p.esLider).map((p) => p.nombre))];
  const integrantes = [
    ...new Map(
      asignados
        .filter((p) => !p.esLider && !lideres.includes(p.nombre))
        .map((p) => [p.nombre, conCargo(p)]),
    ).values(),
  ];
  return { lider: lideres.length ? lideres.join(', ') : null, integrantes };
}

/** Personal de un servicio si no es todo el equipo de la cuadrilla en el día. */
function personalDistinto(s: ServicioFormato, c: CuadrillaFormato): string | null {
  const todos = new Set(c.servicios.flatMap((x) => x.personal.map((p) => p.nombre)));
  if (s.personal.length === 0 || s.personal.length === todos.size) return null;
  return s.personal.map((p) => `${p.nombre}${p.esLider ? ' (líder)' : ''}`).join(', ');
}

export const nombreCuadrilla = (c: CuadrillaFormato) =>
  `${c.codigo}${c.nombre ? ` · ${c.nombre}` : ''}`;

// ───────────────────────────── FO-OP-07 semanal ─────────────────────────────

const ESTILOS_SEMANAL = `
  .semanal th { font-size: 8px; }
  .semanal td { font-size: 7.2px; height: 40px; }
  .semanal td.cuadrilla { background: #eef2f6; font-weight: bold; width: 12%; }
  .semanal td.cuadrilla span { display: block; font-weight: normal; color: #444; margin-top: 2px; }
  .srv { border-left: 2px solid #1f3a5f; padding: 1px 3px; margin-bottom: 3px; background: #f7f9fb; }
  .srv b { color: #1f3a5f; }
  .srv .coord { color: #8a5a00; }
`;

function tarjetaSemanal(s: ServicioFormato): string {
  const prioridad = etiquetaPrioridad(s.prioridad);
  return `<div class="srv">
    <b>${escONada(horario(s))}</b> · ${esc(s.codigoActa)}${textoDia(s) ? ` · <b>${esc(textoDia(s))}</b>` : ''}${s.coordinadoConCliente ? ' <span class="coord">(coord.)</span>' : ''}${prioridad ? ` · Prioridad ${esc(prioridad)}` : ''}<br>
    ${esc(s.numeroInstalacion)} · ${esc(s.razonSocial)}<br>
    ${esc(s.actividad)} · ${escONada(s.distrito)}${s.personal.length ? `<br>Personal: ${esc(personalCorto(s.personal))}` : ''}
  </div>`;
}

/** FO-OP-07: programación semanal (lunes a sábado) por cuadrilla. */
export function htmlSemanal(datos: DatosSemanal): string {
  const claves = datos.dias.map((d) => d.getTime());
  const filas = datos.cuadrillas.map((c) => {
    const celdas = claves.map((clave) => {
      const delDia = c.servicios.filter((s) => s.fecha.getTime() === clave);
      return `<td>${delDia.map(tarjetaSemanal).join('')}</td>`;
    });
    return `<tr>
      <td class="cuadrilla">${esc(nombreCuadrilla(c))}<span>Líder: ${escONada(c.lider)}</span>${c.placa ? `<span>Unidad: ${esc(c.placa)}</span>` : ''}</td>
      ${celdas.join('')}
    </tr>`;
  });
  const total = datos.cuadrillas.reduce((suma, c) => suma + c.servicios.length, 0);
  const cuerpo = `
  <table class="semanal">
    <thead><tr><th>Cuadrilla</th>${datos.dias.map((d) => `<th>${esc(nombreDia(d))}</th>`).join('')}</tr></thead>
    <tbody>
      ${filas.length ? filas.join('\n') : `<tr><td colspan="${datos.dias.length + 1}" class="vacio">No hay cuadrillas ni servicios programados en la semana</td></tr>`}
    </tbody>
  </table>
  <p>Días de servicio programados en la semana: <strong>${esc(total)}</strong>. Generado el ${esc(fechaHoraLima(datos.generadoEn))}.</p>`;

  return documentoHtml({
    titulo: 'PROGRAMACIÓN SEMANAL DE SERVICIOS',
    subtitulo: `Base ${datos.base} · Semana del ${dia(datos.dias[0])} al ${dia(datos.dias[datos.dias.length - 1])}`,
    codigo: FO_OP_07,
    estilos: ESTILOS_SEMANAL,
    cuerpo,
  });
}

// ───────────────────────────── FO-OP-08 diaria ─────────────────────────────

const ESTILOS_DIARIA = `
  .bloque { margin-bottom: 10px; page-break-inside: auto; }
  .bloque h2 { font-size: 10px; margin: 0; padding: 4px 6px; background: #1f3a5f; color: #fff; }
  .equipo { padding: 3px 6px; background: #eef2f6; border: 0.6px solid #9aa5b1; border-top: 0; margin-bottom: 3px; }
  .diaria th { font-size: 7.5px; }
  .diaria td { font-size: 7.2px; }
`;

function filaDiaria(s: ServicioFormato, indice: number, c: CuadrillaFormato): string {
  const personal = personalDistinto(s, c);
  const contacto = [s.contactoNombre, s.contactoTelefono].filter(Boolean).join(' · ');
  const tanque = s.serieTanque
    ? `${esc(s.serieTanque)}${s.capacidadTanqueGal ? ` · ${esc(numero(s.capacidadTanqueGal))} gal` : ''}`
    : '—';
  const duracion = s.duracionHoras ? `${esc(cantidad(s.duracionHoras))} h` : '—';
  return `<tr>
    <td class="centro">${indice + 1}</td>
    <td class="centro">${escONada(horario(s))}${textoDia(s) ? `<br>${esc(textoDia(s))}` : ''}${s.coordinadoConCliente ? '<br>(coord.)' : ''}</td>
    <td class="centro">${escONada(etiquetaPrioridad(s.prioridad))} / ${duracion}</td>
    <td><strong>${esc(s.numeroInstalacion)}</strong><br>${esc(s.razonSocial)}</td>
    <td>${escONada(s.direccion)}</td>
    <td>${escONada(s.distrito)}<br>${escONada(s.ubigeo)}</td>
    <td>${escONada(contacto)}</td>
    <td>${tanque}</td>
    <td>${esc(s.actividad)}${s.alcance ? `<br>${esc(s.alcance)}` : ''}<br>${esc(s.codigoActa)}</td>
    <td>${escONada(s.indicaciones)}${personal ? `<br><strong>Personal:</strong> ${esc(personal)}` : ''}${s.material ? `<br><strong>Material:</strong> ${esc(s.material)}` : ''}</td>
    <td class="centro">${esc(homologacion(s))}</td>
  </tr>`;
}

/** FO-OP-08: programación diaria por cuadrilla (equipo y detalle de cada servicio). */
export function htmlDiaria(datos: DatosDiaria): string {
  const bloques = datos.cuadrillas.map((c) => {
    const equipo = equipoDelDia(c);
    const integrantes = equipo.integrantes.length
      ? equipo.integrantes.map((p) => esc(p)).join(', ')
      : '—';
    return `<section class="bloque">
      <h2>Cuadrilla ${esc(nombreCuadrilla(c))}${c.placa ? ` · Unidad ${esc(c.placa)}` : ''} · ${esc(c.servicios.length)} servicio(s)</h2>
      <div class="equipo"><strong>Líder:</strong> ${escONada(equipo.lider)} &nbsp; <strong>Integrantes:</strong> ${integrantes}</div>
      <table class="diaria">
        <thead><tr>
          <th style="width:3%">N.°</th><th style="width:5%">Hora</th><th style="width:7%">Prioridad / duración</th>
          <th style="width:13%">N.° instalación</th><th style="width:13%">Dirección</th><th style="width:8%">Distrito / ubigeo</th>
          <th style="width:10%">Contacto</th><th style="width:9%">Tanque (serie / capacidad)</th>
          <th style="width:12%">Actividad / alcance</th><th>Indicaciones</th><th style="width:7%">Homologación</th>
        </tr></thead>
        <tbody>${c.servicios.map((s, i) => filaDiaria(s, i, c)).join('\n')}</tbody>
      </table>
    </section>`;
  });
  const cuerpo = `
  ${bloques.length ? bloques.join('\n') : '<p class="vacio">No hay servicios programados para este día</p>'}
  <p>Generado el ${esc(fechaHoraLima(datos.generadoEn))}.</p>`;

  return documentoHtml({
    titulo: 'PROGRAMACIÓN DIARIA DE SERVICIOS',
    subtitulo: `Base ${datos.base} · ${nombreDia(datos.fecha)}/${datos.fecha.getUTCFullYear()}`,
    codigo: FO_OP_08,
    estilos: ESTILOS_DIARIA,
    cuerpo,
  });
}
