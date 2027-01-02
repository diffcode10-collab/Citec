import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router';
import { esEstadoLiquidacion, type EstadoLiquidacion } from '@citec/shared';
import type { ReactNode } from 'react';
import { AppShell } from '@/layouts/app-shell';
import { useAuth } from '@/lib/auth';
import { debeCambiarClave, obtenerSesion } from '@/lib/sesion';
import { useMisModulos } from '@/lib/modulos';
import { moduloDeRuta, rolPuedeVer } from '@/navegacion';
import { AccesoRestringido, PaginaCuenta } from '@/pages/cuenta';
import { PaginaLogin } from '@/pages/login';
import { PaginaRecuperar } from '@/pages/recuperar';
import { PaginaBitacora } from '@/pages/admin/bitacora';
import { PaginaNotificaciones } from '@/pages/admin/notificaciones';
import { PaginaUsuarios } from '@/pages/admin/usuarios';
import { PaginaActividades } from '@/pages/maestros/actividades';
import { PaginaCatalogos } from '@/pages/maestros/catalogos';
import { PaginaCuadrillas } from '@/pages/maestros/cuadrillas';
import { PaginaVehiculos } from '@/pages/maestros/vehiculos';
import { PaginaFichaInstalacion } from '@/pages/maestros/ficha-instalacion';
import { PaginaInstalaciones } from '@/pages/maestros/instalaciones';
import { PaginaMateriales } from '@/pages/maestros/materiales';
import { PaginaStock } from '@/pages/maestros/stock';
import { PaginaParametros } from '@/pages/maestros/parametros';
import { PaginaTipoCambio } from '@/pages/maestros/tipo-de-cambio';
import { PaginaEditorActa } from '@/pages/acta-liquidacion/editor';
import { PaginaFirmantes } from '@/pages/acta-liquidacion/firmantes';
import { PaginaActasLiquidacion } from '@/pages/acta-liquidacion/lista';
import { PaginaPlantillasInforme } from '@/pages/acta-liquidacion/plantillas';
import { PaginaDetalleHomologacion } from '@/pages/homologacion/detalle';
import { PaginaHomologacion } from '@/pages/homologacion/lista';
import { PaginaInicio } from '@/pages/inicio';
import { PaginaAltaGuiada } from '@/pages/operaciones/alta-guiada';
import { NoEncontrada } from '@/pages/no-encontrada';
import { PaginaImportarAsignados } from '@/pages/operaciones/importar-asignados';
import { PaginaAlmacen } from '@/pages/almacen/almacen';
import { PaginaProgramacion } from '@/pages/programacion/gantt';
import { PaginaNotaDiaria } from '@/pages/programacion/nota';
import { PaginaPlanAccion } from '@/pages/programacion/plan-accion';
import { PaginaPlanSemanal } from '@/pages/programacion/plan-semanal';
import { PaginaRequerimientoMateriales } from '@/pages/programacion/requerimiento';
import { PaginaReportes } from '@/pages/reportes';
import { PaginaReportePersonal } from '@/pages/reportes/personal';
import { PaginaAdministrativo } from '@/pages/administrativo/administrativo';
import { PaginaGastos } from '@/pages/gastos/gastos';
import { PaginaBolsa } from '@/pages/servicios/bolsa';
import { PaginaFichaServicio, PESTANAS_FICHA, type PestanaFicha } from '@/pages/servicios/ficha';
import { PaginaPrevalorizacion } from '@/pages/servicios/prevalorizacion';

const rutaRaiz = createRootRoute({ component: Outlet, notFoundComponent: NoEncontrada });

const rutaLogin = createRoute({
  getParentRoute: () => rutaRaiz,
  path: '/login',
  validateSearch: (busqueda: Record<string, unknown>): { redirect?: string } =>
    typeof busqueda.redirect === 'string' ? { redirect: busqueda.redirect } : {},
  beforeLoad: () => {
    if (obtenerSesion().usuario) throw redirect({ to: '/' });
  },
  component: function RutaLogin() {
    const { redirect: destino } = rutaLogin.useSearch();
    return <PaginaLogin destino={destino} />;
  },
});

/** «Olvidé mi contraseña» (REQ-128). */
const rutaRecuperar = createRoute({
  getParentRoute: () => rutaRaiz,
  path: '/recuperar',
  component: PaginaRecuperar,
});

/**
 * Todo lo que cuelga de aquí exige sesión: sin ella se va a `/login` y luego se vuelve.
 * Si el usuario debe cambiar su clave (nuevo, restablecida o admin inicial), solo puede
 * estar en `/cuenta`; cualquier otra ruta lo lleva allí y, tras cambiarla, vuelve.
 */
const rutaApp = createRoute({
  getParentRoute: () => rutaRaiz,
  id: 'app',
  beforeLoad: ({ location }) => {
    const { usuario } = obtenerSesion();
    if (!usuario) {
      throw redirect({
        to: '/login',
        search: location.href === '/' ? {} : { redirect: location.href },
      });
    }
    if (debeCambiarClave(usuario) && location.pathname !== '/cuenta') {
      throw redirect({
        to: '/cuenta',
        search: location.href === '/' ? {} : { redirect: location.href },
      });
    }
  },
  component: AppShell,
});

/**
 * Ruta con una pantalla real. Si el menú la restringe a ciertos roles (`roles` en
 * `navegacion.ts`), quien entre por URL sin permiso ve un aviso en vez del 403 de la API.
 */
function pantalla<TRuta extends string>(path: TRuta, Componente: () => ReactNode) {
  return createRoute({
    getParentRoute: () => rutaApp,
    path,
    component: function PantallaConPermiso() {
      const { usuario } = useAuth();
      const { modulos, cargando } = useMisModulos();
      // Módulo restringido (REQ-096): hasta saber los permisos no se muestra ni el aviso.
      if (usuario && moduloDeRuta(path) && cargando) return null;
      if (usuario && !rolPuedeVer(usuario.rol, path, modulos)) return <AccesoRestringido />;
      return <Componente />;
    },
  });
}

/** «Mi cuenta»: datos del usuario y cambio de contraseña (obligatorio si `debeCambiarClave`). */
const rutaCuenta = createRoute({
  getParentRoute: () => rutaApp,
  path: '/cuenta',
  validateSearch: (busqueda: Record<string, unknown>): { redirect?: string } =>
    typeof busqueda.redirect === 'string' ? { redirect: busqueda.redirect } : {},
  component: function RutaCuenta() {
    const { redirect: destino } = rutaCuenta.useSearch();
    return <PaginaCuenta destino={destino} />;
  },
});

/**
 * Ficha de prevalorización de un servicio concreto. El id viaja en la ruta
 * (`/servicios/123/prevalorizacion`); se llega desde la bolsa, no desde el menú.
 */
const rutaPrevalorizacion = createRoute({
  getParentRoute: () => rutaApp,
  path: '/servicios/$servicioId/prevalorizacion',
  component: function RutaPrevalorizacion() {
    const { servicioId } = rutaPrevalorizacion.useParams();
    return <PaginaPrevalorizacion servicioId={Number(servicioId)} />;
  },
});

/**
 * Ficha de un servicio (`/servicios/123`). La pestaña viaja en la búsqueda
 * (`?pestana=ejecucion`) para poder enlazarla; sin ella se abre «Resumen».
 */
const rutaFichaServicio = createRoute({
  getParentRoute: () => rutaApp,
  path: '/servicios/$servicioId',
  validateSearch: (busqueda: Record<string, unknown>): { pestana?: PestanaFicha } =>
    PESTANAS_FICHA.includes(busqueda.pestana as PestanaFicha) && busqueda.pestana !== 'resumen'
      ? { pestana: busqueda.pestana as PestanaFicha }
      : {},
  component: function RutaFichaServicio() {
    const { servicioId } = rutaFichaServicio.useParams();
    const { pestana } = rutaFichaServicio.useSearch();
    const navigate = rutaFichaServicio.useNavigate();
    return (
      <PaginaFichaServicio
        servicioId={Number(servicioId)}
        pestana={pestana ?? 'resumen'}
        onPestana={(nueva) =>
          void navigate({
            search: nueva === 'resumen' ? {} : { pestana: nueva },
            replace: true,
          })
        }
      />
    );
  },
});

/**
 * Bolsa de servicios. `?liquidacion=POR_ENVIAR` (u otro estado de liquidación) la abre ya
 * filtrada: así enlaza el panel de inicio con las actas por enviar (REQ-068).
 */
const rutaBolsa = createRoute({
  getParentRoute: () => rutaApp,
  path: '/servicios',
  // El router mezcla la búsqueda cruda con la validada: un valor desconocido se pisa con
  // `undefined` en vez de omitirse.
  validateSearch: (busqueda: Record<string, unknown>): { liquidacion?: EstadoLiquidacion } => ({
    liquidacion: esEstadoLiquidacion(busqueda.liquidacion) ? busqueda.liquidacion : undefined,
  }),
  component: function RutaBolsa() {
    const { usuario } = useAuth();
    const { liquidacion } = rutaBolsa.useSearch();
    if (usuario && !rolPuedeVer(usuario.rol, '/servicios')) return <AccesoRestringido />;
    return <PaginaBolsa liquidacionInicial={liquidacion} />;
  },
});

/**
 * Inicio. El SOMA no ve el tablero (montos): su inicio es el módulo de Homologación (REQ-056).
 */
const rutaInicio = createRoute({
  getParentRoute: () => rutaApp,
  path: '/',
  beforeLoad: () => {
    if (obtenerSesion().usuario?.rol === 'SOMA') throw redirect({ to: '/homologacion' });
  },
  component: PaginaInicio,
});

/** Ficha de una instalación (`/instalaciones/123`, REQ-121). */
const rutaFichaInstalacion = createRoute({
  getParentRoute: () => rutaApp,
  path: '/instalaciones/$instalacionId',
  component: function RutaFichaInstalacion() {
    const { instalacionId } = rutaFichaInstalacion.useParams();
    return <PaginaFichaInstalacion key={instalacionId} instalacionId={Number(instalacionId)} />;
  },
});

/** Homologación de un servicio (`/homologacion/123`): requisitos, estado y comentarios. */
const rutaDetalleHomologacion = createRoute({
  getParentRoute: () => rutaApp,
  path: '/homologacion/$servicioId',
  component: function RutaDetalleHomologacion() {
    const { servicioId } = rutaDetalleHomologacion.useParams();
    const { usuario } = useAuth();
    // Mismos roles que la lista (`/homologacion` en el menú).
    if (usuario && !rolPuedeVer(usuario.rol, '/homologacion')) return <AccesoRestringido />;
    return <PaginaDetalleHomologacion servicioId={Number(servicioId)} />;
  },
});

/** Pantallas del módulo «Acta de liquidación» sin entrada propia en el menú (REQ-099). */
function ConPermisoDeActa({ children }: { children: ReactNode }) {
  const { usuario } = useAuth();
  const { modulos, cargando } = useMisModulos();
  if (usuario && cargando) return null;
  if (usuario && !rolPuedeVer(usuario.rol, '/acta-liquidacion', modulos)) {
    return <AccesoRestringido />;
  }
  return <>{children}</>;
}

/** Armado del expediente de un servicio (`/acta-liquidacion/123`). */
const rutaEditorActa = createRoute({
  getParentRoute: () => rutaApp,
  path: '/acta-liquidacion/$servicioId',
  component: function RutaEditorActa() {
    const { servicioId } = rutaEditorActa.useParams();
    return (
      <ConPermisoDeActa>
        <PaginaEditorActa servicioId={Number(servicioId)} />
      </ConPermisoDeActa>
    );
  },
});

const rutaFirmantes = createRoute({
  getParentRoute: () => rutaApp,
  path: '/acta-liquidacion/firmantes',
  component: function RutaFirmantes() {
    return (
      <ConPermisoDeActa>
        <PaginaFirmantes />
      </ConPermisoDeActa>
    );
  },
});

const rutaPlantillasInforme = createRoute({
  getParentRoute: () => rutaApp,
  path: '/acta-liquidacion/plantillas',
  component: function RutaPlantillasInforme() {
    return (
      <ConPermisoDeActa>
        <PaginaPlantillasInforme />
      </ConPermisoDeActa>
    );
  },
});

const arbolDeRutas = rutaRaiz.addChildren([
  rutaLogin,
  rutaRecuperar,
  rutaApp.addChildren([
    rutaInicio,
    rutaCuenta,
    rutaBolsa,
    pantalla('/homologacion', PaginaHomologacion),
    rutaDetalleHomologacion,
    pantalla('/acta-liquidacion', PaginaActasLiquidacion),
    rutaFirmantes,
    rutaPlantillasInforme,
    rutaEditorActa,
    pantalla('/operaciones', PaginaAltaGuiada),
    // Parte del flujo de servicios: no tienen entrada propia en el menú.
    rutaFichaServicio,
    rutaFichaInstalacion,
    rutaPrevalorizacion,
    pantalla('/operaciones/importar', PaginaImportarAsignados),
    pantalla('/programacion', PaginaProgramacion),
    pantalla('/programacion/plan-semanal', PaginaPlanSemanal),
    pantalla('/programacion/plan-accion', PaginaPlanAccion),
    pantalla('/programacion/nota', PaginaNotaDiaria),
    pantalla('/almacen', PaginaAlmacen),
    pantalla('/programacion/requerimiento', PaginaRequerimientoMateriales),
    pantalla('/reportes', PaginaReportes),
    pantalla('/reportes/personal', PaginaReportePersonal),
    pantalla('/administrativo', PaginaAdministrativo),
    pantalla('/gastos', PaginaGastos),
    pantalla('/maestros/instalaciones', PaginaInstalaciones),
    pantalla('/maestros/cuadrillas', PaginaCuadrillas),
    pantalla('/maestros/vehiculos', PaginaVehiculos),
    pantalla('/maestros/actividades', PaginaActividades),
    pantalla('/maestros/materiales', PaginaMateriales),
    pantalla('/maestros/stock', PaginaStock),
    pantalla('/maestros/catalogos', PaginaCatalogos),
    pantalla('/maestros/parametros', PaginaParametros),
    pantalla('/maestros/tipo-de-cambio', PaginaTipoCambio),
    pantalla('/admin/usuarios', PaginaUsuarios),
    pantalla('/admin/bitacora', PaginaBitacora),
    pantalla('/admin/notificaciones', PaginaNotificaciones),
  ]),
]);

export function crearRouter(opciones: { history?: RouterHistory } = {}) {
  return createRouter({
    routeTree: arbolDeRutas,
    history: opciones.history,
    defaultPreload: 'intent',
    scrollRestoration: true,
  });
}

export type RouterApp = ReturnType<typeof crearRouter>;

declare module '@tanstack/react-router' {
  interface Register {
    router: RouterApp;
  }
}
