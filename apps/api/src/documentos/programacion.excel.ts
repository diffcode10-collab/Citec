import { etiquetaPrioridad } from '@citec/shared';
import ExcelJS from 'exceljs';
import { agregarHojaTabla, type Columna, libroABuffer } from '../reportes/excel-tabla.js';
import { dia, fechaHoraLima } from './formato.js';
import {
  type CuadrillaFormato,
  type DatosDiaria,
  type DatosSemanal,
  equipoDelDia,
  FO_OP_07,
  FO_OP_08,
  homologacion,
  horario,
  nombreCuadrilla,
  nombreDia,
  type ServicioFormato,
  textoDia,
} from './plantillas/programacion.html.js';

const AZUL = 'FF1F3A5F';
const CELESTE = 'FFEEF2F6';
const LINEA = { style: 'thin', color: { argb: 'FF9AA5B1' } } as const;
const BORDE: Partial<ExcelJS.Borders> = { top: LINEA, bottom: LINEA, left: LINEA, right: LINEA };

/** A4 horizontal, con todas las columnas en el ancho de la hoja. */
const IMPRESION: Partial<ExcelJS.PageSetup> = {
  paperSize: 9,
  orientation: 'landscape',
  fitToPage: true,
  fitToWidth: 1,
  fitToHeight: 0,
};

const relleno = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});

const personal = (s: ServicioFormato) =>
  s.personal.map((p) => `${p.nombre}${p.esLider ? ' (líder)' : ''}`).join(', ');

/** Un dato por columna, para filtrar y ordenar. Los mismos datos que el PDF de la diaria. */
const COLUMNAS_SERVICIO: Columna<ServicioFormato>[] = [
  { titulo: 'Inicio', tipo: 'texto', valor: (s) => s.hora },
  { titulo: 'Fin', tipo: 'texto', valor: (s) => s.horaFin },
  { titulo: 'Día del servicio', tipo: 'texto', valor: (s) => textoDia(s) || null },
  { titulo: 'Horas', tipo: 'dinero', valor: (s) => s.duracionHoras },
  { titulo: 'Prioridad', tipo: 'texto', valor: (s) => etiquetaPrioridad(s.prioridad) },
  { titulo: 'Código de acta', tipo: 'texto', valor: (s) => s.codigoActa },
  { titulo: 'N.° instalación', tipo: 'texto', valor: (s) => s.numeroInstalacion },
  { titulo: 'Razón social', tipo: 'texto', valor: (s) => s.razonSocial },
  { titulo: 'Actividad', tipo: 'texto', valor: (s) => s.actividad },
  { titulo: 'Alcance', tipo: 'texto', valor: (s) => s.alcance },
  { titulo: 'Dirección', tipo: 'texto', valor: (s) => s.direccion },
  { titulo: 'Distrito', tipo: 'texto', valor: (s) => s.distrito },
  { titulo: 'Ubigeo', tipo: 'texto', valor: (s) => s.ubigeo },
  { titulo: 'Contacto', tipo: 'texto', valor: (s) => s.contactoNombre },
  { titulo: 'Teléfono', tipo: 'texto', valor: (s) => s.contactoTelefono },
  { titulo: 'Serie del tanque', tipo: 'texto', valor: (s) => s.serieTanque },
  { titulo: 'Capacidad (gal)', tipo: 'dinero', valor: (s) => s.capacidadTanqueGal },
  { titulo: 'Personal', tipo: 'texto', valor: personal },
  { titulo: 'Indicaciones', tipo: 'texto', valor: (s) => s.indicaciones },
  { titulo: 'Homologación', tipo: 'texto', valor: homologacion },
  { titulo: 'Coordinado con el cliente', tipo: 'texto', valor: (s) => s.coordinadoConCliente },
];

/** Texto de un servicio en la grilla de la semana, igual que la tarjeta del PDF. */
function tarjeta(s: ServicioFormato): string {
  const prioridad = etiquetaPrioridad(s.prioridad);
  return [
    [
      horario(s) ?? 'Sin hora',
      s.codigoActa,
      textoDia(s),
      s.coordinadoConCliente ? '(coord.)' : '',
      prioridad ? `Prioridad ${prioridad}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    `${s.numeroInstalacion} · ${s.razonSocial}`,
    [s.actividad, s.distrito].filter(Boolean).join(' · '),
    s.personal.length ? `Personal: ${personal(s)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

const ANCHO_DIA = 36;
const ALTO_LINEA = 13;
/** Excel no admite filas más altas. */
const ALTO_MAXIMO = 409;

/** Líneas que ocupa un texto en una columna: Excel no ajusta solo la altura al abrir. */
const lineas = (texto: string, ancho: number) =>
  texto.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / ancho)), 0);

function hojaSemana(libro: ExcelJS.Workbook, datos: DatosSemanal) {
  const hoja = libro.addWorksheet('Semana', {
    views: [{ state: 'frozen', xSplit: 1, ySplit: 4 }],
    pageSetup: IMPRESION,
  });
  const titulo = hoja.addRow([`${FO_OP_07} · PROGRAMACIÓN SEMANAL DE SERVICIOS`]);
  titulo.font = { bold: true, size: 14, color: { argb: AZUL } };
  hoja.addRow([
    `Base ${datos.base} · Semana del ${dia(datos.dias[0])} al ${dia(datos.dias.at(-1))} · Generado el ${fechaHoraLima(datos.generadoEn)}`,
  ]);
  hoja.addRow([]);
  const cabecera = hoja.addRow(['Cuadrilla', ...datos.dias.map(nombreDia)]);
  cabecera.eachCell((celda) => {
    celda.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    celda.fill = relleno(AZUL);
    celda.border = BORDE;
  });
  for (const c of datos.cuadrillas) {
    const celdas = datos.dias.map((d) =>
      c.servicios
        .filter((s) => s.fecha.getTime() === d.getTime())
        .map(tarjeta)
        .join('\n\n'),
    );
    const equipo = [
      nombreCuadrilla(c),
      `Líder: ${c.lider ?? '—'}`,
      c.placa ? `Unidad: ${c.placa}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const fila = hoja.addRow([equipo, ...celdas]);
    fila.height = Math.min(
      ALTO_MAXIMO,
      ALTO_LINEA * Math.max(lineas(equipo, 24), ...celdas.map((t) => lineas(t, ANCHO_DIA))) + 6,
    );
    fila.eachCell({ includeEmpty: true }, (celda, columna) => {
      celda.alignment = { wrapText: true, vertical: 'top' };
      celda.border = BORDE;
      celda.font = { size: 9, bold: columna === 1 };
      if (columna === 1) celda.fill = relleno(CELESTE);
    });
  }
  if (datos.cuadrillas.length === 0) {
    hoja.addRow(['No hay cuadrillas ni servicios programados en la semana']);
  }
  hoja.getColumn(1).width = 26;
  datos.dias.forEach((_, i) => (hoja.getColumn(i + 2).width = ANCHO_DIA));
}

/** FO-OP-07 en Excel (REQ-126): la grilla de la semana y una fila por servicio y día. */
export async function excelSemanal(datos: DatosSemanal): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'CITEC';
  hojaSemana(libro, datos);
  type Fila = { cuadrilla: CuadrillaFormato; servicio: ServicioFormato };
  const filas: Fila[] = datos.cuadrillas
    .flatMap((cuadrilla) => cuadrilla.servicios.map((servicio) => ({ cuadrilla, servicio })))
    .sort((a, b) => a.servicio.fecha.getTime() - b.servicio.fecha.getTime());
  const detalle = agregarHojaTabla<Fila>(
    libro,
    'Detalle',
    [
      { titulo: 'Fecha', tipo: 'fecha', valor: (f) => f.servicio.fecha },
      { titulo: 'Cuadrilla', tipo: 'texto', valor: (f) => nombreCuadrilla(f.cuadrilla) },
      ...COLUMNAS_SERVICIO.map(({ valor, ...columna }) => ({
        ...columna,
        valor: (f: Fila) => valor(f.servicio),
      })),
    ],
    filas,
  );
  detalle.pageSetup = { ...detalle.pageSetup, ...IMPRESION };
  return libroABuffer(libro);
}

/** FO-OP-08 en Excel (REQ-126): una fila por servicio, con el equipo de su cuadrilla. */
export async function excelDiaria(datos: DatosDiaria): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'CITEC';
  type Fila = { cuadrilla: CuadrillaFormato; servicio: ServicioFormato };
  const filas: Fila[] = datos.cuadrillas.flatMap((cuadrilla) =>
    cuadrilla.servicios.map((servicio) => ({ cuadrilla, servicio })),
  );
  const equipos = new Map(datos.cuadrillas.map((c) => [c.id, equipoDelDia(c)]));
  const hoja = agregarHojaTabla<Fila>(
    libro,
    'Día',
    [
      { titulo: 'Cuadrilla', tipo: 'texto', valor: (f) => nombreCuadrilla(f.cuadrilla) },
      { titulo: 'Unidad', tipo: 'texto', valor: (f) => f.cuadrilla.placa },
      { titulo: 'Líder', tipo: 'texto', valor: (f) => equipos.get(f.cuadrilla.id)!.lider },
      {
        titulo: 'Integrantes',
        tipo: 'texto',
        valor: (f) => equipos.get(f.cuadrilla.id)!.integrantes.join(', '),
      },
      ...COLUMNAS_SERVICIO.map(({ valor, ...columna }) => ({
        ...columna,
        valor: (f: Fila) => valor(f.servicio),
      })),
      { titulo: 'Material', tipo: 'texto', valor: (f) => f.servicio.material },
    ],
    filas,
    [
      `${FO_OP_08} · PROGRAMACIÓN DIARIA DE SERVICIOS`,
      `Base ${datos.base} · ${nombreDia(datos.fecha)}/${datos.fecha.getUTCFullYear()} · Generado el ${fechaHoraLima(datos.generadoEn)}`,
    ],
  );
  if (filas.length === 0) hoja.addRow(['No hay servicios programados para este día']);
  hoja.pageSetup = { ...hoja.pageSetup, ...IMPRESION };
  return libroABuffer(libro);
}
