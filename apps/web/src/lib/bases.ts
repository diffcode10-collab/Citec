import { useMemo, useState } from 'react';
import { useAuth } from './auth';
import { useBases, type Base } from './datos';
import { esRolGlobal } from './permisos';

/**
 * Bases que el usuario puede ver: todas para los roles globales y, para los demás, las suyas.
 * `GET /bases` devuelve todas las activas, por eso se filtra aquí.
 */
export function useBasesVisibles(): {
  lista: Base[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
} {
  const { usuario } = useAuth();
  const bases = useBases();
  const lista = useMemo(() => {
    const todas = bases.data ?? [];
    if (!usuario) return [];
    if (esRolGlobal(usuario.rol)) return todas;
    const propias: readonly string[] = usuario.bases;
    return todas.filter((base) => propias.includes(base.codigo));
  }, [bases.data, usuario]);
  return { lista, isLoading: bases.isLoading, isError: bases.isError, error: bases.error };
}

/** Valor de «Todas las bases» en los selectores de base. */
export const TODAS_LAS_BASES = 'todas';

/**
 * Filtro de base de una pantalla (REQ-143): arranca en «Todas las bases» y, para el usuario de
 * una sola base, en la suya. Una base recordada que ya no puede ver vuelve al valor inicial.
 */
export function useFiltroBase(recordada: number | null = null) {
  const bases = useBasesVisibles();
  const [baseId, setBaseId] = useState<number | null>(recordada);
  const { lista } = bases;
  const elegida =
    lista.find((b) => b.id === baseId) ?? (lista.length === 1 ? (lista[0] ?? null) : null);
  return {
    bases,
    /** La base elegida; `null` = todas las del usuario. */
    elegida,
    /** Las bases a mostrar: la elegida o todas. */
    mostradas: useMemo(() => (elegida ? [elegida] : lista), [elegida, lista]),
    setBaseId,
  };
}
