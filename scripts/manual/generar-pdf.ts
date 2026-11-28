/**
 * PDF del manual de usuario (REQ-040): Markdown de `docs/manual/` → HTML con la marca de CITEC →
 * PDF A4 con Playwright (Chromium dentro del proyecto, `PLAYWRIGHT_BROWSERS_PATH=0`).
 *
 * - Conversor de Markdown mínimo y propio (sin dependencias): encabezados, párrafos, listas
 *   (anidadas), tablas, citas, bloques de código, negritas, cursivas, código, enlaces e imágenes.
 * - Las imágenes, el logo y las fuentes (Poppins e Inter, de `apps/web`) van embebidos: el PDF no
 *   depende de la red ni de archivos externos.
 * - Índice con número de página: cada capítulo empieza en página nueva; las páginas se miden
 *   generando antes cada capítulo (y cada sección) por separado y contando sus páginas.
 *
 * Uso: PLAYWRIGHT_BROWSERS_PATH=0 pnpm --filter @citec/api exec tsx ../../scripts/manual/generar-pdf.ts
 * Salida: docs/manual/manual-usuario.pdf (los PDF no se versionan).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MANUAL = join(RAIZ, 'docs/manual');
const SALIDA = join(MANUAL, 'manual-usuario.pdf');
const requireApi = createRequire(join(RAIZ, 'apps/api/package.json'));
process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0';
const { chromium } = requireApi('playwright') as typeof import('playwright');

/** Capítulos en orden. Del README solo se toma la presentación (sin el índice ni lo técnico). */
const CAPITULOS = [
  'README.md',
  '01-introduccion.md',
  '02-reglas-obligatorias.md',
  '03-analista-de-base.md',
  '04-supervisor.md',
  '05-coordinacion.md',
  '06-gerencia.md',
  '07-otros-roles.md',
  '08-maestros-y-parametros.md',
  '09-usuarios-bitacora-y-alertas.md',
  '10-preguntas-frecuentes.md',
  '11-glosario.md',
];
const SECCIONES_OMITIDAS_README = ['Contenido', 'Cómo regenerar las capturas y el PDF'];

// ───────────────────────────── Markdown → HTML ─────────────────────────────

const escapar = (texto: string) =>
  texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Identificador de un encabezado, igual que GitHub (conserva tildes y eñes). */
export function slug(texto: string): string {
  return texto
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .trim()
    .replace(/ /g, '-');
}

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};
const cacheImagenes = new Map<string, string>();
function imagenComoDato(ruta: string): string {
  const absoluta = resolve(MANUAL, ruta);
  if (!cacheImagenes.has(absoluta)) {
    const tipo = MIME[extname(absoluta).toLowerCase()] ?? 'application/octet-stream';
    cacheImagenes.set(absoluta, `data:${tipo};base64,${readFileSync(absoluta).toString('base64')}`);
  }
  return cacheImagenes.get(absoluta)!;
}

/** Enlaces: dentro del manual se vuelven anclas del PDF; fuera de él, texto sin enlace. */
function destinoEnlace(url: string): string | null {
  if (/^https?:\/\//.test(url)) return url;
  const [archivo, ancla] = url.split('#');
  if (!archivo) return `#${ancla}`;
  if (CAPITULOS.includes(archivo)) return ancla ? `#${ancla}` : `#cap-${slug(archivo)}`;
  return null;
}

function enLinea(texto: string): string {
  const codigos: string[] = [];
  let html = escapar(texto).replace(/`([^`]+)`/g, (_, c: string) => {
    codigos.push(`<code>${c}</code>`);
    return `\u0000${codigos.length - 1}\u0000`;
  });
  html = html
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt: string, src: string) => {
      return `<img src="${imagenComoDato(src)}" alt="${alt}">`;
    })
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, etiqueta: string, url: string) => {
      const destino = destinoEnlace(url.replace(/&amp;/g, '&'));
      return destino ? `<a href="${destino}">${etiqueta}</a>` : etiqueta;
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>');
  return html.replace(/\u0000(\d+)\u0000/g, (_, i: string) => codigos[Number(i)]!);
}

const esTabla = (linea: string) => /^\s*\|.*\|\s*$/.test(linea);
const esItem = (linea: string) => /^(\s*)([-*]|\d+\.)\s+/.exec(linea);
const celdas = (fila: string) =>
  fila
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

interface Encabezado {
  nivel: number;
  texto: string;
  id: string;
}

/** Convierte un bloque de Markdown en HTML y devuelve los encabezados encontrados. */
export function markdownAHtml(md: string, encabezados: Encabezado[] = []): string {
  const lineas = md.replace(/\r\n/g, '\n').split('\n');
  const salida: string[] = [];
  let i = 0;
  while (i < lineas.length) {
    const linea = lineas[i]!;

    if (linea.trim() === '') {
      i++;
      continue;
    }

    // Bloque de código.
    if (/^```/.test(linea.trim())) {
      const codigo: string[] = [];
      i++;
      while (i < lineas.length && !/^```/.test(lineas[i]!.trim())) codigo.push(lineas[i++]!);
      i++;
      salida.push(`<pre><code>${escapar(codigo.join('\n'))}</code></pre>`);
      continue;
    }

    // Encabezado.
    const h = /^(#{1,6})\s+(.*)$/.exec(linea);
    if (h) {
      const nivel = h[1]!.length;
      const texto = h[2]!.trim();
      const id = slug(texto);
      encabezados.push({ nivel, texto, id });
      salida.push(`<h${nivel} id="${id}">${enLinea(texto)}</h${nivel}>`);
      i++;
      continue;
    }

    // Tabla.
    if (esTabla(linea) && i + 1 < lineas.length && /^\s*\|[\s:|-]+\|\s*$/.test(lineas[i + 1]!)) {
      const cabecera = celdas(linea);
      const alineacion = celdas(lineas[i + 1]!).map((c) =>
        c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : '',
      );
      i += 2;
      const filas: string[][] = [];
      while (i < lineas.length && esTabla(lineas[i]!)) filas.push(celdas(lineas[i++]!));
      const estilo = (j: number) => (alineacion[j] ? ` style="text-align:${alineacion[j]}"` : '');
      const conImagenes = filas.some((f) => f.some((c) => c.startsWith('![')));
      salida.push(
        `<table${conImagenes ? ' class="galeria"' : ''}><thead><tr>${cabecera
          .map((c, j) => `<th${estilo(j)}>${enLinea(c)}</th>`)
          .join('')}</tr></thead><tbody>${filas
          .map((f) => `<tr>${f.map((c, j) => `<td${estilo(j)}>${enLinea(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table>`,
      );
      continue;
    }

    // Cita (nota).
    if (/^>\s?/.test(linea)) {
      const cita: string[] = [];
      while (i < lineas.length && /^>\s?/.test(lineas[i]!))
        cita.push(lineas[i++]!.replace(/^>\s?/, ''));
      salida.push(`<blockquote>${markdownAHtml(cita.join('\n'))}</blockquote>`);
      continue;
    }

    // Lista (con elementos que pueden traer párrafos o sublistas indentados).
    const item = esItem(linea);
    if (item && item[1]!.length === 0) {
      const ordenada = /\d/.test(item[2]!);
      const inicio = ordenada ? Number(item[2]!.replace('.', '')) : 1;
      const elementos: string[][] = [];
      while (i < lineas.length) {
        const actual = lineas[i]!;
        const m = esItem(actual);
        if (m && m[1]!.length === 0) {
          elementos.push([actual.slice(m[0].length)]);
          i++;
        } else if (actual.trim() === '') {
          // Una línea en blanco sigue la lista solo si lo siguiente está indentado o es otro ítem.
          const siguiente = lineas[i + 1] ?? '';
          const mSig = esItem(siguiente);
          if (/^\s{2,}\S/.test(siguiente) || (mSig && mSig[1]!.length === 0)) {
            elementos.at(-1)!.push('');
            i++;
          } else break;
        } else if (/^\s{2,}/.test(actual)) {
          elementos.at(-1)!.push(actual.replace(/^\s{2,4}/, ''));
          i++;
        } else break;
      }
      const etiqueta = ordenada ? 'ol' : 'ul';
      const atributoInicio = ordenada && inicio !== 1 ? ` start="${inicio}"` : '';
      salida.push(
        `<${etiqueta}${atributoInicio}>${elementos
          .map((contenido) => {
            const texto = contenido.join('\n').trim();
            const simple = !texto.includes('\n');
            return `<li>${simple ? enLinea(texto) : markdownAHtml(texto)}</li>`;
          })
          .join('')}</${etiqueta}>`,
      );
      continue;
    }

    // Imagen sola en su línea → figura con pie.
    const img = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(linea.trim());
    if (img) {
      salida.push(
        `<figure><img src="${imagenComoDato(img[2]!)}" alt="${escapar(img[1]!)}"><figcaption>${enLinea(
          img[1]!,
        )}</figcaption></figure>`,
      );
      i++;
      continue;
    }

    // Párrafo.
    const parrafo: string[] = [];
    while (
      i < lineas.length &&
      lineas[i]!.trim() !== '' &&
      !/^(#{1,6}\s|```|>|\s*\|)/.test(lineas[i]!) &&
      !(esItem(lineas[i]!) && esItem(lineas[i]!)![1]!.length === 0)
    ) {
      parrafo.push(lineas[i++]!.trim());
    }
    salida.push(`<p>${enLinea(parrafo.join(' '))}</p>`);
  }
  return salida.join('\n');
}

/** Quita del README las secciones que en el PDF sobran (el índice y lo técnico). */
function presentacion(md: string): string {
  const partes = md.split(/^(?=## )/m);
  return partes
    .filter((parte) => !SECCIONES_OMITIDAS_README.some((t) => parte.startsWith(`## ${t}`)))
    .join('')
    .replace(/^# .*$/m, '# Presentación');
}

// ───────────────────────────── Documento ─────────────────────────────

const dato = (ruta: string, tipo: string) =>
  `data:${tipo};base64,${readFileSync(join(RAIZ, ruta)).toString('base64')}`;
const FUENTES = 'apps/web/node_modules';
const ESTILOS = `
@font-face { font-family: Poppins; font-weight: 600; src: url(${dato(`${FUENTES}/@fontsource/poppins/files/poppins-latin-600-normal.woff2`, 'font/woff2')}) format('woff2'); }
@font-face { font-family: Poppins; font-weight: 700; src: url(${dato(`${FUENTES}/@fontsource/poppins/files/poppins-latin-700-normal.woff2`, 'font/woff2')}) format('woff2'); }
@font-face { font-family: Inter; font-weight: 100 900; src: url(${dato(`${FUENTES}/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2`, 'font/woff2')}) format('woff2'); }
@font-face { font-family: Inter; font-weight: 100 900; unicode-range: U+0370-03FF; src: url(${dato(`${FUENTES}/@fontsource-variable/inter/files/inter-greek-wght-normal.woff2`, 'font/woff2')}) format('woff2'); }
:root {
  --primario: #084d9b; --primario-oscuro: #091f3c; --primario-50: #f2f7fe; --primario-100: #e2eefe;
  --ambar: #fcbb0f; --texto: #2c3136; --texto-suave: #676c73; --borde: #d6dbe3; --fondo-suave: #f4f7fb;
  --adv-fondo: #faebd0; --adv-texto: #6e5003;
}
* { box-sizing: border-box; }
html { font-family: Inter, 'Segoe UI', system-ui, sans-serif; font-size: 10.5pt; line-height: 1.5; color: var(--texto); }
body { margin: 0; }
h1, h2, h3, h4 { font-family: Poppins, Inter, sans-serif; color: var(--primario-oscuro); line-height: 1.25; break-after: avoid; }
h1 { font-size: 22pt; font-weight: 700; margin: 0 0 6mm; padding-bottom: 3mm; border-bottom: 2px solid var(--ambar); }
h2 { font-size: 14pt; font-weight: 600; color: var(--primario); margin: 7mm 0 2.5mm; }
h3 { font-size: 11.5pt; font-weight: 600; margin: 5mm 0 2mm; }
h4 { font-size: 10.5pt; font-weight: 600; margin: 4mm 0 1.5mm; }
p { margin: 0 0 2.5mm; orphans: 3; widows: 3; }
ul, ol { margin: 0 0 3mm; padding-left: 6mm; }
li { margin: 0 0 1.2mm; }
li > p { margin-bottom: 1.2mm; }
a { color: var(--primario); text-decoration: none; }
strong { font-weight: 600; color: #1d1f22; }
code { font-family: Consolas, 'Cascadia Mono', monospace; font-size: 9pt; background: var(--fondo-suave); border: 1px solid var(--borde); border-radius: 3px; padding: 0 1mm; }
pre { background: var(--fondo-suave); border: 1px solid var(--borde); border-radius: 4px; padding: 3mm; font-size: 8.5pt; white-space: pre-wrap; break-inside: avoid; }
pre code { background: none; border: 0; padding: 0; }
table { width: 100%; border-collapse: collapse; margin: 1mm 0 4mm; font-size: 9pt; break-inside: auto; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th { background: var(--primario); color: #fff; font-weight: 600; text-align: left; padding: 1.8mm 2.2mm; }
th strong { color: #fff; }
td { border-bottom: 1px solid var(--borde); padding: 1.6mm 2.2mm; vertical-align: top; }
tbody tr:nth-child(even) td { background: var(--fondo-suave); }
table.galeria th { background: none; color: var(--texto-suave); font-weight: 500; text-align: center; }
table.galeria td { background: none !important; border: 0; text-align: center; }
table.galeria img { width: 52mm; border: 1px solid var(--borde); border-radius: 4px; }
blockquote { margin: 2mm 0 4mm; padding: 2.5mm 4mm; background: var(--adv-fondo); border-left: 3px solid #ab7e07; border-radius: 0 4px 4px 0; color: var(--adv-texto); break-inside: avoid; }
blockquote p:last-child { margin-bottom: 0; }
blockquote strong { color: var(--adv-texto); }
figure { margin: 2mm 0 5mm; text-align: center; break-inside: avoid; }
figure img { max-width: 100%; max-height: 165mm; border: 1px solid var(--borde); border-radius: 4px; box-shadow: 0 1px 3px rgba(9,31,60,.12); }
figcaption { margin-top: 1.5mm; font-size: 8.5pt; color: var(--texto-suave); font-style: italic; }
.capitulo { break-before: page; }
.portada { height: 255mm; display: flex; flex-direction: column; justify-content: space-between; break-after: page; }
.portada .marca { height: 22mm; width: auto; align-self: flex-start; object-fit: contain; }
.portada .centro { border-left: 5px solid var(--ambar); padding-left: 8mm; }
.portada .antetitulo { font-family: Poppins, sans-serif; font-weight: 600; letter-spacing: .08em; color: var(--primario); font-size: 10pt; margin: 0 0 3mm; }
.portada .titulo { font-family: Poppins, sans-serif; font-weight: 700; font-size: 34pt; line-height: 1.1; color: var(--primario-oscuro); margin: 0 0 4mm; }
.portada .subtitulo { font-size: 13pt; color: var(--texto-suave); margin: 0; max-width: 140mm; }
.portada .pie { font-size: 9pt; color: var(--texto-suave); border-top: 1px solid var(--borde); padding-top: 4mm; }
.portada .pie p { margin: 0 0 1mm; }
.indice h1 { margin-bottom: 4mm; }
.indice ol { list-style: none; padding: 0; margin: 0; }
.indice li { margin: 0; }
.indice .n1 { font-family: Poppins, sans-serif; font-weight: 600; color: var(--primario-oscuro); margin-top: 3mm; font-size: 11pt; }
.indice .n2 { padding-left: 7mm; font-size: 9.5pt; color: var(--texto); }
.indice a { display: flex; align-items: baseline; color: inherit; }
.indice .texto { flex: 0 1 auto; }
.indice .puntos { flex: 1 1 auto; border-bottom: 1px dotted #a0a5ac; margin: 0 2mm; transform: translateY(-1mm); }
.indice .pagina { flex: 0 0 auto; font-variant-numeric: tabular-nums; }
.relleno { height: 18mm; }
`;

const fechaLarga = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'America/Lima',
}).format(new Date());

function portada(): string {
  return `<section class="portada">
  <img class="marca" src="${dato('assets/brand/logo-citec.webp', 'image/webp')}" alt="CITEC Services Peru">
  <div class="centro">
    <p class="antetitulo">CITEC SERVICES PERU S.A.C.</p>
    <p class="titulo">Manual de usuario</p>
    <p class="subtitulo">Sistema de Control Económico y Operativo de Servicios: programación, ejecución y valorización de los servicios de mantenimiento de GLP.</p>
  </div>
  <div class="pie">
    <p><strong>Versión:</strong> Fase 1 · ambiente de pruebas · ${fechaLarga}</p>
    <p><strong>Elaborado por:</strong> DIFFCODE S.A.C. (contrato DC-CONT-2026-CITEC-01)</p>
    <p>Las pantallas del manual muestran datos ficticios. Documento de uso interno de CITEC.</p>
  </div>
</section>`;
}

interface Capitulo {
  archivo: string;
  html: string;
  encabezados: Encabezado[];
}

function indice(capitulos: Capitulo[], paginas: Map<string, number> | null): string {
  const entradas = capitulos.flatMap((c) =>
    c.encabezados
      .filter((e) => e.nivel <= 2)
      .map((e) => {
        const pagina = paginas?.get(e.id);
        return `<li class="n${e.nivel}"><a href="#${e.id}"><span class="texto">${enLinea(
          e.texto,
        )}</span><span class="puntos"></span><span class="pagina">${pagina ?? '00'}</span></a></li>`;
      }),
  );
  return `<section class="indice"><h1>Índice</h1><ol>${entradas.join('')}</ol></section>`;
}

function documento(cuerpo: string): string {
  return `<!doctype html><html lang="es-PE"><head><meta charset="utf-8"><title>Manual de usuario · CITEC</title><style>${ESTILOS}</style></head><body>${cuerpo}</body></html>`;
}

function seccionCapitulo(c: Capitulo, html = c.html): string {
  return `<section class="capitulo" id="cap-${slug(c.archivo)}">${html}</section>`;
}

// ───────────────────────────── Impresión ─────────────────────────────

const PIE = `<div style="width:100%;font-family:'Segoe UI',Arial,sans-serif;font-size:7.5pt;color:#676c73;padding:0 14mm;display:flex;justify-content:space-between;">
  <span>CITEC · Manual de usuario del Sistema de Control de Servicios</span>
  <span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`;
const CABECERA = `<div style="width:100%;height:2px;margin:0 14mm;background:#fcbb0f;"></div>`;

async function imprimir(pagina: Page, html: string): Promise<Buffer> {
  await pagina.setContent(html, { waitUntil: 'load' });
  await pagina.evaluate(() => document.fonts.ready);
  return pagina.pdf({
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: CABECERA,
    footerTemplate: PIE,
    margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' },
    outline: true,
    tagged: true,
  });
}

/** Páginas de un PDF de Chromium: cuenta los objetos `/Type /Page` (no `/Pages`). */
function contarPaginas(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
}

async function main() {
  const capitulos: Capitulo[] = CAPITULOS.map((archivo) => {
    let md = readFileSync(join(MANUAL, archivo), 'utf8');
    if (archivo === 'README.md') md = presentacion(md);
    const encabezados: Encabezado[] = [];
    const html = markdownAHtml(md, encabezados);
    return { archivo, html, encabezados };
  });

  const navegador = await chromium.launch();
  try {
    const pagina = await navegador.newPage();

    // 1) Portada + índice (con números provisionales del mismo ancho).
    const paginasIniciales = contarPaginas(
      await imprimir(pagina, documento(portada() + indice(capitulos, null))),
    );

    // 2) Página de inicio de cada capítulo y de cada sección (##).
    const paginas = new Map<string, number>();
    let siguiente = paginasIniciales + 1;
    for (const c of capitulos) {
      const total = contarPaginas(await imprimir(pagina, documento(seccionCapitulo(c))));
      const h1 = c.encabezados.find((e) => e.nivel === 1);
      if (h1) paginas.set(h1.id, siguiente);
      // Para cada sección: el capítulo hasta el encabezado (más un relleno que imita el texto
      // que lo sigue, porque un título nunca queda solo al pie de página).
      const partes = c.html.split(/(?=<h2 id=")/);
      for (let k = 1; k < partes.length; k++) {
        const hasta = partes.slice(0, k).join('') + partes[k]!.replace(/(<\/h2>)[\s\S]*$/, '$1');
        const id = /<h2 id="([^"]+)"/.exec(partes[k]!)![1]!;
        const html = documento(seccionCapitulo(c, `${hasta}<div class="relleno"></div>`));
        paginas.set(id, siguiente + contarPaginas(await imprimir(pagina, html)) - 1);
      }
      siguiente += total;
    }

    // 3) Documento final.
    const html = documento(
      portada() + indice(capitulos, paginas) + capitulos.map((c) => seccionCapitulo(c)).join(''),
    );
    const pdf = await imprimir(pagina, html);
    writeFileSync(SALIDA, pdf);
    const total = contarPaginas(pdf);
    if (total !== siguiente - 1) {
      console.warn(`Aviso: se esperaban ${siguiente - 1} páginas y salieron ${total}.`);
    }
    console.log(`PDF generado: ${SALIDA} (${total} páginas, ${(pdf.length / 1e6).toFixed(1)} MB)`);
  } finally {
    await navegador.close();
  }
}

await main();
