import { SeccionLinea } from '../../generated/prisma/enums.js';
import { cantidad, dia, diaLima, esc, escONada, fechaHoraLima, numero } from '../formato.js';
import type { FichaPrevalorizacion, LineaFicha, SeccionFicha } from '../prevalorizacion.js';
import { documentoHtml } from './base.js';

export const LEYENDA_IGV = 'Los precios no incluyen IGV';

const ESTILOS = `
  .datos { display: grid; grid-template-columns: 1.45fr 1fr; gap: 6px; margin-bottom: 6px; }
  .datos table td { border-color: #c7ced6; }
  .datos td.etq { background: #eef2f6; font-weight: bold; width: 38%; white-space: nowrap; }
  .cotizacion { text-align: right; font-size: 10px; margin: 2px 0 6px; }
  .cotizacion strong { color: #1f3a5f; }
  .ficha th { font-size: 8px; }
  .grupo td { background: #1f3a5f; color: #fff; font-weight: bold; font-size: 9px; }
  .seccion td { background: #dbe4ee; font-weight: bold; }
  .subcab td { background: #eef2f6; font-weight: bold; text-align: center; font-size: 7.5px; }
  .subtotal td { background: #f4f6f8; font-weight: bold; }
  .total td { background: #c9d6e3; font-weight: bold; }
  .final td { background: #1f3a5f; color: #fff; font-weight: bold; font-size: 9.5px; }
  .recargo td { font-style: italic; }
  .no-cobrable { color: #8a5a00; font-size: 7px; }
  .leyenda { margin-top: 4px; font-weight: bold; font-size: 8.5px; }
  .tc { margin-top: 2px; color: #444; }
  .firmas { display: flex; gap: 18px; margin-top: 46px; page-break-inside: avoid; }
  .firma { flex: 1; text-align: center; border-top: 0.8px solid #1a1a1a; padding-top: 4px; font-size: 8px; }
  .firma strong { display: block; font-size: 8.5px; }
  .firma .cargo, .firma .sello { display: block; }
  .firma .sello { color: #555; font-size: 7px; }
`;

const fila = (etiqueta: string, valor: string) =>
  `<tr><td class="etq">${esc(etiqueta)}</td><td>${valor}</td></tr>`;

function filaLinea(linea: LineaFicha, grua: boolean): string {
  // REQ-090: el documento ya no marca «(no cobrable)»; la línea sale con su total en cero.
  const descripcion = esc(linea.descripcion);
  if (grua) {
    return `<tr>
      <td class="centro">${esc(linea.item)}</td>
      <td>${escONada(linea.codigo)}</td>
      <td>${descripcion}</td>
      <td class="num">${esc(cantidad(linea.cantidad))}</td>
      <td class="num">${esc(numero(linea.montoPropuestoUsd))}</td>
      <td class="num">${esc(numero(linea.costoUnitarioUsd))}</td>
      <td class="num">${esc(numero(linea.precioUnitarioUsd))}</td>
      <td class="num">${esc(numero(linea.totalUsd))}</td>
    </tr>`;
  }
  return `<tr>
    <td class="centro">${esc(linea.item)}</td>
    <td>${escONada(linea.codigo)}</td>
    <td>${descripcion}</td>
    <td class="centro">${escONada(linea.unidad)}</td>
    <td class="num">${esc(cantidad(linea.cantidad))}</td>
    <td class="num">${esc(numero(linea.costoUnitarioUsd))}</td>
    <td class="num">${esc(numero(linea.precioUnitarioUsd))}</td>
    <td class="num">${esc(numero(linea.totalUsd))}</td>
  </tr>`;
}

function htmlSeccion(seccion: SeccionFicha): string {
  const grua = seccion.seccion === SeccionLinea.GRUA;
  const titulo = seccion.titulo;
  const partes = [
    `<tr class="seccion"><td colspan="8">${esc(seccion.codigo)}. ${esc(titulo)}</td></tr>`,
  ];
  if (grua) {
    partes.push(
      '<tr class="subcab"><td>Ítem</td><td>Código</td><td>Descripción</td><td>Cant.</td><td>Costo propuesto supervisor USD</td><td>Costo compra USD</td><td>P. unit. USD</td><td>Total USD</td></tr>',
    );
  }
  if (seccion.lineas.length === 0 && !seccion.recargo) {
    partes.push('<tr><td colspan="8" class="vacio">Sin registros</td></tr>');
  }
  for (const linea of seccion.lineas) partes.push(filaLinea(linea, grua));
  if (seccion.recargo) {
    partes.push(`<tr class="recargo">
      <td class="centro">${esc(`${seccion.codigo}.${seccion.lineas.length + 1}`)}</td>
      <td>—</td>
      <td>TRABAJOS FUERA DEL HORARIO – recargo ${esc(numero(seccion.recargo.porcentaje))} %</td>
      <td class="centro">%</td><td class="num"></td><td class="num"></td><td class="num"></td>
      <td class="num">${esc(numero(seccion.recargo.montoUsd))}</td>
    </tr>`);
  }
  partes.push(
    `<tr class="subtotal"><td colspan="7" class="num">SUBTOTAL ${esc(seccion.codigo)}</td><td class="num">${esc(numero(seccion.subtotalUsd))}</td></tr>`,
  );
  return partes.join('\n');
}

/** HTML de la «Ficha de control operativo» (prevalorización). Todo el texto va escapado. */
export function htmlPrevalorizacion(ficha: FichaPrevalorizacion): string {
  const c = ficha.cabecera;
  const [suministros, ...servicio] = ficha.secciones;

  const izquierda = [
    fila('Actividad principal', escONada(c.actividadPrincipal)),
    fila('N.° instalación', escONada(c.numeroInstalacion)),
    fila('Razón social', escONada(c.razonSocial)),
    fila('Base', escONada(c.base)),
    fila('Ingeniero del cliente', escONada(c.ingenieroCliente)),
    fila('Escenario / condición horaria', escONada(c.condicionHoraria)),
    fila('Serie del tanque', escONada(c.serieTanque)),
    fila(
      'Capacidad del tanque',
      c.capacidadTanqueGal ? `${esc(numero(c.capacidadTanqueGal))} gal` : '—',
    ),
    fila('Tipo de instalación', escONada(c.tipoInstalacion)),
  ].join('');
  const derecha = [
    fila('Fecha de cotización', escONada(diaLima(ficha.fechaCotizacion))),
    fila('Ubigeo', escONada(c.ubigeo)),
    fila('Codificación de acta', escONada(c.codigoActa)),
    fila('Alcance', escONada(c.alcance)),
    fila('Fecha de asignación', escONada(dia(c.fechaAsignacion))),
    fila('Fecha de inicio', escONada(dia(c.fechaInicio))),
    fila('Fecha de fin', escONada(diaLima(c.fechaFin))),
    fila('Líder de cuadrilla', escONada(c.liderCuadrilla)),
  ].join('');

  const totalFila = (clase: string, etiqueta: string, valor: string) =>
    `<tr class="${clase}"><td colspan="7" class="num">${esc(etiqueta)}</td><td class="num">${esc(valor)}</td></tr>`;

  const cuerpo = `
  <div class="cotizacion">N.° de cotización: <strong>${escONada(ficha.numeroCotizacion)}</strong> · Versión ${esc(ficha.numeroVersion)} (${esc(ficha.estado)})</div>
  <section class="datos">
    <table><tbody>${izquierda}</tbody></table>
    <table><tbody>${derecha}</tbody></table>
  </section>
  <table class="ficha">
    <thead><tr>
      <th style="width:6%">Ítem</th><th style="width:10%">Código</th><th>Actividad secundaria (partida)</th>
      <th style="width:6%">Und.</th><th style="width:7%">Cant.</th><th style="width:10%">Costo compra USD</th>
      <th style="width:9%">P. unit. USD</th><th style="width:10%">Total USD</th>
    </tr></thead>
    <tbody>
      <tr class="grupo"><td colspan="8">A. SUMINISTROS</td></tr>
      ${htmlSeccion(suministros!)}
      ${totalFila('total', 'TOTAL SUMINISTROS', numero(ficha.totalSuministrosUsd))}
      <tr class="grupo"><td colspan="8">B. SERVICIO</td></tr>
      ${servicio.map((s) => htmlSeccion(s)).join('\n')}
      ${totalFila('total', 'TOTAL SERVICIO', numero(ficha.totalServicioUsd))}
      ${totalFila('final', 'TOTAL FINAL EN DÓLARES (SIN IGV)', numero(ficha.totalSinIgvUsd))}
      ${totalFila('subtotal', `IGV (${numero(ficha.igvPorcentaje)} %)`, numero(ficha.igvUsd))}
      ${totalFila('final', 'TOTAL CON IGV (USD)', numero(ficha.totalConIgvUsd))}
      ${totalFila('subtotal', 'EQUIVALENTE EN SOLES CON IGV (S/)', numero(ficha.totalConIgvPen))}
    </tbody>
  </table>
  <div class="leyenda">${esc(LEYENDA_IGV)}.</div>
  <div class="tc">Tipo de cambio: S/ ${esc(numero(ficha.tipoCambio, 4))} por USD (${esc(dia(ficha.fechaTipoCambio))}), congelado en la versión.</div>
  <section class="firmas">
    <div class="firma">
      <strong>Elaborado por</strong>CITEC${ficha.elaboradoPor ? ` · ${esc(ficha.elaboradoPor)}` : ''}
      ${ficha.elaboradoCargo ? `<span class="cargo">${esc(ficha.elaboradoCargo)}</span>` : ''}
      ${ficha.cerrada ? `<span class="sello">Firma electrónica · ${esc(fechaHoraLima(ficha.firmadoEn))}</span>` : ''}
    </div>
    <div class="firma">
      <strong>Revisado por</strong>${ficha.revisadoPor ? esc(ficha.revisadoPor) : '&nbsp;'}
      ${ficha.revisadoCargo ? `<span class="cargo">${esc(ficha.revisadoCargo)}</span>` : ''}
    </div>
    ${ficha.fase === 'VALORIZACION' ? '<div class="firma"><strong>Conformidad</strong>&nbsp;</div>' : ''}
  </section>`;

  return documentoHtml({
    titulo: ficha.titulo,
    subtitulo: ficha.subtitulo,
    codigo: ficha.numeroCotizacion ?? `Versión ${ficha.numeroVersion}`,
    detalleCodigo: `Acta ${c.codigoActa}`,
    estilos: ESTILOS,
    cuerpo,
    marcaAgua: ficha.cerrada ? undefined : 'BORRADOR',
  });
}
