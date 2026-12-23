import { FileSpreadsheetIcon, FileTextIcon, LoaderCircleIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { mensajeDeError } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  descargarDocumentoVersion,
  ETIQUETA_ESTADO_VERSION,
  ETIQUETA_ORIGEN,
  type EstadoVersion,
  type FormatoDocumento,
} from '@/lib/valorizacion';

/** Piezas pequeñas que comparten la pestaña «Valorización» y la pantalla de prevalorización. */

const COLOR_ESTADO: Record<EstadoVersion, string> = {
  BORRADOR: 'bg-secondary text-secondary-foreground',
  PRELIMINAR: 'border-border text-foreground',
  EN_ACTUALIZACION: 'bg-info-fondo text-info',
  POR_VALIDAR: 'bg-advertencia-fondo text-advertencia',
  OBSERVADA: 'bg-error-fondo text-error',
  FINAL: 'bg-exito-fondo text-exito',
};

export function EstadoVersionBadge({
  estado,
  className,
}: {
  estado: EstadoVersion;
  className?: string;
}) {
  return (
    <span
      data-estado-version={estado}
      className={cn(
        'inline-flex w-fit shrink-0 items-center rounded-full border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        COLOR_ESTADO[estado],
        className,
      )}
    >
      {ETIQUETA_ESTADO_VERSION[estado]}
    </span>
  );
}

/**
 * Marca del origen de una línea (solo los que no son de la prevalorización original). Las del
 * registro diario dicen de qué día vienen: «Registro diario · Día 2» (REQ-058).
 */
export function OrigenBadge({ origen, dia }: { origen: string; dia?: number | null }) {
  const base = ETIQUETA_ORIGEN[origen];
  if (!base) return null;
  const etiqueta = origen === 'REGISTRO_DIARIO' && dia ? `${base} · Día ${dia}` : base;
  return (
    <span
      data-origen={origen}
      className="ml-2 inline-flex items-center rounded-sm bg-info-fondo px-1.5 py-0.5 align-middle text-[0.6875rem] font-medium text-info"
    >
      {etiqueta}
    </span>
  );
}

/** Botones «Descargar PDF» y «Descargar Excel» de una versión. */
export function BotonesDescarga({
  version,
  codigoActa,
  tamano = 'sm',
  className,
}: {
  version: { id: number; numero: number; numeroCotizacion?: string | null; estado?: string };
  /** Da nombre al archivo si la versión aún no tiene número de cotización. */
  codigoActa?: string;
  tamano?: 'sm' | 'xs';
  className?: string;
}) {
  const [descargando, setDescargando] = useState<FormatoDocumento | null>(null);

  async function descargar(formato: FormatoDocumento) {
    setDescargando(formato);
    try {
      await descargarDocumentoVersion(version, formato, codigoActa);
    } catch (error) {
      toast.error(mensajeDeError(error));
    } finally {
      setDescargando(null);
    }
  }

  const sufijo = ` de la versión ${version.numero}`;
  return (
    <div className={cn('flex flex-wrap gap-2', className)}>
      <Button
        type="button"
        variant="outline"
        size={tamano}
        disabled={descargando !== null}
        aria-label={`Descargar PDF${sufijo}`}
        onClick={() => void descargar('pdf')}
      >
        {descargando === 'pdf' ? (
          <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
        ) : (
          <FileTextIcon aria-hidden="true" />
        )}
        Descargar PDF
      </Button>
      <Button
        type="button"
        variant="outline"
        size={tamano}
        disabled={descargando !== null}
        aria-label={`Descargar Excel${sufijo}`}
        onClick={() => void descargar('excel')}
      >
        {descargando === 'excel' ? (
          <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
        ) : (
          <FileSpreadsheetIcon aria-hidden="true" />
        )}
        Descargar Excel
      </Button>
    </div>
  );
}

export function ErrorRaiz({ mensaje }: { mensaje: string | undefined }) {
  if (!mensaje) return null;
  return (
    <p role="alert" className="rounded-md bg-error-fondo px-3 py-2 text-sm text-error">
      {mensaje}
    </p>
  );
}

/** Fila «etiqueta: valor» para resúmenes de montos dentro de diálogos. */
export function FilaMonto({
  etiqueta,
  valor,
  fuerte = false,
}: {
  etiqueta: string;
  valor: string;
  fuerte?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className={fuerte ? 'font-medium' : 'text-muted-foreground'}>{etiqueta}</dt>
      <dd className={cn('cifras', fuerte && 'font-semibold')}>{valor}</dd>
    </div>
  );
}
