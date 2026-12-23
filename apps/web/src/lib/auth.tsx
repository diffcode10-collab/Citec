import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { api, refrescarSesion, type RespuestaSesion } from './api';
import {
  actualizarUsuario,
  establecerSesion,
  limpiarSesion,
  obtenerSesion,
  suscribirSesion,
  type Usuario,
} from './sesion';

export type EstadoSesion = 'cargando' | 'autenticado' | 'anonimo';

export interface ContextoAuth {
  usuario: Usuario | null;
  /** `cargando` mientras se intenta recuperar la sesión al abrir la app. */
  estado: EstadoSesion;
  iniciarSesion: (usuario: string, clave: string) => Promise<Usuario>;
  cerrarSesion: () => Promise<void>;
  /**
   * Cambia la clave del usuario en sesión. La API conserva esta sesión y cierra las demás;
   * al terminar, el usuario en sesión queda con `debeCambiarClave = false`.
   */
  cambiarClave: (claveActual: string, claveNueva: string) => Promise<void>;
}

const Contexto = createContext<ContextoAuth | null>(null);

/** Recupera la sesión con la cookie de refresco (el token de acceso no sobrevive a una recarga). */
async function restaurarSesion(): Promise<void> {
  if (obtenerSesion().usuario) return;
  if (!(await refrescarSesion())) return;
  const { token, usuario } = obtenerSesion();
  if (usuario || !token) return;
  try {
    establecerSesion(token, await api.get<Usuario>('/auth/yo'));
  } catch {
    limpiarSesion();
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const sesion = useSyncExternalStore(suscribirSesion, obtenerSesion);
  const [restaurando, setRestaurando] = useState(() => obtenerSesion().usuario === null);

  useEffect(() => {
    if (!restaurando) return;
    let vigente = true;
    void restaurarSesion().finally(() => {
      if (vigente) setRestaurando(false);
    });
    return () => {
      vigente = false;
    };
    // Solo al montar.
  }, []);

  const valor = useMemo<ContextoAuth>(() => {
    const usuario = sesion.usuario;
    return {
      usuario,
      estado: usuario ? 'autenticado' : restaurando ? 'cargando' : 'anonimo',
      async iniciarSesion(nombreUsuario, clave) {
        const datos = await api.post<Required<RespuestaSesion>>('/auth/login', {
          usuario: nombreUsuario,
          clave,
        });
        establecerSesion(datos.accessToken, datos.usuario);
        return datos.usuario;
      },
      async cambiarClave(claveActual, claveNueva) {
        await api.post('/auth/cambiar-clave', { claveActual, claveNueva });
        actualizarUsuario({ debeCambiarClave: false });
      },
      async cerrarSesion() {
        try {
          await api.post('/auth/logout');
        } catch {
          // Aunque el servidor no responda, la sesión local se cierra igual.
        } finally {
          limpiarSesion();
          queryClient.clear();
        }
      },
    };
  }, [sesion.usuario, restaurando, queryClient]);

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useAuth(): ContextoAuth {
  const contexto = useContext(Contexto);
  if (!contexto) throw new Error('useAuth debe usarse dentro de <AuthProvider>.');
  return contexto;
}
