import ExcelJS from 'exceljs';
import { Prisma } from '../generated/prisma/client.js';

export type TipoColumna =
  'texto' | 'entero' | 'dinero' | 'decimal4' | 'porcentaje' | 'fecha' | 'fechaHora';

export interface Columna<T> {
  titulo: string;
  tipo: TipoColumna;
  valor: (fila: T) => string | number | boolean | Date | Prisma.Decimal | null | undefined;
}

const FORMATOS: Partial<Record<TipoColumna, string>> = {
  entero: '0',
  dinero: '#,##0.00',
  decimal4: '0.0000',
  porcentaje: '0.00',
  fecha: 'dd/mm/yyyy',
  fechaHora: 'dd/mm/yyyy hh:mm',
};

/** Valor de celda: los Decimal pasan a número solo aquí (para Excel, nunca para calcular). */
function aCelda(valor: ReturnType<Columna<unknown>['valor']>): ExcelJS.CellValue {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'boolean') return valor ? 'Sí' : 'No';
  if (valor instanceof Prisma.Decimal) return valor.toNumber();
  return valor;
}

function largoTexto(valor: ExcelJS.CellValue, tipo: TipoColumna): number {
  if (valor === null || valor === undefined) return 0;
  if (tipo === 'fecha') return 10;
  if (tipo === 'fechaHora') return 16;
  if (typeof valor === 'number') return valor.toFixed(2).length + 3;
  return String(valor).length;
}

/**
 * Agrega una hoja con forma de tabla: cabecera en negrita fija, filtros automáticos, formato
 * numérico por tipo de columna y anchos según el contenido.
 */
export function agregarHojaTabla<T>(
  libro: ExcelJS.Workbook,
  nombre: string,
  columnas: Columna<T>[],
  filas: T[],
): ExcelJS.Worksheet {
  const hoja = libro.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1 }] });
  const cabecera = hoja.addRow(columnas.map((c) => c.titulo));
  cabecera.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cabecera.eachCell((celda) => {
    celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
    celda.alignment = { vertical: 'middle', wrapText: true };
  });

  const anchos = columnas.map((c) => c.titulo.length);
  for (const fila of filas) {
    const valores = columnas.map((c) => aCelda(c.valor(fila)));
    hoja.addRow(valores);
    valores.forEach((v, i) => {
      anchos[i] = Math.max(anchos[i]!, largoTexto(v, columnas[i]!.tipo));
    });
  }

  columnas.forEach((c, i) => {
    const columna = hoja.getColumn(i + 1);
    columna.width = Math.min(60, Math.max(10, anchos[i]! + 2));
    const formato = FORMATOS[c.tipo];
    if (formato) columna.numFmt = formato;
  });
  hoja.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, filas.length + 1), column: columnas.length },
  };
  return hoja;
}

export async function libroABuffer(libro: ExcelJS.Workbook): Promise<Buffer> {
  return Buffer.from((await libro.xlsx.writeBuffer()) as unknown as ArrayBuffer);
}
