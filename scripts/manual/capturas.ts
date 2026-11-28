/**
 * Capturas de pantalla del manual de usuario (REQ-040).
 *
 * Recorre la web con Playwright (Chromium dentro del proyecto, `PLAYWRIGHT_BROWSERS_PATH=0`) y
 * guarda los PNG en `docs/manual/img/`. Usa el entorno del manual: base `citec_manual` con los
 * datos ficticios de `datos-demo.ts`, API y web en puertos propios (ver `entorno.sh`).
 *
 * Variables:
 *   MANUAL_WEB         → p. ej. http://localhost:5320
 *   MANUAL_API         → p. ej. http://localhost:3320/api
 *   MANUAL_CLAVE_DEMO  → clave de los usuarios demo (la misma de datos-demo.ts)
 *   MANUAL_SOLO        → opcional: nombres de captura separados por comas (para rehacer algunas)
 *
 * Uso: PLAYWRIGHT_BROWSERS_PATH=0 pnpm --filter @citec/api exec tsx ../../scripts/manual/capturas.ts
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from 'playwright';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const requireApi = createRequire(join(RAIZ, 'apps/api/package.json'));
process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0';
const { chromium } = requireApi('playwright') as typeof import('playwright');

const WEB = process.env.MANUAL_WEB ?? 'http://localhost:5320';
const API = process.env.MANUAL_API ?? 'http://localhost:3320/api';
const CLAVE = process.env.MANUAL_CLAVE_DEMO;
const SOLO = new Set((process.env.MANUAL_SOLO ?? '').split(',').filter(Boolean));
const SALIDA = join(RAIZ, 'docs/manual/img');

if (!CLAVE) throw new Error('Define MANUAL_CLAVE_DEMO (la clave de los usuarios demo)');
mkdirSync(SALIDA, { recursive: true });

const ESCRITORIO = { width: 1440, height: 900 };
const CELULAR = { width: 390, height: 844 };
const ANCHO_PREVALORIZACION = { width: 1680, height: 900 };
/** Alto máximo de una captura de página completa (las tablas largas se recortan). */
const ALTO_MAXIMO = 1800;

// ───────────────────────────── Utilidades ─────────────────────────────

async function token(usuario: string): Promise<string> {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario, clave: CLAVE }),
  });
  if (!r.ok) throw new Error(`No se pudo ingresar como ${usuario}`);
  return ((await r.json()) as { accessToken: string }).accessToken;
}

/** Id del servicio por su OT (la búsqueda de la bolsa). */
async function idPorOt(acceso: string, ot: string): Promise<number> {
  const r = await fetch(`${API}/servicios?q=${ot}`, {
    headers: { Authorization: `Bearer ${acceso}` },
  });
  const datos = (await r.json()) as { datos: { id: number; ot: string }[] };
  const servicio = datos.datos.find((s) => s.ot === ot);
  if (!servicio) throw new Error(`No existe la OT ${ot} en la base del manual`);
  return servicio.id;
}

/** Espera a que terminen las cargas: red en reposo y sin esqueletos de carga. */
async function esperar(page: Page) {
  await page.waitForLoadState('networkidle');
  await page
    .waitForFunction(() => document.querySelectorAll('[aria-busy="true"]').length === 0, null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  await page.waitForTimeout(500);
}

async function capturar(
  page: Page,
  nombre: string,
  opciones: { completa?: boolean; selector?: string; altoMaximo?: number } = {},
) {
  if (SOLO.size > 0 && !SOLO.has(nombre)) return;
  await esperar(page);
  const ruta = join(SALIDA, `${nombre}.png`);
  if (opciones.selector) {
    await page.locator(opciones.selector).first().screenshot({ path: ruta });
  } else if (opciones.completa) {
    // El contenido desplazable es <main>, no la ventana: se mide y se agranda el viewport.
    const alto = await page.evaluate(() => {
      const main = document.querySelector('main');
      const extra = main ? main.scrollHeight - main.clientHeight : 0;
      return document.documentElement.clientHeight + Math.max(0, extra);
    });
    const anterior = page.viewportSize()!;
    const maximo = opciones.altoMaximo ?? ALTO_MAXIMO;
    await page.setViewportSize({ width: anterior.width, height: Math.min(alto, maximo) });
    await page.waitForTimeout(300);
    await page.screenshot({ path: ruta });
    await page.setViewportSize(anterior);
  } else {
    await page.screenshot({ path: ruta });
  }
  console.log(`  ✓ ${nombre}`);
}

async function ir(page: Page, ruta: string) {
  await page.goto(`${WEB}${ruta}`);
  await esperar(page);
}

async function iniciarSesion(page: Page, usuario: string) {
  await page.goto(`${WEB}/login`);
  await page.getByLabel('Usuario').fill(usuario);
  await page.getByLabel('Contraseña', { exact: true }).fill(CLAVE!);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  await esperar(page);
}

async function nuevaPagina(navegador: Browser, viewport = ESCRITORIO) {
  const contexto = await navegador.newContext({
    viewport,
    deviceScaleFactor: 1,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    ...(viewport === CELULAR ? { isMobile: true, hasTouch: true } : {}),
  });
  return contexto.newPage();
}

/** Elige una opción de un `Select` (Radix) por su etiqueta visible. */
async function elegir(page: Page, etiqueta: string, opcion: string | RegExp) {
  await page.getByRole('combobox', { name: etiqueta }).first().click();
  await page.getByRole('option', { name: opcion }).first().click();
}

// ───────────────────────────── Recorrido ─────────────────────────────

async function main() {
  // `--lang` para que los campos de fecha nativos se vean como dd/mm/aaaa, igual que en un
  // navegador en español.
  const navegador = await chromium.launch({ args: ['--lang=es-PE'] });
  const acceso = await token('gerencia.demo');
  const ids = {
    l2: await idPorOt(acceso, '50010002'),
    l3: await idPorOt(acceso, '50010003'),
    l5: await idPorOt(acceso, '50010005'),
    l6: await idPorOt(acceso, '50010006'),
    l7: await idPorOt(acceso, '50010007'),
    l8: await idPorOt(acceso, '50010008'),
    l9: await idPorOt(acceso, '50010009'),
    n4: await idPorOt(acceso, '50020004'),
  };

  try {
    console.log('Escritorio · Gerencia');
    const page = await nuevaPagina(navegador);

    // Inicio de sesión: solo el usuario escrito, nunca la contraseña.
    await page.goto(`${WEB}/login`);
    await page.getByLabel('Usuario').fill('gerencia.demo');
    await capturar(page, '01-login');

    await iniciarSesion(page, 'gerencia.demo');
    await capturar(page, '02-inicio', { completa: true });

    await page.getByRole('button', { name: /^Cuenta de/ }).click();
    await page.waitForTimeout(300);
    await capturar(page, '03-menu-usuario');
    await page.keyboard.press('Escape');

    await ir(page, '/servicios');
    await capturar(page, '04-bolsa', { completa: true });

    // Nuevo servicio: instalación → actividad → OT; el código de acta se arma solo.
    await page.getByRole('button', { name: 'Nuevo servicio' }).click();
    await page.getByLabel('N.° de instalación').fill('69000101');
    await page.getByLabel('N.° de instalación').press('Enter');
    await esperar(page);
    await elegir(page, 'Actividad principal', 'Mantenimiento preventivo');
    await page.getByLabel(/^OT/).fill('50010010');
    await page.getByLabel('Fecha límite').fill('2026-12-18');
    await page.getByLabel(/^OT/).click();
    await capturar(page, '05-nuevo-servicio', { selector: '[role="dialog"]' });
    await page.keyboard.press('Escape');

    await ir(page, `/servicios/${ids.l9}`);
    await capturar(page, '06-ficha-resumen', { completa: true });

    await ir(page, `/servicios/${ids.l8}?pestana=ejecucion`);
    await capturar(page, '07-ficha-ejecucion', { completa: true });

    await ir(page, `/servicios/${ids.l7}?pestana=valorizacion`);
    await capturar(page, '08-ficha-valorizacion', { completa: true });

    // La ficha de prevalorización necesita más ancho: a 1440 px el panel de totales se corta.
    await page.setViewportSize(ANCHO_PREVALORIZACION);
    await ir(page, `/servicios/${ids.l2}/prevalorizacion`);
    await capturar(page, '09-prevalorizacion', { completa: true });

    await ir(page, `/servicios/${ids.l7}/prevalorizacion`);
    await capturar(page, '10-prevalorizacion-cerrada', { completa: true });
    await page.setViewportSize(ESCRITORIO);

    await ir(page, '/programacion');
    await elegir(page, 'Base', 'Lima');
    await capturar(page, '11-gantt', { completa: true });

    await ir(page, '/programacion/nota');
    await elegir(page, 'Base', 'Lima');
    await capturar(page, '12-nota-diaria', { completa: true });

    await ir(page, '/programacion/requerimiento');
    await capturar(page, '13-requerimiento', { completa: true });

    await ir(page, '/reportes');
    await capturar(page, '14-reportes', { completa: true });

    for (const [ruta, nombre] of [
      ['/maestros/instalaciones', '15-instalaciones'],
      ['/maestros/cuadrillas', '16-cuadrillas'],
      ['/maestros/actividades', '17-actividades'],
      ['/maestros/materiales', '18-materiales'],
      ['/maestros/catalogos', '19-catalogos'],
      ['/maestros/parametros', '20-parametros'],
      ['/maestros/tipo-de-cambio', '21-tipo-de-cambio'],
      ['/admin/usuarios', '22-usuarios'],
      ['/admin/bitacora', '23-bitacora'],
      ['/admin/notificaciones', '24-notificaciones'],
    ] as const) {
      await ir(page, ruta);
      await capturar(page, nombre, { completa: true, altoMaximo: 1300 });
    }
    await page.context().close();

    console.log('Escritorio · Coordinación');
    const coord = await nuevaPagina(navegador);
    await iniciarSesion(coord, 'coordinacion.demo');
    await ir(coord, `/servicios/${ids.l6}?pestana=valorizacion`);
    await capturar(coord, '25-por-validar', { completa: true });
    const validar = coord.getByRole('button', { name: 'Validar', exact: true });
    if (await validar.count()) {
      await validar.first().click();
      await capturar(coord, '26-dialogo-validar', { selector: '[role="dialog"]' });
      await coord.keyboard.press('Escape');
    }
    await ir(coord, `/servicios/${ids.n4}?pestana=valorizacion`);
    await capturar(coord, '27-observada', { completa: true });
    await coord.context().close();

    console.log('Escritorio · Analista de Lima');
    const analista = await nuevaPagina(navegador);
    await iniciarSesion(analista, 'analista.lima');
    await capturar(analista, '28-inicio-analista', { completa: true });
    await ir(analista, `/servicios/${ids.l6}?pestana=ejecucion`);
    await capturar(analista, '29-ejecucion-adicional-autorizado', { completa: true });
    await ir(analista, `/servicios/${ids.l3}?pestana=ejecucion`);
    await capturar(analista, '34-ejecucion-programado', { completa: true, altoMaximo: 1100 });
    await ir(analista, `/servicios/${ids.l8}?pestana=ejecucion`);
    await analista.getByRole('button', { name: 'Nuevo adicional' }).click();
    await capturar(analista, '35-dialogo-nuevo-adicional', { selector: '[role="dialog"]' });
    await analista.keyboard.press('Escape');
    await ir(analista, `/servicios/${ids.l5}`);
    await analista.getByRole('button', { name: 'Reprogramar' }).click();
    await capturar(analista, '36-dialogo-reprogramar', { selector: '[role="dialog"]' });
    await analista.keyboard.press('Escape');
    await analista.context().close();

    console.log('Celular');
    const movil = await nuevaPagina(navegador, CELULAR);
    await movil.goto(`${WEB}/login`);
    await capturar(movil, '30-movil-login');
    await iniciarSesion(movil, 'analista.lima');
    await capturar(movil, '31-movil-inicio');
    await ir(movil, '/programacion/nota');
    await elegir(movil, 'Base', 'Lima');
    await capturar(movil, '32-movil-nota', { completa: true });
    await ir(movil, '/servicios');
    await capturar(movil, '33-movil-bolsa');
    await movil.context().close();
  } finally {
    await navegador.close();
  }
}

await main();
