import { Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import type { Browser } from 'playwright';

/** Tiempo máximo de un render (cargar el HTML y generar el PDF). */
export const TIEMPO_MAXIMO_PDF_MS = 30_000;

export interface OpcionesPdf {
  /** A4 horizontal (grillas semanales). Por defecto, vertical. */
  horizontal?: boolean;
  /** Texto del pie de página, a la izquierda del número de página (se escapa aquí). */
  pie?: string;
  /** Sin pie de página ni numeración (expediente del acta: se une con otros PDF). */
  sinPie?: boolean;
}

const escaparPie = (texto: string) =>
  texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Motor de PDF: plantillas HTML (CSS en línea, sin red) impresas con Chromium headless.
 *
 * - El navegador se lanza bajo demanda, se reutiliza y se cierra al apagar el módulo.
 * - Un render a la vez (cola simple): el VPS de producción tiene 2 vCPU.
 * - Cada render usa un contexto nuevo, sin JavaScript y sin acceso a la red.
 * - Chromium vive dentro de `node_modules` (`PLAYWRIGHT_BROWSERS_PATH=0`); por eso Playwright se
 *   importa de forma diferida, cuando el `.env` ya está cargado.
 */
@Injectable()
export class PdfService implements OnModuleDestroy {
  private readonly logger = new Logger(PdfService.name);
  private navegador: Promise<Browser> | null = null;
  private cola: Promise<unknown> = Promise.resolve();

  /** Encola el render y devuelve el PDF cuando le toque. */
  generar(html: string, opciones: OpcionesPdf = {}): Promise<Buffer> {
    const tarea = this.cola.then(() => this.renderizar(html, opciones));
    this.cola = tarea.catch(() => undefined);
    return tarea;
  }

  async onModuleDestroy(): Promise<void> {
    await this.cerrarNavegador();
  }

  private async renderizar(html: string, opciones: OpcionesPdf): Promise<Buffer> {
    const navegador = await this.obtenerNavegador();
    const contexto = await navegador.newContext({ javaScriptEnabled: false });
    let temporizador: NodeJS.Timeout | undefined;
    try {
      const trabajo = (async () => {
        const pagina = await contexto.newPage();
        // Nada sale a la red: el logo y los estilos van embebidos en el HTML.
        await pagina.route('**/*', (ruta) =>
          ruta.request().url().startsWith('data:') ? ruta.continue() : ruta.abort(),
        );
        await pagina.setContent(html, { waitUntil: 'load', timeout: TIEMPO_MAXIMO_PDF_MS });
        const pie = escaparPie(opciones.pie ?? '');
        return pagina.pdf({
          format: 'A4',
          landscape: opciones.horizontal ?? false,
          printBackground: true,
          margin: { top: '10mm', bottom: '14mm', left: '10mm', right: '10mm' },
          displayHeaderFooter: !opciones.sinPie,
          headerTemplate: '<span></span>',
          footerTemplate: `<div style="width:100%;font-size:7px;color:#666;padding:0 10mm;display:flex;justify-content:space-between;font-family:Arial,Helvetica,sans-serif"><span>${pie}</span><span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`,
        });
      })();
      const limite = new Promise<never>((_, rechazar) => {
        temporizador = setTimeout(
          () => rechazar(new Error('Tiempo agotado al generar el PDF')),
          TIEMPO_MAXIMO_PDF_MS,
        );
      });
      return await Promise.race([trabajo, limite]);
    } catch (error) {
      this.logger.error(`No se pudo generar el PDF: ${(error as Error).message}`);
      // Un navegador colgado no debe bloquear los siguientes renders.
      await this.cerrarNavegador();
      throw new ServiceUnavailableException(
        'No se pudo generar el PDF en este momento; vuelve a intentarlo',
      );
    } finally {
      clearTimeout(temporizador);
      await contexto.close().catch(() => undefined);
    }
  }

  private obtenerNavegador(): Promise<Browser> {
    if (!this.navegador) {
      const lanzamiento = import('playwright').then(({ chromium }) =>
        chromium.launch({ headless: true, timeout: TIEMPO_MAXIMO_PDF_MS }),
      );
      this.navegador = lanzamiento;
      lanzamiento.then(
        (navegador) =>
          navegador.on('disconnected', () => {
            if (this.navegador === lanzamiento) this.navegador = null;
          }),
        (error: Error) => {
          this.logger.error(`No se pudo iniciar Chromium: ${error.message}`);
          if (this.navegador === lanzamiento) this.navegador = null;
        },
      );
    }
    return this.navegador;
  }

  private async cerrarNavegador(): Promise<void> {
    const actual = this.navegador;
    this.navegador = null;
    if (!actual) return;
    try {
      await (await actual).close();
    } catch {
      // Ya estaba cerrado o nunca llegó a abrir.
    }
  }
}
