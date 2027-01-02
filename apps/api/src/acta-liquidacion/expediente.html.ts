import {
  ACCESORIOS_TANQUE,
  DATOS_ACCESORIO,
  elementosDeParte,
  FOTOS_POR_HOJA,
  MARCA_NOTA_COTIZACION,
  NOMBRE_ROL_TANQUE,
  observacionDeEquipo,
  partesDeFecha,
  SIN_OBSERVACIONES,
  TIPOS_INSTALACION_ACTA,
  TIPOS_INSTALACION_INFORME,
  ZONAS_OBSERVACION,
  type ClaveCampoExpediente,
  type ClaveElemento,
  type Elemento,
  type ParteElemento,
} from '@citec/shared';
import { esc } from '../documentos/formato.js';
import { LOGO_CITEC } from '../documentos/plantillas/logo.js';
import { campo, DATOS_TANQUE, type ExpedienteArmado, type FirmanteArmado } from './expediente.js';
import { hojasDelInforme, type HojaDelInforme } from './hojas-de-fotos.js';

/**
 * HTML de las tres partes que arma el sistema: carátula del acta, cotización e informe técnico.
 * Sigue el formato que CITEC envía a Solgas. Las fotos y las firmas llegan como data URI: el motor
 * de PDF no sale a la red.
 */

export const DATOS_CITEC = {
  ruc: '20601897823',
  direccion: 'Cal. Martin de Murua Nro. 150 Int. 903 - San Miguel',
  telefono: '(+51) 01 2310189',
} as const;

export interface OpcionesHtml {
  /** Imágenes por id de archivo (fotos y firmas), como data URI. */
  imagenes: ReadonlyMap<number, string>;
  /** Vista previa: sombrea lo que falta. El PDF definitivo no sombrea. */
  borrador: boolean;
}

const ESTILOS = `
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: Arial, Helvetica, "Liberation Sans", sans-serif; font-size: 9px; color: #111; }
  table { width: 100%; border-collapse: collapse; }
  td, th { border: 0.8px solid #111; padding: 3px 5px; vertical-align: middle; }
  .hoja { break-before: page; page-break-before: always; }
  .hoja:first-child { break-before: auto; page-break-before: auto; }
  .logo { height: 44px; }
  .centro { text-align: center; }
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .negrita { font-weight: bold; }
  .falta { background: #fff1a8; }
  .sin-borde td, .sin-borde th { border: none; }
  .evitar-corte { break-inside: avoid; page-break-inside: avoid; }

  /* Carátula */
  .cab { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  .cab .empresa { font-size: 8.5px; line-height: 1.5; }
  .cab .ficha { width: 52%; }
  .cab .ficha td { height: 17px; }
  .cab .ficha td.etq { width: 34%; text-align: left; }
  .elegido { background: #fff200; font-weight: bold; }
  .titulo-acta { text-align: center; font-weight: bold; font-size: 10.5px; margin: 22px 0 6px; line-height: 1.5; }
  .cliente td { height: 26px; }
  .cliente td.etq { width: 21%; font-size: 8px; }
  .items { margin-top: 5px; }
  .items th { font-weight: normal; font-size: 7.5px; height: 30px; }
  .items td { height: 30px; }
  .total-acta { display: flex; justify-content: flex-end; align-items: center; gap: 12px; margin-top: 8px; font-weight: bold; }
  .total-acta .caja { border: 0.8px solid #111; padding: 3px 8px; min-width: 110px; text-align: right; }
  .sustentos-titulo { font-weight: bold; margin: 16px 0 6px; }
  .sustentos { border: 0.8px solid #111; padding: 2px 0; display: grid; grid-template-columns: 1fr 1fr; }
  .sustento { display: grid; grid-template-columns: 26px 1fr 46px; align-items: center; }
  .sustento .n { text-align: center; }
  .sustento .x { border: 0.8px solid #111; height: 13px; text-align: center; margin: 0.5px 0; font-weight: bold; }
  .pie-acta { display: flex; justify-content: space-between; gap: 24px; margin-top: 26px; }
  .pie-acta .bloque { width: 48%; }
  .rubrica { height: 70px; display: flex; align-items: flex-end; justify-content: center; }
  .rubrica img { max-height: 68px; max-width: 220px; }
  .linea-firma { border-top: 0.8px solid #111; text-align: center; padding-top: 3px; }
  .dato-firma { margin-top: 5px; }
  .solgas td { height: 19px; }
  .solgas td.etq { width: 40%; }

  /* Cotización */
  .cot-cab { display: grid; grid-template-columns: 30% 1fr 30%; gap: 10px; align-items: end; margin-bottom: 14px; }
  .azul th, .azul td.etq { background: #1f3864; color: #fff; font-weight: bold; }
  .cot-cab td { font-size: 8px; height: 15px; }
  .cot-titulo { text-align: center; font-weight: bold; font-size: 10px; margin-bottom: 26px; }
  .cot-cliente { background: #1f3864; color: #fff; font-weight: bold; text-align: center; padding: 5px; font-size: 9px; }
  .cot th { background: #1f3864; color: #fff; font-size: 7.5px; height: 22px; border-color: #1f3864; }
  .cot td { font-size: 8px; border-color: #8a94a6; padding: 2px 4px; }
  .cot tr.grupo td { background: #b9cdf0; font-weight: bold; }
  .cot tr.total td { background: #1f3864; color: #fff; font-weight: bold; border-color: #1f3864; }
  .cot-pie-nota { margin: 6px 0 0; font-size: 8px; font-weight: bold; white-space: pre-line; }
  .cot-nota { font-weight: bold; margin: 42px 0 14px 60px; font-size: 8px; }
  .cot-resp { margin-left: 60px; font-size: 8px; }
  .cot-resp td { border: none; padding: 2px 4px; }
  .cot-resp td.etq { font-weight: bold; width: 70px; }
  .cot-pie { text-align: center; font-weight: bold; font-style: italic; font-size: 7.5px; margin-top: 10px; line-height: 1.6; }

  /* Informe */
  .informe { font-size: 9.5px; }
  .informe h1 { text-align: center; font-size: 11px; text-decoration: underline; margin: 14px 0 12px; }
  .informe h2 { font-size: 10px; margin: 16px 0 8px; }
  .informe h3 { font-size: 9.5px; margin: 10px 0 5px; }
  .informe td, .informe th { padding: 2.5px 5px; }
  .informe th { font-weight: bold; text-align: center; }
  .informe .info td.etq { width: 50%; }
  .pie-foto { margin: 0 0 6px; font-size: 9.5px; }
  .nota-foto { margin: 0 0 6px; padding-left: 16px; font-size: 9.5px; font-weight: bold; }
  .foto { border: 1px solid #111; height: 104mm; display: flex; align-items: center; justify-content: center; overflow: hidden; margin-bottom: 4mm; }
  .foto img { max-width: 100%; max-height: 100%; object-fit: contain; }
  /* Con texto al pie la foto cede alto: dos fotos y sus textos siguen entrando en la hoja. */
  .foto.con-texto { height: 88mm; margin-bottom: 1mm; }
  .texto-foto { margin: 0 0 3mm; font-size: 9.5px; line-height: 1.35; white-space: pre-line; overflow-wrap: anywhere; }
  .sin-observaciones { margin: 0; padding-left: 16px; }
  .informe .equipos td.etq { width: 30%; }
  .conclusiones { margin: 0; padding-left: 34px; line-height: 1.5; }
  .firma-informe { margin-top: 40px; text-align: center; }
  .firma-informe img { max-height: 80px; max-width: 240px; }
  .firma-informe .nombre { font-weight: bold; font-size: 8.5px; }
`;

function plantilla(expediente: ExpedienteArmado, opciones: OpcionesHtml) {
  /** Valor escapado de un campo. */
  const v = (clave: ClaveCampoExpediente) => esc(campo(expediente, clave).valor);
  /** Clase de sombreado de un campo que falta (solo en la vista previa). */
  const f = (clave: ClaveCampoExpediente) =>
    opciones.borrador && campo(expediente, clave).falta ? ' falta' : '';
  const sombra = (falta: boolean) => (opciones.borrador && falta ? ' falta' : '');
  const imagen = (id: number | null | undefined) =>
    id !== null && id !== undefined ? opciones.imagenes.get(id) : undefined;
  const firma = (persona: FirmanteArmado | null) => {
    const origen = imagen(persona?.firmaArchivoId);
    return origen ? `<img src="${origen}" alt="">` : '';
  };
  const logo = `<img class="logo" src="${LOGO_CITEC}" alt="CITEC Services Peru">`;
  return { v, f, sombra, firma, logo, imagen };
}

function htmlCaratula(e: ExpedienteArmado, o: OpcionesHtml): string {
  const { v, f, sombra, firma, logo } = plantilla(e, o);
  const fecha = partesDeFecha(campo(e, 'fechaEmision').valor);
  const tipo = campo(e, 'tipoInstalacion').valor.toUpperCase();
  const mitad = Math.ceil(e.documentos.length / 2);
  const sustento = (d: ExpedienteArmado['documentos'][number]) => {
    const otros = d.numero === 16 ? ` ${v('otrosDocumentos')}` : '';
    return `<div class="sustento"><span class="n">${d.numero}</span><span>${esc(d.nombre)}${otros}</span><span class="x">${d.marcado ? 'X' : ''}</span></div>`;
  };
  const r = e.responsable;
  return `<section class="hoja">
  <div class="cab">
    <div class="empresa">
      ${logo}<br>
      R.U.C.: ${DATOS_CITEC.ruc}<br>
      ${esc(DATOS_CITEC.direccion)}<br>
      Teléfono: ${DATOS_CITEC.telefono}
    </div>
    <table class="ficha">
      <tr><td class="etq">Fecha de emisión:</td>${
        fecha
          ? `<td class="centro">${fecha.dia}</td><td class="centro">${fecha.mes}</td><td class="centro">${fecha.anio}</td>`
          : `<td class="centro${sombra(true)}" colspan="3">${v('fechaEmision')}</td>`
      }</tr>
      <tr><td class="etq">Ing. Solicitante:</td><td class="centro${f('ingSolicitante')}" colspan="3">${v('ingSolicitante')}</td></tr>
      <tr><td class="etq">Tipo de Instalación</td>${TIPOS_INSTALACION_ACTA.map(
        (sigla) =>
          `<td class="centro${sigla === tipo ? ' elegido' : sombra(!TIPOS_INSTALACION_ACTA.includes(tipo as 'DC'))}">${sigla}</td>`,
      ).join('')}</tr>
      <tr><td class="etq">Nro de instalación</td><td class="centro${f('numeroInstalacion')}" colspan="3">${v('numeroInstalacion')}</td></tr>
      <tr><td class="etq">OT</td><td class="centro${f('ot')}" colspan="3">${v('ot')}</td></tr>
      <tr><td class="etq">Centro de Costo</td><td class="centro" colspan="3">${v('centroCosto')}</td></tr>
    </table>
  </div>

  <div class="titulo-acta">ACTA DE LIQUIDACIÓN DE TRABAJO<br>CÓDIGO: ${esc(e.codigoActa)}</div>

  <table class="cliente">
    <tr><td class="etq">CLIENTE A FACTURAR:</td><td class="centro${f('clienteFacturar')}" colspan="3">${v('clienteFacturar')}</td></tr>
    <tr><td class="etq">CLIENTE ATENDIDO:</td><td class="centro${f('clienteAtendido')}" colspan="3">${v('clienteAtendido')}</td></tr>
    <tr><td class="etq">DIRECCIÓN / DISTRITO</td><td class="centro${f('direccionDistrito')}" colspan="3">${v('direccionDistrito')}</td></tr>
    <tr><td class="etq">PERSONA DE CONTACTO</td><td class="centro${f('contactoNombre')}" colspan="3">${v('contactoNombre')}</td></tr>
    <tr><td class="etq">EMAIL</td><td class="centro">${v('contactoCorreo') || '-'}</td><td class="centro" style="width:14%">TELÉFONO</td><td class="centro" style="width:22%">${v('contactoTelefono') || '-'}</td></tr>
  </table>

  <table class="items">
    <tr><th style="width:5%">ITEM</th><th>DESCRIPCIÓN</th><th style="width:8%">Unid</th><th style="width:6%">Cant</th><th style="width:14%">Precio Unitario</th><th style="width:14%">Monto Parcial</th></tr>
    <tr>
      <td class="centro">1</td>
      <td class="centro${f('descripcionItem')}">${v('descripcionItem')}</td>
      <td class="centro">GLOBAL</td>
      <td class="centro">1</td>
      <td class="num${sombra(!e.tieneFinal)}">${e.cotizacion.total ? `$ ${esc(e.cotizacion.total)}` : ''}</td>
      <td class="num${sombra(!e.tieneFinal)}">${e.cotizacion.total ? `$ ${esc(e.cotizacion.total)}` : ''}</td>
    </tr>
  </table>
  <div class="total-acta"><span>TOTAL SIN IGV (DÓLARES $)</span><span class="caja${sombra(!e.tieneFinal)}">${e.cotizacion.total ? `$ ${esc(e.cotizacion.total)}` : '&nbsp;'}</span></div>

  <div class="sustentos-titulo">Documentos de sustento adjuntos:</div>
  <div class="sustentos">
    <div>${e.documentos.slice(0, mitad).map(sustento).join('')}</div>
    <div>${e.documentos.slice(mitad).map(sustento).join('')}</div>
  </div>

  <div class="pie-acta evitar-corte">
    <div class="bloque">
      <div class="rubrica${sombra(!r?.tieneFirma)}">${firma(r)}</div>
      <div class="linea-firma">&nbsp;</div>
      <div class="dato-firma${sombra(!r)}"><span class="negrita">Nombre del Responsable de la EECC:</span> ${esc(r?.nombre)}</div>
      <div class="dato-firma"><span class="negrita">DNI</span> &nbsp; ${esc(r?.documento)}</div>
      <div class="dato-firma"><span class="negrita">Cargo</span> &nbsp; ${esc(r?.cargo)}</div>
    </div>
    <div class="bloque">
      <div class="rubrica"></div>
      <div class="linea-firma">SOLGAS SA</div>
      <table class="solgas" style="margin-top:14px">
        <tr><td class="etq">Nro. de AFI / gasto</td><td>${v('numeroAfiGasto')}</td></tr>
        <tr><td class="etq">Tipo de Trabajo</td><td>${v('tipoTrabajo')}</td></tr>
        <tr><td class="etq">Solped</td><td>${v('solped')}</td></tr>
        <tr><td class="etq">Orden de Compra</td><td>${v('ordenCompra')}</td></tr>
        <tr><td class="etq">Hoja de Entrada</td><td>${v('hojaEntrada')}</td></tr>
      </table>
    </div>
  </div>
</section>`;
}

function htmlCotizacion(e: ExpedienteArmado, o: OpcionesHtml): string {
  const { v, f, sombra, logo } = plantilla(e, o);
  const filas = e.cotizacion.grupos
    .map((g) => {
      const lineas = g.lineas
        .map(
          (l) => `<tr>
        <td></td>
        <td class="centro">${esc(l.codigo)}</td>
        <td>${esc(l.descripcion.toUpperCase())}${l.conNota ? ` ${MARCA_NOTA_COTIZACION}` : ''}</td>
        <td class="centro">${esc(l.unidad)}</td>
        <td class="num">${esc(l.cantidad)}</td>
        <td class="num">${esc(l.precioUnitario)}</td>
        <td class="num">${esc(l.total)}</td>
      </tr>`,
        )
        .join('');
      return `<tr class="grupo"><td></td><td></td><td colspan="5">${esc(g.titulo)}</td></tr>${lineas}`;
    })
    .join('');
  const c = e.cotizador;
  return `<section class="hoja">
  <div class="cot-titulo">${logo}<br>COTIZACIÓN</div>
  <div class="cot-cab">
    <table class="azul">
      <tr><td class="etq">CLIENTE:</td><td class="etq centro">${v('cotCliente')}</td></tr>
      <tr><td class="etq">N° INSTALACIÓN</td><td class="etq centro">${v('numeroInstalacion')}</td></tr>
    </table>
    <div class="cot-cliente${f('clienteAtendido')}">${v('clienteAtendido')}</div>
    <div></div>
  </div>
  <div class="cot-cab">
    <table class="azul">
      <tr><td class="etq">ÁREA:</td><td class="etq centro">${v('cotArea')}</td></tr>
      <tr><td class="etq">OT:</td><td class="etq centro">${v('ot')}</td></tr>
      <tr><td class="etq">CONTACTO:</td><td class="etq centro">${v('cotContacto')}</td></tr>
      <tr><td class="etq">TELÉFONO:</td><td class="etq centro">${v('cotTelefono') || '-'}</td></tr>
      <tr><td class="etq">CORREO</td><td class="etq centro">${v('cotCorreo') || '-'}</td></tr>
    </table>
    <div></div>
    <table class="azul">
      <tr><td class="etq">NÚMERO DE COTIZACIÓN</td><td class="etq centro">${v('numeroCotizacion')}</td></tr>
      <tr><td class="etq">FECHA:</td><td class="etq centro">${v('fechaCotizacion')}</td></tr>
    </table>
  </div>
  <table class="cot">
    <thead><tr><th style="width:8%">ITEM</th><th style="width:9%">CÓDIGO</th><th>DESCRIPCIÓN</th><th style="width:7%">UNIDAD</th><th style="width:8%">CANTIDAD</th><th style="width:9%">P. UNIT (USD)</th><th style="width:8%">TOTAL</th></tr></thead>
    <tbody>
      ${filas}
      <tr class="total"><td></td><td></td><td colspan="4">TOTAL FINAL EN DÓLARES (SIN IGV)</td><td class="num${sombra(!e.tieneFinal)}">${esc(e.cotizacion.total)}</td></tr>
    </tbody>
  </table>
  ${e.cotizacion.nota ? `<p class="cot-pie-nota">${esc(e.cotizacion.nota)}</p>` : ''}
  ${e.tieneFinal ? '' : `<p class="centro${sombra(true)}" style="margin-top:8px">La cotización se llena con la valorización FINAL del servicio.</p>`}
  <div class="evitar-corte">
    <div class="cot-nota">LOS PRECIOS NO INCLUYEN IGV</div>
    <table class="cot-resp${sombra(!c)}">
      <tr><td class="etq" colspan="2">RESPONSABLE DE LA COTIZACIÓN</td></tr>
      <tr><td class="etq">Nombre</td><td>${esc(c?.nombre)}</td></tr>
      <tr><td class="etq">Cargo</td><td>${esc(c?.cargo)}</td></tr>
      <tr><td class="etq">Teléfono</td><td>${esc(c?.telefono)}</td></tr>
      <tr><td class="etq">Correo</td><td>${esc(c?.correo)}</td></tr>
    </table>
    <div class="cot-pie">${esc(DATOS_CITEC.direccion)}<br>Teléfono: ${DATOS_CITEC.telefono}</div>
  </div>
</section>`;
}

/** Primera hoja del informe: cliente, tipo de instalación, tanques y accesorios. */
function htmlInicioInforme(e: ExpedienteArmado, o: OpcionesHtml): string {
  const { v, f, sombra, logo } = plantilla(e, o);
  const elegido = campo(e, 'tipoInstalacionInforme').valor;
  const opcionesTipo = TIPOS_INSTALACION_INFORME.flatMap((g) => g.opciones);
  const fila = (etiqueta: string, clave: ClaveCampoExpediente) =>
    `<tr><td class="etq">${esc(etiqueta)}</td><td class="${f(clave).trim()}">${v(clave)}</td></tr>`;

  const tanques = e.tanques
    .map(
      (t, i) =>
        `<tr><td class="centro">${t.rol ? NOMBRE_ROL_TANQUE[t.rol] : i + 1}</td>${DATOS_TANQUE.map(
          (d) =>
            `<td class="centro${sombra(t.faltan.includes(d.clave))}">${esc(t.valores[d.clave])}</td>`,
        ).join('')}</tr>`,
    )
    .join('');

  // En una rotación solo se detallan los accesorios del tanque que queda instalado (REQ-149).
  const accesorios = e.tanques
    .filter((t) => t.rol !== 'RETIRADO')
    .map((t, i) =>
      DATOS_ACCESORIO.map((dato, n) => {
        const celdas = ACCESORIOS_TANQUE.map(
          (a) => `<td class="centro">${esc(t.accesorios[a.clave]?.[dato.clave] ?? '-')}</td>`,
        ).join('');
        const numero =
          n === 0
            ? `<td class="centro${sombra(Object.keys(t.accesorios).length === 0)}" rowspan="${DATOS_ACCESORIO.length}">${i + 1}</td>`
            : '';
        return `<tr>${numero}<td class="centro">${esc(dato.nombre)}</td>${celdas}</tr>`;
      }).join(''),
    )
    .join('');

  return `<section class="hoja informe">
  <div class="centro">${logo}</div>
  <h1 class="${f('tituloInforme').trim()}">${v('tituloInforme')}</h1>

  <h2>1. INFORMACIÓN DE CLIENTE</h2>
  <table class="info">
    ${fila('Nombre o razón social del cliente', 'clienteAtendido')}
    ${fila('Fecha de ejecución', 'fechaEjecucion')}
    ${fila('Dirección', 'direccion')}
    ${fila('RUC o DNI', 'ruc')}
    ${fila('Número de instalación', 'numeroInstalacion')}
    ${fila('Distrito', 'distrito')}
    ${fila('Departamento', 'departamento')}
    ${fila('Coordenadas', 'coordenadas')}
    ${fila('Nombre del contacto', 'contactoNombre')}
    <tr><td class="etq">Número del contacto</td><td>${v('contactoTelefono')}</td></tr>
    <tr><td class="etq">Correo de contacto</td><td>${v('contactoCorreo')}</td></tr>
  </table>

  <h2>2. TIPO DE INSTALACIÓN</h2>
  <table class="evitar-corte">
    <tr>${TIPOS_INSTALACION_INFORME.map((g) => `<th colspan="${g.opciones.length}">${esc(g.grupo)}</th>`).join('')}</tr>
    <tr>${opcionesTipo.map((opcion) => `<td class="centro">${esc(opcion)}</td>`).join('')}</tr>
    <tr>${opcionesTipo.map((opcion) => `<td class="centro negrita${f('tipoInstalacionInforme')}">${opcion === elegido ? 'X' : '&nbsp;'}</td>`).join('')}</tr>
  </table>

  <h2>3. TANQUES INSPECCIONADOS</h2>
  <table class="evitar-corte">
    <tr><th>Tanque</th>${DATOS_TANQUE.map((d) => `<th>${esc(d.nombre)}</th>`).join('')}</tr>
    ${tanques || `<tr><td class="centro${sombra(true)}" colspan="${DATOS_TANQUE.length + 1}">La instalación no tiene tanques registrados</td></tr>`}
  </table>

  <h2>4. ${e.rotacion ? 'VÁLVULAS Y ACCESORIOS DEL TANQUE NUEVO' : 'ACCESORIOS DE LOS TANQUES'}</h2>
  <table class="evitar-corte">
    <tr><th>N</th><th>Tanques</th>${ACCESORIOS_TANQUE.map((a) => `<th>${esc(a.nombre)}</th>`).join('')}</tr>
    ${accesorios}
  </table>
</section>`;
}

/** Secciones 5 y 6 del informe largo (REQ-153): una tabla por tipo de accesorio o equipo. */
function htmlElementos(e: ExpedienteArmado, o: OpcionesHtml): string {
  const { sombra, logo } = plantilla(e, o);
  const seccion = (parte: ParteElemento, numero: number, titulo: string) => {
    const tipos = elementosDeParte(parte);
    const filasDe = (clave: string) => e.elementos[clave as ClaveElemento];
    // Que falten equipos es normal; sin ningún accesorio en redes, el informe está incompleto.
    const falta = parte === 'RED' && tipos.every((tipo) => filasDe(tipo.clave).length === 0);
    const tablas = tipos.map((tipo, i) => {
      const filas = filasDe(tipo.clave);
      const celdas = (filas.length > 0 ? filas : [{} as Elemento])
        .map(
          (fila, n) =>
            `<tr><td class="centro">${filas.length > 0 ? n + 1 : '-'}</td>${tipo.datos
              .map((d) => `<td class="centro${sombra(falta)}">${esc(fila[d.clave] ?? '-')}</td>`)
              .join('')}</tr>`,
        )
        .join('');
      return `<div class="evitar-corte"><h3>${numero}.${i + 1}. ${esc(tipo.nombre)}</h3>
  <table><tr><th style="width:7%">N.°</th>${tipo.datos.map((d) => `<th>${esc(d.nombre)}</th>`).join('')}</tr>${celdas}</table></div>`;
    });
    // El título no se queda solo al pie de una hoja.
    return `<div class="evitar-corte"><h2>${numero}. ${titulo}</h2>${tablas[0]}</div>${tablas.slice(1).join('')}`;
  };
  return `<section class="hoja informe">
  ${logo}
  ${seccion('RED', 5, 'ACCESORIOS EN REDES')}
  ${seccion('EQUIPO', 6, 'EQUIPOS DE LA INSTALACIÓN')}
</section>`;
}

/** Hojas de fotos del informe; si no hay ninguna, `primera` deja dicho que faltan. */
function htmlFotos(
  e: ExpedienteArmado,
  hojas: readonly HojaDelInforme[],
  primera: boolean,
  o: OpcionesHtml,
): string {
  const { sombra, logo, imagen } = plantilla(e, o);
  if (primera && hojas.length === 0) {
    const titulo =
      e.formato === 'LARGO' ? '7. EVIDENCIA FOTOGRÁFICA' : '5. TRABAJOS REALIZADOS EN EL TANQUE';
    return `<section class="hoja informe">${logo}<h2>${titulo}</h2><p class="pie-foto${sombra(true)}">Todavía no se agregaron fotos.</p></section>`;
  }
  const bloque = (b: HojaDelInforme[number]): string => {
    switch (b.tipo) {
      case 'SECCION':
        return `<h2>${esc(b.texto)}</h2>`;
      case 'SUBSECCION':
        return `<h3>${esc(b.texto)}</h3>`;
      case 'TITULO':
        return `<p class="pie-foto">${esc(b.texto)}</p>`;
      case 'NOTA':
        return `<p class="nota-foto">${esc(b.texto)}</p>`;
      case 'FOTO': {
        const { id, texto } = b.foto;
        const origen = imagen(id);
        return `<div class="foto${texto ? ' con-texto' : ''}">${origen ? `<img src="${origen}" alt="">` : ''}</div>${
          texto ? `<p class="texto-foto">${esc(texto)}</p>` : ''
        }`;
      }
    }
  };
  return hojas
    .map(
      (hoja) => `<section class="hoja informe">
  ${logo}
  ${hoja.map(bloque).join('')}
</section>`,
    )
    .join('');
}

/** Recomendaciones y observaciones generales del informe largo (secciones 12 y 13, REQ-153). */
function htmlObservaciones(e: ExpedienteArmado): string {
  const lista = (lineas: readonly string[] | undefined) =>
    lineas?.length
      ? `<ul class="conclusiones">${lineas.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
      : `<p class="sin-observaciones">${SIN_OBSERVACIONES}</p>`;
  const zonas = ZONAS_OBSERVACION.map(
    ({ clave, nombre }, i) => `<h3>13.${i + 1}. ${nombre}</h3>${lista(e.observaciones[clave])}`,
  ).join('');
  const equipos = elementosDeParte('EQUIPO')
    .map((tipo) => {
      const clave = tipo.clave as ClaveElemento;
      const observacion = observacionDeEquipo(
        e.observacionesEquipos[clave],
        e.elementos[clave].length > 0,
      );
      return `<tr><td class="etq">${esc(tipo.nombre)}</td><td>${esc(observacion)}</td></tr>`;
    })
    .join('');
  return `<h2>12. RECOMENDACIONES</h2>${lista(e.recomendaciones)}
  <h2>13. OBSERVACIONES GENERALES</h2>${zonas}
  <div class="evitar-corte"><h3>13.${ZONAS_OBSERVACION.length + 1}. Observaciones en equipos varios</h3>
  <table class="equipos"><tr><th>Equipo</th><th>Observación</th></tr>${equipos}</table></div>`;
}

/** Cierre del informe: conclusiones, observaciones (en el largo) y firma del ingeniero. */
function htmlCierreInforme(e: ExpedienteArmado, o: OpcionesHtml): string {
  const { sombra, firma, logo } = plantilla(e, o);
  const conclusiones = e.conclusiones?.length
    ? `<ul class="conclusiones">${e.conclusiones.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`
    : `<p class="${sombra(true).trim()}">Todavía no se escribieron las conclusiones.</p>`;
  const ing = e.ingeniero;
  const largo = e.formato === 'LARGO';
  return `<section class="hoja informe">
  ${logo}
  <h2>${largo ? 11 : 6}. CONCLUSIONES</h2>
  ${conclusiones}
  ${largo ? htmlObservaciones(e) : ''}
  <div class="firma-informe evitar-corte${sombra(!ing?.tieneFirma)}">
    ${firma(ing)}
    <div class="nombre">${esc(ing?.nombre?.toUpperCase())}</div>
    <div>${esc(ing?.cargo)}</div>
    <div>${ing?.colegiatura ? `CIP N° ${esc(ing.colegiatura)}` : ''}</div>
  </div>
</section>`;
}

/**
 * Fotos por tanda: cada tanda es un PDF aparte, para no cargar todas las fotos a la vez. Medido con
 * 230 fotos: de a 20, Chromium usa la mitad de memoria que de a 40 y el tiempo es el mismo.
 */
export const FOTOS_POR_TANDA = 20;

/** Trozo del expediente que se imprime de una sola vez, con las imágenes que necesita. */
export interface Tanda {
  imagenes: number[];
  html: (opciones: OpcionesHtml) => string;
}

/**
 * Reparte el expediente en tandas (REQ-149): la carátula y la cotización van con el inicio del
 * informe, salvo que entre ambos vaya el sustento económico (`separarActa`); las fotos, de a `FOTOS_POR_TANDA`.
 */
export function tandasDelExpediente(
  e: ExpedienteArmado,
  separarActa: boolean,
): { acta: Tanda | null; informe: Tanda[] } {
  const firmaDe = (persona: FirmanteArmado | null) =>
    persona?.firmaArchivoId != null ? [persona.firmaArchivoId] : [];
  const acta: Tanda = {
    imagenes: firmaDe(e.responsable),
    html: (o) => htmlCaratula(e, o) + htmlCotizacion(e, o),
  };

  const hojas = hojasDelInforme(e);
  const hojasPorTanda = FOTOS_POR_TANDA / FOTOS_POR_HOJA;
  const informe: Tanda[] = [];
  for (let desde = 0; desde === 0 || desde < hojas.length; desde += hojasPorTanda) {
    const deLaTanda = hojas.slice(desde, desde + hojasPorTanda);
    const primera = desde === 0;
    const ultima = desde + hojasPorTanda >= hojas.length;
    informe.push({
      imagenes: [
        ...(primera && !separarActa ? acta.imagenes : []),
        ...deLaTanda.flatMap((hoja) => hoja.flatMap((b) => (b.tipo === 'FOTO' ? [b.foto.id] : []))),
        ...(ultima ? firmaDe(e.ingeniero) : []),
      ],
      html: (o) =>
        (primera && !separarActa ? acta.html(o) : '') +
        (primera ? htmlInicioInforme(e, o) : '') +
        (primera && e.formato === 'LARGO' ? htmlElementos(e, o) : '') +
        htmlFotos(e, deLaTanda, primera, o) +
        (ultima ? htmlCierreInforme(e, o) : ''),
    });
  }
  return { acta: separarActa ? acta : null, informe };
}

/** Documento HTML de una tanda, listo para imprimir. */
export function htmlDeTanda(
  expediente: ExpedienteArmado,
  tanda: Tanda,
  opciones: OpcionesHtml,
): string {
  return `<!doctype html>
<html lang="es-PE">
<head>
<meta charset="utf-8">
<title>${esc(`Acta de liquidación ${expediente.codigoActa}`)}</title>
<style>${ESTILOS}</style>
</head>
<body>
${tanda.html(opciones)}
</body>
</html>`;
}
