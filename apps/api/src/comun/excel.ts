import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { Prisma } from '../generated/prisma/client.js';
import { Moneda } from '../generated/prisma/enums.js';
import { aDia, aFecha } from '../tarifario/utiles.js';

/** Archivo recibido por `FileInterceptor` (almacenamiento en memoria). */
export interface ArchivoSubido {
  originalname: string;
  size: number;
  buffer: Buffer;
}

export interface ErrorImportacion {
  fila: number;
  columna: string;
  mensaje: string;
}

export interface ResultadoImportacion {
  /** Filas con datos leídas del archivo (sin la cabecera). */
  filas: number;
  nuevas: number;
  existentes: number;
  errores: ErrorImportacion[];
  simulado: boolean;
  /** `true` solo si se escribió en la base de datos. */
  cargado: boolean;
}

export const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const MAX_BYTES_IMPORTACION = 5 * 1024 * 1024;
export const MAX_FILAS_IMPORTACION = 2000;

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Valor simple de una celda: resuelve fórmulas, texto enriquecido e hipervínculos. */
function valorCelda(valor: ExcelJS.CellValue): string | number | boolean | Date | null {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) return valor;
  if (typeof valor === 'object') {
    if ('error' in valor) return null;
    if ('result' in valor) return valorCelda(valor.result as ExcelJS.CellValue);
    if ('richText' in valor) return valor.richText.map((parte) => parte.text).join('');
    if ('text' in valor) return String(valor.text);
    return null;
  }
  return valor;
}

/** Lee y valida las celdas de una fila; acumula los errores en la lista compartida. */
export class FilaExcel {
  constructor(
    readonly fila: number,
    private readonly celdas: Map<string, string | number | boolean | Date | null>,
    private readonly errores: ErrorImportacion[],
  ) {}

  error(columna: string, mensaje: string): undefined {
    this.errores.push({ fila: this.fila, columna, mensaje });
    return undefined;
  }

  private crudo(columna: string) {
    const valor = this.celdas.get(columna) ?? null;
    return typeof valor === 'string' && valor.trim() === '' ? null : valor;
  }

  texto(columna: string, max: number, requerido = true): string | undefined {
    const valor = this.crudo(columna);
    if (valor === null) return requerido ? this.error(columna, 'Dato obligatorio') : undefined;
    const texto = (valor instanceof Date ? aDia(valor) : String(valor)).trim();
    if (texto.length > max) return this.error(columna, `Máximo ${max} caracteres`);
    return texto;
  }

  decimal(
    columna: string,
    enteros: number,
    decimales: number,
    requerido = true,
  ): Prisma.Decimal | undefined {
    const valor = this.crudo(columna);
    if (valor === null) return requerido ? this.error(columna, 'Dato obligatorio') : undefined;
    let texto: string;
    if (typeof valor === 'number') {
      if (!Number.isFinite(valor)) return this.error(columna, 'Número no válido');
      // Quita el ruido binario de Excel (0.1 + 0.2) sin ocultar decimales reales de más.
      texto = new Prisma.Decimal(valor).toDecimalPlaces(8).toFixed();
    } else if (typeof valor === 'string') {
      texto = valor.trim();
    } else {
      return this.error(columna, 'Debe ser un número');
    }
    if (!new RegExp(`^\\d{1,${enteros}}(\\.\\d{1,${decimales}})?$`).test(texto)) {
      return this.error(
        columna,
        `Debe ser un número no negativo con hasta ${decimales} decimales (sin separador de miles)`,
      );
    }
    return new Prisma.Decimal(texto);
  }

  siNo(columna: string): boolean | undefined {
    const valor = this.crudo(columna);
    if (valor === null) return this.error(columna, 'Dato obligatorio: Sí o No');
    if (typeof valor === 'boolean') return valor;
    const texto = normalizar(String(valor));
    if (texto === 'si') return true;
    if (texto === 'no') return false;
    return this.error(columna, 'Debe ser Sí o No');
  }

  moneda(columna: string): Moneda | undefined {
    const valor = this.crudo(columna);
    if (valor === null) return this.error(columna, 'Dato obligatorio: USD o PEN');
    const texto = String(valor).trim().toUpperCase();
    if (texto === Moneda.USD || texto === Moneda.PEN) return texto;
    return this.error(columna, 'Debe ser USD o PEN');
  }

  fecha(columna: string): Date | undefined {
    const valor = this.crudo(columna);
    if (valor === null) return this.error(columna, 'Dato obligatorio');
    if (valor instanceof Date) {
      return Number.isNaN(valor.getTime())
        ? this.error(columna, 'Fecha no válida')
        : (aFecha(aDia(valor)) ?? this.error(columna, 'Fecha no válida'));
    }
    if (typeof valor === 'string') {
      const texto = valor.trim();
      const latino = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto);
      const iso = latino
        ? `${latino[3]}-${latino[2]!.padStart(2, '0')}-${latino[1]!.padStart(2, '0')}`
        : texto;
      const fecha = aFecha(iso);
      if (fecha) return fecha;
    }
    return this.error(columna, 'Debe ser una fecha (DD/MM/AAAA o AAAA-MM-DD)');
  }
}

/**
 * Lee la primera hoja de un .xlsx. La primera fila es la cabecera; las columnas se
 * reconocen por su título (sin distinguir mayúsculas ni tildes). Las filas vacías se omiten.
 */
export async function leerExcel(
  archivo: ArchivoSubido | undefined,
  columnas: readonly string[],
): Promise<{ filas: FilaExcel[]; errores: ErrorImportacion[] }> {
  if (!archivo?.buffer?.length) {
    throw new BadRequestException('Adjunta el archivo Excel en el campo «archivo»');
  }
  const libro = new ExcelJS.Workbook();
  try {
    await libro.xlsx.load(archivo.buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw new BadRequestException('El archivo no es un Excel (.xlsx) válido');
  }
  const hoja = libro.worksheets[0];
  if (!hoja) throw new BadRequestException('El archivo no tiene hojas');

  const errores: ErrorImportacion[] = [];
  const posiciones = new Map<string, number>();
  hoja.getRow(1).eachCell((celda, numero) => {
    const titulo = valorCelda(celda.value);
    if (titulo !== null) posiciones.set(normalizar(String(titulo)), numero);
  });
  for (const columna of columnas) {
    if (!posiciones.has(normalizar(columna))) {
      errores.push({ fila: 1, columna, mensaje: 'Falta la columna en la cabecera' });
    }
  }
  if (errores.length) return { filas: [], errores };

  const filas: FilaExcel[] = [];
  for (let numero = 2; numero <= hoja.rowCount; numero++) {
    const fila = hoja.getRow(numero);
    const celdas = new Map<string, string | number | boolean | Date | null>();
    let conDatos = false;
    for (const columna of columnas) {
      const valor = valorCelda(fila.getCell(posiciones.get(normalizar(columna))!).value);
      if (valor !== null && !(typeof valor === 'string' && valor.trim() === '')) conDatos = true;
      celdas.set(columna, valor);
    }
    if (conDatos) filas.push(new FilaExcel(numero, celdas, errores));
  }
  if (filas.length === 0) {
    errores.push({ fila: 2, columna: columnas[0]!, mensaje: 'El archivo no tiene filas de datos' });
  }
  if (filas.length > MAX_FILAS_IMPORTACION) {
    throw new BadRequestException(
      `El archivo supera las ${MAX_FILAS_IMPORTACION} filas; divídelo en varios archivos`,
    );
  }
  return { filas, errores };
}

/** Marca como error los códigos repetidos dentro del mismo archivo. */
export function marcarRepetidos(
  filas: { fila: FilaExcel; codigo: string | undefined }[],
  columna: string,
): void {
  const vistos = new Map<string, number>();
  for (const { fila, codigo } of filas) {
    if (!codigo) continue;
    const clave = codigo.toLowerCase();
    const anterior = vistos.get(clave);
    if (anterior) fila.error(columna, `Código repetido en el archivo (fila ${anterior})`);
    else vistos.set(clave, fila.fila);
  }
}

/** Genera una plantilla .xlsx con la cabecera y una fila de ejemplo (datos ficticios). */
export async function crearPlantilla(
  nombreHoja: string,
  columnas: readonly string[],
  ejemplo: (string | number | Date)[],
): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet(nombreHoja);
  hoja.addRow([...columnas]).font = { bold: true };
  hoja.addRow(ejemplo);
  hoja.columns.forEach((columna, indice) => {
    columna.width = Math.max(14, (columnas[indice]?.length ?? 0) + 4);
  });
  hoja.views = [{ state: 'frozen', ySplit: 1 }];
  return Buffer.from((await libro.xlsx.writeBuffer()) as unknown as ArrayBuffer);
}
