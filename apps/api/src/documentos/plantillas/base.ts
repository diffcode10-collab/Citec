import { esc } from '../formato.js';
import { LOGO_CITEC } from './logo.js';

/** Estilos comunes de los documentos impresos (fuentes del sistema, sin CDN). */
const ESTILOS_BASE = `
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: Arial, Helvetica, "Liberation Sans", sans-serif; font-size: 8.5px; color: #1a1a1a; }
  .encabezado { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #1f3a5f; padding-bottom: 6px; margin-bottom: 8px; }
  .encabezado img { height: 34px; }
  .encabezado .titulo { text-align: center; flex: 1; }
  .encabezado h1 { font-size: 13px; margin: 0; letter-spacing: .3px; color: #1f3a5f; }
  .encabezado .subtitulo { font-size: 9px; margin-top: 2px; color: #444; }
  .encabezado .codigo { text-align: right; font-size: 8px; color: #444; min-width: 120px; }
  .encabezado .codigo strong { display: block; font-size: 10px; color: #1a1a1a; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 0.6px solid #9aa5b1; padding: 2.5px 4px; vertical-align: top; }
  th { background: #1f3a5f; color: #fff; font-weight: bold; text-align: center; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; break-inside: avoid; }
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .centro { text-align: center; }
  .marca-agua { position: fixed; top: 42%; left: 0; width: 100%; text-align: center; font-size: 110px; font-weight: bold; color: rgba(200, 30, 30, 0.12); transform: rotate(-30deg); z-index: 0; pointer-events: none; }
  .vacio { color: #666; font-style: italic; text-align: center; padding: 8px; }
`;

export interface Documento {
  titulo: string;
  subtitulo?: string;
  /** Código del formato o número del documento (arriba a la derecha). */
  codigo?: string;
  detalleCodigo?: string;
  estilos?: string;
  cuerpo: string;
  marcaAgua?: string;
}

/** Arma el HTML completo: cabecera con el logo de CITEC y el cuerpo ya escapado. */
export function documentoHtml(doc: Documento): string {
  return `<!doctype html>
<html lang="es-PE">
<head>
<meta charset="utf-8">
<title>${esc(doc.titulo)}</title>
<style>${ESTILOS_BASE}${doc.estilos ?? ''}</style>
</head>
<body>
${doc.marcaAgua ? `<div class="marca-agua">${esc(doc.marcaAgua)}</div>` : ''}
<header class="encabezado">
  <img src="${LOGO_CITEC}" alt="CITEC">
  <div class="titulo">
    <h1>${esc(doc.titulo)}</h1>
    ${doc.subtitulo ? `<div class="subtitulo">${esc(doc.subtitulo)}</div>` : ''}
  </div>
  <div class="codigo">${doc.codigo ? `<strong>${esc(doc.codigo)}</strong>` : ''}${doc.detalleCodigo ? esc(doc.detalleCodigo) : ''}</div>
</header>
${doc.cuerpo}
</body>
</html>`;
}
