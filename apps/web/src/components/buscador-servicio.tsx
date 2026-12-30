import type { EstadoServicio } from '@citec/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { BuscadorOpciones } from '@/components/buscador-opciones';
import { api } from '@/lib/api';

/** Servicio de `GET /gastos/servicios`. */
export interface ServicioOpcion {
  id: number;
  codigoActa: string;
  instalacion: string;
  cliente: string;
  estado: EstadoServicio;
  base: { id: number; nombre: string };
  /** REQ-140: aún no se inicia, así que el gasto puede ser previsto. */
  admitePrevisto: boolean;
}

export type ServicioElegido = Pick<
  ServicioOpcion,
  'id' | 'codigoActa' | 'instalacion' | 'cliente'
> &
  Partial<Pick<ServicioOpcion, 'base' | 'admitePrevisto'>>;

const etiquetaDe = (s: ServicioElegido) => `${s.codigoActa} · ${s.instalacion} · ${s.cliente}`;

/**
 * Busca un servicio por código de acta, N.° de instalación o cliente (REQ-139). Pregunta al
 * servidor mientras se escribe; sin escribir, muestra los más recientes. Incluye los ya ejecutados.
 */
export function BuscadorServicio({
  valor,
  onCambiar,
  ...props
}: {
  id: string;
  valor: ServicioElegido | null;
  onCambiar: (servicio: ServicioElegido | null) => void;
  disabled?: boolean;
  'aria-describedby'?: string;
}) {
  const [texto, setTexto] = useState('');
  const q = useDeferredValue(texto.trim());
  const consulta = useQuery({
    queryKey: ['gastos', 'servicios', q],
    queryFn: () => api.get<ServicioOpcion[]>('/gastos/servicios', { query: { q } }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const servicios: ServicioElegido[] = [...(consulta.data ?? [])];
  if (valor && !servicios.some((s) => s.id === valor.id)) servicios.unshift(valor);
  return (
    <BuscadorOpciones
      {...props}
      opciones={servicios.map((s) => ({ valor: String(s.id), etiqueta: etiquetaDe(s) }))}
      valor={valor ? String(valor.id) : null}
      onCambiar={(id) => onCambiar(servicios.find((s) => String(s.id) === id) ?? null)}
      onEscribir={setTexto}
      placeholder="Acta, instalación o cliente"
      textoVacio={
        consulta.isError
          ? 'No se pudo buscar. Inténtalo de nuevo.'
          : consulta.isFetching || q !== texto.trim()
            ? 'Buscando…'
            : 'Ningún servicio coincide con lo escrito.'
      }
    />
  );
}
