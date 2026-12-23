import ExcelJS from 'exceljs';
import { Prisma } from '../generated/prisma/client.js';
import { SeccionLinea } from '../generated/prisma/enums.js';
import { dia, diaLima, numero } from './formato.js';
import { LEYENDA_IGV } from './plantillas/prevalorizacion.html.js';
import type { FichaPrevalorizacion } from './prevalorizacion.js';

export const FORMATO_DINERO = '#,##0.00';
export const FORMATO_CANTIDAD = '#,##0.00##';

/** Etiquetas de las filas de totales (las pruebas y la UI las buscan por este texto). */
export const ETIQUETAS_TOTALES = {
  suministros: 'TOTAL SUMINISTROS',
  servicio: 'TOTAL SERVICIO',
  sinIgv: 'TOTAL FINAL EN DÓLARES (SIN IGV)',
  igv: 'IGV',
  conIgv: 'TOTAL CON IGV (USD)',
  soles: 'EQUIVALENTE EN SOLES CON IGV (S/)',
} as const;

/** El Decimal se convierte a número solo al escribir la celda (nunca para calcular). */
const n = (valor: Prisma.Decimal | null | undefined) =>
  valor === null || valor === undefined ? null : valor.toNumber();

const AZUL = 'FF1F3A5F';
const relleno = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});
const borde: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF9AA5B1' } },
  bottom: { style: 'thin', color: { argb: 'FF9AA5B1' } },
  left: { style: 'thin', color: { argb: 'FF9AA5B1' } },
  right: { style: 'thin', color: { argb: 'FF9AA5B1' } },
};

/** Excel de la «Ficha de control operativo», con la misma estructura y totales que el PDF. */
/** « · Nombre · Cargo» de una firma, sin lo que falte. */
function detalleFirma(nombre: string | null, cargo: string | null): string {
  const partes = [nombre, cargo].filter((parte): parte is string => Boolean(parte));
  return partes.length > 0 ? ` · ${partes.join(' · ')}` : '';
}

export async function excelPrevalorizacion(ficha: FichaPrevalorizacion): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'CITEC';
  const hoja = libro.addWorksheet('Ficha', {
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1 },
  });
  hoja.columns = [
    { width: 8 },
    { width: 14 },
    { width: 48 },
    { width: 8 },
    { width: 10 },
    { width: 14 },
    { width: 13 },
    { width: 14 },
    { width: 16 },
  ];

  const c = ficha.cabecera;
  hoja.mergeCells('A1:H1');
  hoja.getCell('A1').value = `${ficha.titulo}${ficha.cerrada ? '' : ' — BORRADOR'}`;
  hoja.getCell('A1').font = { bold: true, size: 14, color: { argb: AZUL } };
  hoja.getCell('A1').alignment = { horizontal: 'center' };
  hoja.mergeCells('A2:H2');
  hoja.getCell('A2').value =
    `N.° de cotización: ${ficha.numeroCotizacion ?? '—'} · Versión ${ficha.numeroVersion} (${ficha.estado})`;
  hoja.getCell('A2').alignment = { horizontal: 'right' };

  const izquierda: [string, string | number | null][] = [
    ['Actividad principal', c.actividadPrincipal],
    ['N.° instalación', c.numeroInstalacion],
    ['Razón social', c.razonSocial],
    ['Base', c.base],
    ['Ingeniero del cliente', c.ingenieroCliente],
    ['Escenario / condición horaria', c.condicionHoraria],
    ['Serie del tanque', c.serieTanque],
    ['Capacidad del tanque (gal)', n(c.capacidadTanqueGal)],
    ['Tipo de instalación', c.tipoInstalacion],
  ];
  const derecha: [string, string | null][] = [
    ['Fecha de cotización', diaLima(ficha.fechaCotizacion)],
    ['Ubigeo', c.ubigeo],
    ['Codificación de acta', c.codigoActa],
    ['Alcance', c.alcance],
    ['Fecha de asignación', dia(c.fechaAsignacion)],
    ['Fecha de inicio', dia(c.fechaInicio)],
    ['Fecha de fin', diaLima(c.fechaFin)],
    ['Líder de cuadrilla', c.liderCuadrilla],
  ];
  let filaActual = 4;
  // Las dos columnas de datos pueden tener distinto número de filas.
  const filasDatos = Math.max(izquierda.length, derecha.length);
  for (let i = 0; i < filasDatos; i++) {
    const r = filaActual + i;
    const [etiquetaIzq, valorIzq] = izquierda[i] ?? ['', ''];
    const [etiquetaDer, valorDer] = derecha[i] ?? ['', ''];
    hoja.getCell(`A${r}`).value = etiquetaIzq;
    hoja.mergeCells(`A${r}:B${r}`);
    hoja.getCell(`C${r}`).value = etiquetaIzq ? (valorIzq ?? '—') : '';
    hoja.getCell(`D${r}`).value = etiquetaDer;
    hoja.mergeCells(`D${r}:F${r}`);
    hoja.getCell(`G${r}`).value = etiquetaDer ? valorDer || '—' : '';
    hoja.mergeCells(`G${r}:H${r}`);
    for (const col of ['A', 'D']) {
      hoja.getCell(`${col}${r}`).font = { bold: true };
      hoja.getCell(`${col}${r}`).fill = relleno('FFEEF2F6');
    }
    hoja.getCell(`C${r}`).alignment = { horizontal: 'left' };
  }
  filaActual += filasDatos + 1;

  const cabecera = hoja.getRow(filaActual);
  cabecera.values = [
    'Ítem',
    'Código',
    'Actividad secundaria (partida)',
    'Und.',
    'Cant.',
    'Costo compra USD',
    'P. unit. USD',
    'Total USD',
    'Costo propuesto supervisor USD',
  ];
  cabecera.eachCell((celda) => {
    celda.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    celda.fill = relleno(AZUL);
    celda.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    celda.border = borde;
  });
  cabecera.height = 30;
  filaActual++;

  const filaTitulo = (texto: string, color: string, blanco = false) => {
    hoja.mergeCells(`A${filaActual}:H${filaActual}`);
    const celda = hoja.getCell(`A${filaActual}`);
    celda.value = texto;
    celda.font = { bold: true, color: { argb: blanco ? 'FFFFFFFF' : 'FF1A1A1A' } };
    celda.fill = relleno(color);
    filaActual++;
  };
  const filaTotal = (etiqueta: string, valor: Prisma.Decimal, color: string, blanco = false) => {
    hoja.mergeCells(`A${filaActual}:G${filaActual}`);
    const celda = hoja.getCell(`A${filaActual}`);
    celda.value = etiqueta;
    celda.alignment = { horizontal: 'right' };
    const monto = hoja.getCell(`H${filaActual}`);
    monto.value = n(valor);
    monto.numFmt = FORMATO_DINERO;
    for (const x of [celda, monto]) {
      x.font = { bold: true, color: { argb: blanco ? 'FFFFFFFF' : 'FF1A1A1A' } };
      x.fill = relleno(color);
      x.border = borde;
    }
    filaActual++;
  };

  ficha.secciones.forEach((seccion, indice) => {
    if (indice === 0) filaTitulo('A. SUMINISTROS', AZUL, true);
    if (indice === 1) filaTitulo('B. SERVICIO', AZUL, true);
    const titulo = `${seccion.codigo}. ${seccion.titulo}`;
    filaTitulo(titulo, 'FFDBE4EE');
    for (const linea of seccion.lineas) {
      const fila = hoja.getRow(filaActual);
      fila.values = [
        linea.item,
        linea.codigo ?? '',
        linea.descripcion,
        linea.unidad ?? '',
        n(linea.cantidad),
        n(linea.costoUnitarioUsd),
        n(linea.precioUnitarioUsd),
        n(linea.totalUsd),
        seccion.seccion === SeccionLinea.GRUA ? n(linea.montoPropuestoUsd) : null,
      ];
      fila.getCell(5).numFmt = FORMATO_CANTIDAD;
      for (const col of [6, 7, 8, 9]) fila.getCell(col).numFmt = FORMATO_DINERO;
      for (let col = 1; col <= 8; col++) fila.getCell(col).border = borde;
      fila.getCell(3).alignment = { wrapText: true, vertical: 'top' };
      filaActual++;
    }
    if (seccion.recargo) {
      const fila = hoja.getRow(filaActual);
      fila.values = [
        `${seccion.codigo}.${seccion.lineas.length + 1}`,
        '',
        `TRABAJOS FUERA DEL HORARIO – recargo ${numero(seccion.recargo.porcentaje)} %`,
        '%',
        null,
        null,
        null,
        n(seccion.recargo.montoUsd),
      ];
      fila.getCell(8).numFmt = FORMATO_DINERO;
      fila.getCell(3).font = { italic: true };
      for (let col = 1; col <= 8; col++) fila.getCell(col).border = borde;
      filaActual++;
    }
    filaTotal(`SUBTOTAL ${seccion.codigo}`, seccion.subtotalUsd, 'FFF4F6F8');
    if (indice === 0)
      filaTotal(ETIQUETAS_TOTALES.suministros, ficha.totalSuministrosUsd, 'FFC9D6E3');
  });
  filaTotal(ETIQUETAS_TOTALES.servicio, ficha.totalServicioUsd, 'FFC9D6E3');
  filaTotal(ETIQUETAS_TOTALES.sinIgv, ficha.totalSinIgvUsd, AZUL, true);
  filaTotal(
    `${ETIQUETAS_TOTALES.igv} (${numero(ficha.igvPorcentaje)} %)`,
    ficha.igvUsd,
    'FFF4F6F8',
  );
  filaTotal(ETIQUETAS_TOTALES.conIgv, ficha.totalConIgvUsd, AZUL, true);
  filaTotal(ETIQUETAS_TOTALES.soles, ficha.totalConIgvPen, 'FFF4F6F8');

  filaActual++;
  hoja.getCell(`A${filaActual}`).value = `${LEYENDA_IGV}.`;
  hoja.getCell(`A${filaActual}`).font = { bold: true };
  filaActual++;
  hoja.getCell(`A${filaActual}`).value =
    `Tipo de cambio: S/ ${numero(ficha.tipoCambio, 4)} por USD (${dia(ficha.fechaTipoCambio)}), congelado en la versión.`;

  filaActual += 4;
  const firmas: [string, string][] = [
    ['A', `Elaborado por (CITEC)${detalleFirma(ficha.elaboradoPor, ficha.elaboradoCargo)}`],
    ['C', `Revisado por${detalleFirma(ficha.revisadoPor, ficha.revisadoCargo)}`],
  ];
  // La conformidad se firma en la valorización, no en la prevalorización.
  if (ficha.fase === 'VALORIZACION') firmas.push(['F', 'Conformidad']);
  for (const [col, texto] of firmas) {
    const celda = hoja.getCell(`${col}${filaActual}`);
    celda.value = texto;
    celda.font = { bold: true };
    celda.border = { top: { style: 'thin' } };
  }

  return Buffer.from((await libro.xlsx.writeBuffer()) as unknown as ArrayBuffer);
}
