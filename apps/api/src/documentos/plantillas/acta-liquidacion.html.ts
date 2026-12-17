import type { ActaLiquidacion, BloqueActa, LineaActa } from '../acta-liquidacion.js';
import { EMPRESA_CITEC } from '../acta-liquidacion.js';
import { cantidad, dia, diaLima, esc, escONada, numero } from '../formato.js';
import { documentoHtml } from './base.js';

export const TITULO_ACTA = 'ACTA DE LIQUIDACIÓN';

/** Etiquetas de los totales del acta (las pruebas las buscan en el HTML). */
export const ETIQUETAS_TOTALES_ACTA = {
  sinIgvUsd: 'TOTAL SIN IGV (US$)',
  tipoCambio: 'TIPO DE CAMBIO (S/ POR USD)',
  sinIgvPen: 'TOTAL SIN IGV (S/)',
  liquidado: 'MONTO LIQUIDADO REGISTRADO (US$)',
} as const;

const ESTILOS = `
  .datos { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 8px; }
  .datos table td { border-color: #c7ced6; }
  .datos td.etq { background: #eef2f6; font-weight: bold; width: 40%; }
  .acta th { font-size: 8px; }
  .bloque td { background: #dbe4ee; font-weight: bold; }
  .subtotal td { background: #f4f6f8; font-weight: bold; }
  .total td { background: #c9d6e3; font-weight: bold; }
  .final td { background: #1f3a5f; color: #fff; font-weight: bold; font-size: 9.5px; }
  .cod { color: #555; font-size: 7.5px; margin-right: 3px; }
  .nota { margin-top: 4px; color: #444; }
  h2 { font-size: 9.5px; color: #1f3a5f; margin: 10px 0 4px; letter-spacing: .2px; }
  .sustentos { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 2px 10px; }
  .sustento { display: flex; align-items: center; gap: 5px; padding: 1.5px 0; }
  .casilla { display: inline-block; width: 10px; height: 10px; border: 0.8px solid #1a1a1a; text-align: center; line-height: 9px; font-size: 8px; font-weight: bold; flex: none; }
  .firmas { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 10px; page-break-inside: avoid; break-inside: avoid; }
  .firma { border: 0.6px solid #9aa5b1; padding: 6px 8px 8px; }
  .firma h3 { margin: 0 0 6px; font-size: 9px; color: #1f3a5f; }
  .campo { display: flex; gap: 4px; align-items: flex-end; margin: 7px 0 0; }
  .campo .etq { white-space: nowrap; font-weight: bold; }
  .campo .valor { flex: 1; border-bottom: 0.6px solid #1a1a1a; min-height: 10px; padding: 0 2px; }
  .rubrica { margin-top: 30px; border-top: 0.8px solid #1a1a1a; text-align: center; padding-top: 3px; font-size: 8px; }
`;

const fila = (etiqueta: string, valor: string) =>
  `<tr><td class="etq">${esc(etiqueta)}</td><td>${valor}</td></tr>`;

function filaLinea(linea: LineaActa): string {
  const codigo = linea.codigo ? `<span class="cod">${esc(linea.codigo)}</span>` : '';
  return `<tr>
    <td class="centro">${esc(linea.item)}</td>
    <td>${codigo}${esc(linea.descripcion)}</td>
    <td class="centro">${escONada(linea.unidad)}</td>
    <td class="num">${linea.cantidad ? esc(cantidad(linea.cantidad)) : ''}</td>
    <td class="num">${linea.precioUnitarioUsd ? esc(numero(linea.precioUnitarioUsd)) : ''}</td>
    <td class="num">${esc(numero(linea.montoParcialUsd))}</td>
  </tr>`;
}

function htmlBloque(bloque: BloqueActa): string {
  const partes = [
    `<tr class="bloque"><td colspan="6">${esc(bloque.numero)}. ${esc(bloque.titulo)}</td></tr>`,
  ];
  if (bloque.lineas.length === 0) {
    partes.push('<tr><td colspan="6" class="vacio">Sin ítems</td></tr>');
  }
  for (const linea of bloque.lineas) partes.push(filaLinea(linea));
  partes.push(
    `<tr class="subtotal"><td colspan="5" class="num">SUBTOTAL ${esc(bloque.titulo)}</td><td class="num">${esc(numero(bloque.subtotalUsd))}</td></tr>`,
  );
  return partes.join('\n');
}

/** Línea con el valor registrado o vacía, para completar a mano. */
const campo = (etiqueta: string, valor: string | null) =>
  `<div class="campo"><span class="etq">${esc(etiqueta)}:</span><span class="valor">${valor ? esc(valor) : ''}</span></div>`;

/** HTML del acta de liquidación (REQ-068). Todo el texto que viene de la base va escapado. */
export function htmlActaLiquidacion(acta: ActaLiquidacion): string {
  const c = acta.cabecera;
  const tanques = c.tanques.length
    ? c.tanques
        .map((t) => `${esc(numero(t.capacidadGal))} gal · serie ${esc(t.serie)}`)
        .join('<br>')
    : '—';
  const actividad = c.alcance ? `${esc(c.actividad)} (${esc(c.alcance)})` : esc(c.actividad);

  const izquierda = [
    fila('Fecha de emisión', esc(dia(acta.fechaEmision))),
    fila('Base', escONada(c.base)),
    fila('N.° de instalación', escONada(c.numeroInstalacion)),
    fila('Cuadrilla', escONada(c.cuadrilla)),
    fila('Código de acta (pedido Solgas)', escONada(c.codigoActa)),
    fila('Fecha de ejecución', escONada(c.fechaEjecucion)),
    fila('Actividad', actividad),
  ].join('');
  const derecha = [
    fila('Cliente a facturar', esc(c.clienteFacturar)),
    fila('Cliente atendido', escONada(c.clienteAtendido)),
    fila('Capacidad y serie de tanques', tanques),
    fila('Dirección', escONada(c.direccion)),
    fila('Distrito', escONada(c.distrito)),
    fila('INF/ACTA', c.informeActa.length ? c.informeActa.map(esc).join('<br>') : '—'),
    fila('Zona de movilización', escONada(c.zonaMovilizacion)),
  ].join('');

  const totalFila = (clase: string, etiqueta: string, valor: string) =>
    `<tr class="${clase}"><td colspan="5" class="num">${esc(etiqueta)}</td><td class="num">${esc(valor)}</td></tr>`;

  const sustentos = acta.documentos.length
    ? acta.documentos
        .map(
          (d) =>
            `<div class="sustento" data-adjunto="${d.adjunto ? 'si' : 'no'}"><span class="casilla">${d.adjunto ? 'X' : ''}</span>${esc(d.nombre)}</div>`,
        )
        .join('')
    : '<div class="vacio">No hay tipos de documento activos en el catálogo.</div>';

  const s = acta.solgas;
  const validada = acta.validadoEn ? `, validada el ${diaLima(acta.validadoEn)}` : '';
  const cotizacion = acta.numeroCotizacion ? ` (cotización ${acta.numeroCotizacion})` : '';

  const cuerpo = `
  <section class="datos">
    <table><tbody>${izquierda}</tbody></table>
    <table><tbody>${derecha}</tbody></table>
  </section>
  <table class="acta">
    <thead><tr>
      <th style="width:7%">ÍTEM</th><th>DESCRIPCIÓN</th><th style="width:7%">Unid.</th>
      <th style="width:8%">Cant.</th><th style="width:12%">P. unit. (USD)</th>
      <th style="width:14%">Monto parcial (USD)</th>
    </tr></thead>
    <tbody>
      ${acta.bloques.map(htmlBloque).join('\n')}
      ${totalFila('final', ETIQUETAS_TOTALES_ACTA.sinIgvUsd, numero(acta.totalSinIgvUsd))}
      ${totalFila('subtotal', ETIQUETAS_TOTALES_ACTA.tipoCambio, numero(acta.tipoCambio, 4))}
      ${totalFila('total', ETIQUETAS_TOTALES_ACTA.sinIgvPen, numero(acta.totalSinIgvPen))}
      ${totalFila('subtotal', ETIQUETAS_TOTALES_ACTA.liquidado, acta.montoLiquidadoUsd ? numero(acta.montoLiquidadoUsd) : 'Por registrar')}
    </tbody>
  </table>
  <div class="nota">Montos sin IGV de la valorización FINAL, versión ${esc(acta.numeroVersion)}${esc(cotizacion)}${esc(validada)}. Precios y tipo de cambio (S/ ${esc(numero(acta.tipoCambio, 4))} del ${esc(dia(acta.fechaTipoCambio))}) congelados en la versión.${acta.montoAprobadoUsd ? ` Monto aprobado por Solgas: US$ ${esc(numero(acta.montoAprobadoUsd))}.` : ''}</div>

  <h2>DOCUMENTOS DE SUSTENTO</h2>
  <section class="sustentos">${sustentos}</section>

  <section class="firmas">
    <div class="firma">
      <h3>${esc(EMPRESA_CITEC)}</h3>
      ${campo('Responsable', null)}
      ${campo('DNI', null)}
      ${campo('Cargo', null)}
      <div class="rubrica">Firma</div>
    </div>
    <div class="firma">
      <h3>${esc(c.clienteFacturar)}</h3>
      ${campo('Clasificación', s.clasificacion)}
      ${campo('N.° de AFI / gasto', s.numeroAfiGasto)}
      ${campo('Tipo de trabajo', s.tipoTrabajo)}
      ${campo('Solped', s.solped)}
      ${campo('Orden de compra', s.ordenCompra)}
      ${campo('Hoja de entrada (HES)', s.hes)}
      <div class="rubrica">Firma y sello</div>
    </div>
  </section>`;

  return documentoHtml({
    titulo: TITULO_ACTA,
    subtitulo: `Liquidación del servicio · ${c.clienteFacturar}`,
    codigo: c.codigoActa,
    detalleCodigo: `Versión FINAL ${acta.numeroVersion}`,
    estilos: ESTILOS,
    cuerpo,
  });
}
