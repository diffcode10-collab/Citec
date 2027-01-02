import { NOMBRE_TIPO_CONTRATACION, type TipoContratacion } from '@citec/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { esc, numero } from '../formato.js';
import { documentoHtml } from './base.js';

/** Lo que el PDF necesita del cálculo del requerimiento (REQ-084). */
export interface DatosRequerimientoPdf {
  desde: string;
  hasta: string;
  totalServicios: number;
  serviciosSinValorizacion: number;
  serviciosSinProgramar: number;
  valorFaltanteUsd: Prisma.Decimal;
  fechaCosto: string;
  materialesSinPrecio: number;
  items: {
    materialId: number | null;
    codigo: string | null;
    descripcion: string;
    unidad: string | null;
    cantidadTotal: Prisma.Decimal;
    cantidadKit: Prisma.Decimal;
    stockBase: Prisma.Decimal | null;
    faltante: Prisma.Decimal | null;
    valorFaltanteUsd: Prisma.Decimal | null;
    solicitar: boolean;
    servicios: { codigoActa: string; razonSocial: string }[];
  }[];
  /** REQ-141: lo escrito como actividad o facilidad en las fichas. */
  actividades: {
    descripcion: string;
    unidad: string | null;
    bloque: string;
    tipoContratacion: string | null;
    cantidadTotal: Prisma.Decimal;
    servicios: {
      codigoActa: string;
      razonSocial: string;
      detalle: string | null;
      gruaContratada: boolean | null;
    }[];
  }[];
}

const ESTILOS = `
  .resumen { margin: 6px 0 8px; font-size: 9px; }
  .resumen strong { font-size: 10px; }
  table.req { width: 100%; border-collapse: collapse; font-size: 8px; }
  table.req th, table.req td { border: 0.5px solid #999; padding: 3px 4px; vertical-align: top; }
  table.req th { background: #dbe4ee; text-align: left; }
  table.req td.servicios { font-size: 7px; color: #333; }
  h2.seccion { font-size: 10px; margin: 12px 0 4px; }
  .solicitar { font-weight: bold; }
`;

/** «Alquiler de grúa (por contratar)», «Contratación a otra empresa» o vacío (REQ-147). */
export function textoContratacion(tipo: string | null, gruaContratada: boolean | null): string {
  const nombre = tipo
    ? (NOMBRE_TIPO_CONTRATACION[tipo as TipoContratacion] ?? tipo)
    : gruaContratada === null
      ? ''
      : 'Grúa';
  if (gruaContratada === null) return nombre;
  return `${nombre} (${gruaContratada ? 'contratada' : 'por contratar'})`;
}

const opcional = (valor: Prisma.Decimal | null, decimales = 2) =>
  valor === null ? '—' : numero(valor, decimales);

const nombresDe = (servicios: { codigoActa: string; razonSocial: string }[]) =>
  [...new Set(servicios.map((s) => `${s.codigoActa} · ${s.razonSocial}`))].join('; ');

/** Qué se contrata y la descripción adicional, sin repetir lo que comparten los servicios. */
function notasDe(actividad: DatosRequerimientoPdf['actividades'][number]): string {
  const notas = new Set(
    actividad.servicios.flatMap((s) =>
      [textoContratacion(actividad.tipoContratacion, s.gruaContratada), s.detalle].filter(
        (texto): texto is string => Boolean(texto),
      ),
    ),
  );
  return [...notas].map((nota) => `<br><small>${esc(nota)}</small>`).join('');
}

export function htmlRequerimiento(datos: DatosRequerimientoPdf, base: string): string {
  const filas = datos.items
    .map((item) => {
      const solicitar = item.materialId === null ? '—' : item.solicitar ? 'Sí' : 'No';
      return `<tr>
      <td>${esc(item.codigo ?? '')}</td>
      <td>${esc(item.descripcion)}</td>
      <td class="centro">${esc(item.unidad ?? '')}</td>
      <td class="num">${esc(numero(item.cantidadTotal))}</td>
      <td class="num">${esc(numero(item.cantidadKit))}</td>
      <td class="num">${esc(opcional(item.stockBase))}</td>
      <td class="num">${esc(opcional(item.faltante))}</td>
      <td class="num">${esc(opcional(item.valorFaltanteUsd))}</td>
      <td class="centro${item.solicitar ? ' solicitar' : ''}">${solicitar}</td>
      <td class="servicios">${esc(nombresDe(item.servicios))}</td>
    </tr>`;
    })
    .join('\n');

  const actividades = datos.actividades
    .map(
      (actividad) => `<tr>
      <td>${esc(actividad.bloque)}</td>
      <td>${esc(actividad.descripcion)}${notasDe(actividad)}</td>
      <td class="centro">${esc(actividad.unidad ?? '')}</td>
      <td class="num">${esc(numero(actividad.cantidadTotal))}</td>
      <td class="servicios">${esc(nombresDe(actividad.servicios))}</td>
    </tr>`,
    )
    .join('\n');
  const sinCerrar =
    (datos.serviciosSinProgramar ? `, ${datos.serviciosSinProgramar} sin fecha programada` : '') +
    (datos.serviciosSinValorizacion
      ? ` (${datos.serviciosSinValorizacion} sin prevalorización: solo su kit)`
      : '');
  const sinPrecio = datos.materialesSinPrecio
    ? `; ${datos.materialesSinPrecio} material(es) sin precio no se valorizan`
    : '';
  const cuerpo = `
  <div class="resumen">
    <div><strong>Base:</strong> ${esc(base)} · <strong>Servicios por atender:</strong> ${esc(datos.totalServicios)}${esc(sinCerrar)}</div>
    <div><strong>Faltante valorizado:</strong> USD ${esc(numero(datos.valorFaltanteUsd))} (costo vigente al ${esc(datos.fechaCosto)}${esc(sinPrecio)})</div>
  </div>
  <h2 class="seccion">Materiales</h2>
  <table class="req">
    <thead><tr>
      <th style="width:8%">Código</th><th style="width:22%">Material</th><th style="width:5%">Und.</th>
      <th style="width:7%">Cantidad</th><th style="width:6%">Del kit</th><th style="width:7%">Stock</th>
      <th style="width:7%">Faltante</th><th style="width:8%">Valor faltante USD</th>
      <th style="width:6%">Solicitar</th><th>Servicios (acta · instalación)</th>
    </tr></thead>
    <tbody>
      ${filas || '<tr><td colspan="10" class="vacio">No hay materiales por pedir en el rango.</td></tr>'}
    </tbody>
  </table>
  ${
    actividades
      ? `<h2 class="seccion">Actividades y facilidades por atender</h2>
  <table class="req">
    <thead><tr>
      <th style="width:16%">Bloque</th><th style="width:38%">Actividad o facilidad</th>
      <th style="width:6%">Und.</th><th style="width:8%">Cantidad</th><th>Servicios (acta · instalación)</th>
    </tr></thead>
    <tbody>${actividades}</tbody>
  </table>`
      : ''
  }`;

  return documentoHtml({
    titulo: 'REQUERIMIENTO DE MATERIALES',
    subtitulo: `Del ${datos.desde} al ${datos.hasta}`,
    codigo: base,
    estilos: ESTILOS,
    cuerpo,
  });
}
