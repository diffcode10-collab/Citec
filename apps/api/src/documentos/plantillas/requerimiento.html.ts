import type { Prisma } from '../../generated/prisma/client.js';
import { esc, numero } from '../formato.js';
import { documentoHtml } from './base.js';

/** Lo que el PDF necesita del cálculo del requerimiento (REQ-084). */
export interface DatosRequerimientoPdf {
  desde: string;
  hasta: string;
  totalServicios: number;
  serviciosSinValorizacion: number;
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
}

const ESTILOS = `
  .resumen { margin: 6px 0 8px; font-size: 9px; }
  .resumen strong { font-size: 10px; }
  table.req { width: 100%; border-collapse: collapse; font-size: 8px; }
  table.req th, table.req td { border: 0.5px solid #999; padding: 3px 4px; vertical-align: top; }
  table.req th { background: #dbe4ee; text-align: left; }
  table.req td.servicios { font-size: 7px; color: #333; }
  .solicitar { font-weight: bold; }
`;

const opcional = (valor: Prisma.Decimal | null, decimales = 2) =>
  valor === null ? '—' : numero(valor, decimales);

export function htmlRequerimiento(datos: DatosRequerimientoPdf, base: string): string {
  const filas = datos.items
    .map((item) => {
      const servicios = [
        ...new Set(item.servicios.map((s) => `${s.codigoActa} · ${s.razonSocial}`)),
      ].join('; ');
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
      <td class="servicios">${esc(servicios)}</td>
    </tr>`;
    })
    .join('\n');

  const sinCerrar = datos.serviciosSinValorizacion
    ? ` (${datos.serviciosSinValorizacion} sin valorización cerrada: solo su kit)`
    : '';
  const sinPrecio = datos.materialesSinPrecio
    ? `; ${datos.materialesSinPrecio} material(es) sin precio no se valorizan`
    : '';
  const cuerpo = `
  <div class="resumen">
    <div><strong>Base:</strong> ${esc(base)} · <strong>Servicios por ejecutar en el rango:</strong> ${esc(datos.totalServicios)}${esc(sinCerrar)}</div>
    <div><strong>Faltante valorizado:</strong> USD ${esc(numero(datos.valorFaltanteUsd))} (costo vigente al ${esc(datos.fechaCosto)}${esc(sinPrecio)})</div>
  </div>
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
  </table>`;

  return documentoHtml({
    titulo: 'REQUERIMIENTO DE MATERIALES',
    subtitulo: `Del ${datos.desde} al ${datos.hasta}`,
    codigo: base,
    estilos: ESTILOS,
    cuerpo,
  });
}
