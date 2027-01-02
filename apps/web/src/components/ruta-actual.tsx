import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';

/**
 * Título de la página abierta (REQ-162). Lo anuncia `PageHeader` y lo lee la ruta de la barra
 * superior: las fichas cuelgan de una entrada del menú, pero no están en él.
 */
const ContextoTitulo = createContext<{
  titulo: string | null;
  anunciar: (titulo: string | null) => void;
} | null>(null);

export function ProveedorTitulo({ children }: { children: ReactNode }) {
  const [titulo, anunciar] = useState<string | null>(null);
  const valor = useMemo(() => ({ titulo, anunciar }), [titulo]);
  return <ContextoTitulo value={valor}>{children}</ContextoTitulo>;
}

export function useTituloDePagina(): string | null {
  return useContext(ContextoTitulo)?.titulo ?? null;
}

export function useAnunciarTitulo(titulo: string) {
  const anunciar = useContext(ContextoTitulo)?.anunciar;
  useLayoutEffect(() => {
    anunciar?.(titulo);
    return () => anunciar?.(null);
  }, [anunciar, titulo]);
}
