import {
  ACCESORIOS_TANQUE,
  DATOS_ACCESORIO,
  elementosDeParte,
  MARCA_NOTA_COTIZACION,
  NOMBRE_ROL_TANQUE,
  observacionDeEquipo,
  SIN_OBSERVACIONES,
  TIPOS_INSTALACION_ACTA,
  ZONAS_OBSERVACION,
  type ClaveCampoExpediente,
  type ClaveElemento,
  type Elemento,
  type ParteElemento,
} from '@citec/shared';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { DATOS_TANQUE, type ExpedienteArmado, type FirmanteArmado } from './expediente.js';
import { DATOS_CITEC } from './expediente.html.js';
import { hojasDelInforme } from './hojas-de-fotos.js';

/** Imagen lista para el Word: Word no abre WebP, así que solo entran JPG y PNG. */
export interface ImagenWord {
  contenido: Buffer;
  tipo: 'jpg' | 'png';
  ancho: number;
  alto: number;
}

/** Ancho útil de una hoja A4 con márgenes de 2 cm, en DXA (1 cm ≈ 567). */
const ANCHO = 9638;
const FUENTE = 'Arial';
const AZUL = '084D9B';
const GRIS = 'E7ECF3';

/**
 * Lee el tamaño de un JPG o PNG de su cabecera. Devuelve `null` si no es una imagen que Word
 * pueda mostrar (por ejemplo, WebP).
 */
export function leerImagen(contenido: Buffer): ImagenWord | null {
  if (contenido.length > 24 && contenido.readUInt32BE(0) === 0x89504e47) {
    return {
      contenido,
      tipo: 'png',
      ancho: contenido.readUInt32BE(16),
      alto: contenido.readUInt32BE(20),
    };
  }
  if (contenido.length > 4 && contenido[0] === 0xff && contenido[1] === 0xd8) {
    let i = 2;
    while (i + 9 < contenido.length) {
      if (contenido[i] !== 0xff) return null;
      const marca = contenido[i + 1]!;
      const largo = contenido.readUInt16BE(i + 2);
      // SOF0…SOF15, salvo DHT (C4), JPG (C8) y DAC (CC), llevan alto y ancho.
      if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) {
        return {
          contenido,
          tipo: 'jpg',
          alto: contenido.readUInt16BE(i + 5),
          ancho: contenido.readUInt16BE(i + 7),
        };
      }
      i += 2 + largo;
    }
  }
  return null;
}

const texto = (
  valor: string | null | undefined,
  opciones: { negrita?: boolean; tamano?: number; color?: string } = {},
) =>
  new TextRun({
    text: valor ?? '',
    bold: opciones.negrita,
    size: opciones.tamano ?? 18,
    color: opciones.color,
    font: FUENTE,
  });

const parrafo = (
  valor: string | null | undefined,
  opciones: {
    negrita?: boolean;
    tamano?: number;
    centro?: boolean;
    antes?: number;
    color?: string;
  } = {},
) =>
  new Paragraph({
    alignment: opciones.centro ? AlignmentType.CENTER : AlignmentType.LEFT,
    spacing: { before: opciones.antes ?? 0, after: 60 },
    children: [texto(valor, opciones)],
  });

const titulo = (valor: string) =>
  new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 120 },
    keepNext: true,
    children: [texto(valor, { negrita: true, tamano: 20, color: AZUL })],
  });

const subtitulo = (valor: string) =>
  new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 160, after: 80 },
    keepNext: true,
    children: [texto(valor, { negrita: true, tamano: 18 })],
  });

const vineta = (valor: string) =>
  new Paragraph({
    numbering: { reference: 'vinetas', level: 0 },
    spacing: { after: 80 },
    children: [texto(valor, { tamano: 20 })],
  });

const BORDE = { style: BorderStyle.SINGLE, size: 4, color: '7A8699' };
const BORDES = { top: BORDE, bottom: BORDE, left: BORDE, right: BORDE };

interface Celda {
  valor: string | null | undefined;
  etiqueta?: boolean;
  centro?: boolean;
  derecha?: boolean;
  columnas?: number;
}

/** Tabla de ancho completo; `anchos` son proporciones de las columnas. */
function tabla(anchos: number[], filas: (Celda | string | null | undefined)[][]): Table {
  const suma = anchos.reduce((a, b) => a + b, 0);
  const dxa = anchos.map((a) => Math.floor((a / suma) * ANCHO));
  dxa[dxa.length - 1]! += ANCHO - dxa.reduce((a, b) => a + b, 0);
  return new Table({
    width: { size: ANCHO, type: WidthType.DXA },
    columnWidths: dxa,
    rows: filas.map((fila) => {
      let columna = 0;
      return new TableRow({
        cantSplit: true,
        children: fila.map((dato) => {
          const celda: Celda = typeof dato === 'object' && dato !== null ? dato : { valor: dato };
          const ocupa = celda.columnas ?? 1;
          const ancho = dxa.slice(columna, columna + ocupa).reduce((a, b) => a + b, 0);
          columna += ocupa;
          return new TableCell({
            width: { size: ancho, type: WidthType.DXA },
            columnSpan: ocupa,
            borders: BORDES,
            margins: { top: 40, bottom: 40, left: 80, right: 80 },
            shading: celda.etiqueta
              ? { type: ShadingType.CLEAR, fill: GRIS, color: 'auto' }
              : undefined,
            children: [
              new Paragraph({
                alignment: celda.derecha
                  ? AlignmentType.RIGHT
                  : celda.centro
                    ? AlignmentType.CENTER
                    : AlignmentType.LEFT,
                children: [texto(celda.valor, { negrita: celda.etiqueta, tamano: 16 })],
              }),
            ],
          });
        }),
      });
    }),
  });
}

const salto = () => new Paragraph({ children: [new PageBreak()] });
const espacio = () => new Paragraph({ spacing: { after: 120 }, children: [] });

/** Imagen ajustada a una caja (en píxeles de Word, 96 por pulgada). */
function imagen(origen: ImagenWord | undefined, maxAncho: number, maxAlto: number): Paragraph {
  if (!origen || !origen.ancho || !origen.alto) return espacio();
  const escala = Math.min(maxAncho / origen.ancho, maxAlto / origen.alto);
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 80, after: 80 },
    children: [
      new ImageRun({
        type: origen.tipo,
        data: origen.contenido,
        transformation: {
          width: Math.round(origen.ancho * escala),
          height: Math.round(origen.alto * escala),
        },
      }),
    ],
  });
}

const membrete = () => [
  parrafo('CITEC SERVICES PERU S.A.C.', { negrita: true, tamano: 22, color: AZUL }),
  parrafo(
    `R.U.C.: ${DATOS_CITEC.ruc} · ${DATOS_CITEC.direccion} · Teléfono: ${DATOS_CITEC.telefono}`,
    {
      tamano: 14,
    },
  ),
];

/** Secciones 5 y 6 del informe largo: una tabla por tipo de accesorio o equipo (REQ-153). */
function elementosDeLaInstalacion(e: ExpedienteArmado) {
  const seccion = (parte: ParteElemento, numero: number, nombre: string) => [
    titulo(`${numero}. ${nombre}`),
    ...elementosDeParte(parte).flatMap((tipo, i) => {
      const filas = e.elementos[tipo.clave as ClaveElemento];
      return [
        subtitulo(`${numero}.${i + 1}. ${tipo.nombre}`),
        tabla(
          [1, ...tipo.datos.map(() => 3)],
          [
            ['N.°', ...tipo.datos.map((d) => d.nombre)].map((valor) => ({
              valor,
              etiqueta: true,
              centro: true,
            })),
            ...(filas.length > 0 ? filas : [{} as Elemento]).map((fila, n) => [
              { valor: filas.length > 0 ? String(n + 1) : '-', centro: true },
              ...tipo.datos.map((d) => ({ valor: fila[d.clave] ?? '-', centro: true })),
            ]),
          ],
        ),
      ];
    }),
  ];
  return [
    ...seccion('RED', 5, 'ACCESORIOS EN REDES'),
    ...seccion('EQUIPO', 6, 'EQUIPOS DE LA INSTALACIÓN'),
  ];
}

/** Secciones 12 y 13 del informe largo (REQ-153). */
function observacionesGenerales(e: ExpedienteArmado) {
  const lista = (lineas: readonly string[] | undefined) =>
    lineas?.length ? lineas.map(vineta) : [parrafo(SIN_OBSERVACIONES)];
  return [
    titulo('12. RECOMENDACIONES'),
    ...lista(e.recomendaciones),
    titulo('13. OBSERVACIONES GENERALES'),
    ...ZONAS_OBSERVACION.flatMap(({ clave, nombre }, i) => [
      subtitulo(`13.${i + 1}. ${nombre}`),
      ...lista(e.observaciones[clave]),
    ]),
    subtitulo(`13.${ZONAS_OBSERVACION.length + 1}. Observaciones en equipos varios`),
    tabla(
      [3, 7],
      [
        ['Equipo', 'Observación'].map((valor) => ({ valor, etiqueta: true })),
        ...elementosDeParte('EQUIPO').map((tipo) => {
          const clave = tipo.clave as ClaveElemento;
          return [
            tipo.nombre,
            observacionDeEquipo(e.observacionesEquipos[clave], e.elementos[clave].length > 0),
          ];
        }),
      ],
    ),
  ];
}

/**
 * Word de las partes que el sistema genera (carátula, cotización e informe), para retocarlas a
 * mano. Los anexos escaneados y el legajo no entran: son PDF o imágenes que solo viajan en el PDF.
 */
export async function wordExpediente(
  e: ExpedienteArmado,
  imagenes: ReadonlyMap<number, ImagenWord>,
): Promise<Buffer> {
  const v = (clave: ClaveCampoExpediente) =>
    e.campos.find((campo) => campo.clave === clave)?.valor ?? '';
  const firma = (persona: FirmanteArmado | null) =>
    imagen(
      persona?.firmaArchivoId != null ? imagenes.get(persona.firmaArchivoId) : undefined,
      200,
      80,
    );
  const total = e.cotizacion.total ? `$ ${e.cotizacion.total}` : '';
  const tipo = v('tipoInstalacion').toUpperCase();
  const r = e.responsable;
  const c = e.cotizador;
  const ing = e.ingeniero;

  const caratula = [
    ...membrete(),
    espacio(),
    tabla(
      [3, 5],
      [
        [{ valor: 'Fecha de emisión', etiqueta: true }, v('fechaEmision')],
        [{ valor: 'Ing. solicitante', etiqueta: true }, v('ingSolicitante')],
        [
          { valor: 'Tipo de instalación', etiqueta: true },
          TIPOS_INSTALACION_ACTA.map((sigla) =>
            sigla === tipo ? `[X] ${sigla}` : `[ ] ${sigla}`,
          ).join('    '),
        ],
        [{ valor: 'N.° de instalación', etiqueta: true }, v('numeroInstalacion')],
        [{ valor: 'OT', etiqueta: true }, v('ot')],
        [{ valor: 'Centro de costo', etiqueta: true }, v('centroCosto')],
      ],
    ),
    parrafo('ACTA DE LIQUIDACIÓN DE TRABAJO', {
      negrita: true,
      tamano: 26,
      centro: true,
      antes: 240,
    }),
    parrafo(`CÓDIGO: ${e.codigoActa}`, { negrita: true, tamano: 22, centro: true }),
    espacio(),
    tabla(
      [3, 4, 2, 3],
      [
        [
          { valor: 'CLIENTE A FACTURAR', etiqueta: true },
          { valor: v('clienteFacturar'), columnas: 3 },
        ],
        [
          { valor: 'CLIENTE ATENDIDO', etiqueta: true },
          { valor: v('clienteAtendido'), columnas: 3 },
        ],
        [
          { valor: 'DIRECCIÓN / DISTRITO', etiqueta: true },
          { valor: v('direccionDistrito'), columnas: 3 },
        ],
        [
          { valor: 'PERSONA DE CONTACTO', etiqueta: true },
          { valor: v('contactoNombre'), columnas: 3 },
        ],
        [
          { valor: 'EMAIL', etiqueta: true },
          v('contactoCorreo') || '-',
          { valor: 'TELÉFONO', etiqueta: true },
          v('contactoTelefono') || '-',
        ],
      ],
    ),
    espacio(),
    tabla(
      [1, 8, 2, 1, 3, 3],
      [
        ['ITEM', 'DESCRIPCIÓN', 'Unid', 'Cant', 'Precio unitario', 'Total'].map((valor) => ({
          valor,
          etiqueta: true,
          centro: true,
        })),
        [
          { valor: '1', centro: true },
          v('descripcionItem'),
          { valor: 'GLOBAL', centro: true },
          { valor: '1', centro: true },
          { valor: total, derecha: true },
          { valor: total, derecha: true },
        ],
        [
          { valor: 'TOTAL SIN IGV (DÓLARES $)', etiqueta: true, columnas: 5, derecha: true },
          { valor: total, derecha: true },
        ],
      ],
    ),
    parrafo('Documentos de sustento adjuntos:', { negrita: true, antes: 200 }),
    tabla(
      [1, 9, 1],
      e.documentos.map((d) => [
        { valor: String(d.numero), centro: true },
        d.numero === 16 ? `${d.nombre} ${v('otrosDocumentos')}`.trim() : d.nombre,
        { valor: d.marcado ? 'X' : '', centro: true },
      ]),
    ),
    espacio(),
    firma(r),
    tabla(
      [4, 6],
      [
        [{ valor: 'Nombre del responsable de la EECC', etiqueta: true }, r?.nombre],
        [{ valor: 'DNI', etiqueta: true }, r?.documento],
        [{ valor: 'Cargo', etiqueta: true }, r?.cargo],
        [{ valor: 'Nro. de AFI / gasto', etiqueta: true }, v('numeroAfiGasto')],
        [{ valor: 'Tipo de trabajo', etiqueta: true }, v('tipoTrabajo')],
        [{ valor: 'Solped', etiqueta: true }, v('solped')],
        [{ valor: 'Orden de compra', etiqueta: true }, v('ordenCompra')],
        [{ valor: 'Hoja de entrada', etiqueta: true }, v('hojaEntrada')],
      ],
    ),
  ];

  const cotizacion = [
    salto(),
    ...membrete(),
    parrafo('COTIZACIÓN', { negrita: true, tamano: 26, centro: true, antes: 200 }),
    tabla(
      [3, 5, 3, 4],
      [
        [
          { valor: 'CLIENTE', etiqueta: true },
          v('cotCliente'),
          { valor: 'N.° DE COTIZACIÓN', etiqueta: true },
          v('numeroCotizacion'),
        ],
        [
          { valor: 'N.° INSTALACIÓN', etiqueta: true },
          v('numeroInstalacion'),
          { valor: 'FECHA', etiqueta: true },
          v('fechaCotizacion'),
        ],
        [
          { valor: 'CLIENTE ATENDIDO', etiqueta: true },
          { valor: v('clienteAtendido'), columnas: 3 },
        ],
        [{ valor: 'ÁREA', etiqueta: true }, v('cotArea'), { valor: 'OT', etiqueta: true }, v('ot')],
        [
          { valor: 'CONTACTO', etiqueta: true },
          v('cotContacto'),
          { valor: 'TELÉFONO', etiqueta: true },
          v('cotTelefono') || '-',
        ],
        [
          { valor: 'CORREO', etiqueta: true },
          { valor: v('cotCorreo') || '-', columnas: 3 },
        ],
      ],
    ),
    espacio(),
    tabla(
      [2, 9, 2, 2, 3, 3],
      [
        ['CÓDIGO', 'DESCRIPCIÓN', 'UNIDAD', 'CANTIDAD', 'P. UNITARIO', 'TOTAL'].map((valor) => ({
          valor,
          etiqueta: true,
          centro: true,
        })),
        ...e.cotizacion.grupos.flatMap((g) => [
          [{ valor: g.titulo, etiqueta: true, columnas: 6 }],
          ...g.lineas.map((l) => [
            { valor: l.codigo, centro: true },
            l.conNota
              ? `${l.descripcion.toUpperCase()} ${MARCA_NOTA_COTIZACION}`
              : l.descripcion.toUpperCase(),
            { valor: l.unidad, centro: true },
            { valor: l.cantidad, derecha: true },
            { valor: l.precioUnitario, derecha: true },
            { valor: l.total, derecha: true },
          ]),
        ]),
        [
          { valor: 'TOTAL FINAL EN DÓLARES (SIN IGV)', etiqueta: true, columnas: 5, derecha: true },
          { valor: e.cotizacion.total, derecha: true },
        ],
      ],
    ),
    ...e.cotizacion.nota
      .split('\n')
      .filter(Boolean)
      .map((linea) => parrafo(linea, { negrita: true, tamano: 16, antes: 80 })),
    parrafo('LOS PRECIOS NO INCLUYEN IGV', { negrita: true, antes: 160 }),
    tabla(
      [3, 7],
      [
        [{ valor: 'RESPONSABLE DE LA COTIZACIÓN', etiqueta: true, columnas: 2 }],
        [{ valor: 'Nombre', etiqueta: true }, c?.nombre],
        [{ valor: 'Cargo', etiqueta: true }, c?.cargo],
        [{ valor: 'Teléfono', etiqueta: true }, c?.telefono],
        [{ valor: 'Correo', etiqueta: true }, c?.correo],
      ],
    ),
  ];

  // En una rotación solo se detallan los accesorios del tanque nuevo (REQ-149).
  const conAccesorios = e.tanques.filter((t) => t.rol !== 'RETIRADO');
  const largo = e.formato === 'LARGO';
  const informe = [
    salto(),
    ...membrete(),
    parrafo(v('tituloInforme'), { negrita: true, tamano: 24, centro: true, antes: 200 }),
    titulo('1. INFORMACIÓN DE CLIENTE'),
    tabla(
      [4, 6],
      (
        [
          ['Nombre o razón social del cliente', 'clienteAtendido'],
          ['Fecha de ejecución', 'fechaEjecucion'],
          ['Dirección', 'direccion'],
          ['RUC o DNI', 'ruc'],
          ['Número de instalación', 'numeroInstalacion'],
          ['Distrito', 'distrito'],
          ['Departamento', 'departamento'],
          ['Coordenadas', 'coordenadas'],
          ['Nombre del contacto', 'contactoNombre'],
          ['Número del contacto', 'contactoTelefono'],
          ['Correo de contacto', 'contactoCorreo'],
        ] as const
      ).map(([etiqueta, clave]) => [{ valor: etiqueta, etiqueta: true }, v(clave)]),
    ),
    titulo('2. TIPO DE INSTALACIÓN'),
    tabla(
      [4, 6],
      [[{ valor: 'Tipo de instalación', etiqueta: true }, v('tipoInstalacionInforme')]],
    ),
    titulo('3. TANQUES INSPECCIONADOS'),
    tabla(
      [1, ...DATOS_TANQUE.map(() => 2)],
      [
        ['Tanque', ...DATOS_TANQUE.map((d) => d.nombre)].map((valor) => ({
          valor,
          etiqueta: true,
          centro: true,
        })),
        ...e.tanques.map((t, i) => [
          { valor: t.rol ? NOMBRE_ROL_TANQUE[t.rol] : String(i + 1), centro: true },
          ...DATOS_TANQUE.map((d) => ({ valor: t.valores[d.clave], centro: true })),
        ]),
      ],
    ),
    titulo(
      e.rotacion ? '4. VÁLVULAS Y ACCESORIOS DEL TANQUE NUEVO' : '4. ACCESORIOS DE LOS TANQUES',
    ),
    tabla(
      [1, 3, ...ACCESORIOS_TANQUE.map(() => 2)],
      [
        ['N', 'Dato', ...ACCESORIOS_TANQUE.map((a) => a.nombre)].map((valor) => ({
          valor,
          etiqueta: true,
          centro: true,
        })),
        ...conAccesorios.flatMap((t, i) =>
          DATOS_ACCESORIO.map((dato) => [
            { valor: String(i + 1), centro: true },
            dato.nombre,
            ...ACCESORIOS_TANQUE.map((a) => ({
              valor: t.accesorios[a.clave]?.[dato.clave] ?? '-',
              centro: true,
            })),
          ]),
        ),
      ],
    ),
    ...(largo ? elementosDeLaInstalacion(e) : []),
    ...hojasDelInforme(e).flatMap((hoja) => [
      salto(),
      ...hoja.flatMap((bloque) => {
        switch (bloque.tipo) {
          case 'SECCION':
            return [titulo(bloque.texto)];
          case 'SUBSECCION':
            return [subtitulo(bloque.texto)];
          case 'TITULO':
            return [parrafo(bloque.texto, { centro: !largo })];
          case 'NOTA':
            return [parrafo(bloque.texto, { negrita: true })];
          case 'FOTO': {
            const { id, texto } = bloque.foto;
            return [
              imagenes.has(id)
                ? imagen(imagenes.get(id), 520, texto ? 340 : 400)
                : parrafo('[Foto en un formato que Word no abre: ver el PDF]', { centro: true }),
              ...(texto ? [parrafo(texto)] : []),
            ];
          }
        }
      }),
    ]),
    salto(),
    titulo(`${largo ? 11 : 6}. CONCLUSIONES`),
    ...(e.conclusiones ?? []).map(vineta),
    ...(largo ? observacionesGenerales(e) : []),
    espacio(),
    firma(ing),
    parrafo(ing?.nombre?.toUpperCase(), { negrita: true, centro: true }),
    parrafo(ing?.cargo, { centro: true }),
    parrafo(ing?.colegiatura ? `CIP N° ${ing.colegiatura}` : '', { centro: true }),
  ];

  const documento = new Document({
    title: `Acta de liquidación ${e.codigoActa}`,
    creator: 'CITEC Services Peru S.A.C.',
    styles: { default: { document: { run: { font: FUENTE, size: 18 } } } },
    numbering: {
      config: [
        {
          reference: 'vinetas',
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: '•',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 500, hanging: 250 } } },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } },
        },
        children: [...caratula, ...cotizacion, ...informe],
      },
    ],
  });
  return Packer.toBuffer(documento);
}
