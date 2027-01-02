import type { ModuloRestringido } from '@citec/shared';
import type { LinkProps } from '@tanstack/react-router';
import {
  ArrowLeftRightIcon,
  BookOpenIcon,
  BoxesIcon,
  BriefcaseIcon,
  Building2Icon,
  CalendarCheck2Icon,
  CalendarDaysIcon,
  CalendarRangeIcon,
  ChartColumnIcon,
  ClipboardListIcon,
  ClipboardPlusIcon,
  DatabaseIcon,
  FileCheck2Icon,
  FileSpreadsheetIcon,
  FileUpIcon,
  HandCoinsIcon,
  HistoryIcon,
  HouseIcon,
  LandmarkIcon,
  ReceiptTextIcon,
  ListChecksIcon,
  ListTodoIcon,
  MailIcon,
  MessageSquareShareIcon,
  PackageIcon,
  PackageOpenIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  SlidersHorizontalIcon,
  TruckIcon,
  UserCogIcon,
  UserRoundCheckIcon,
  UsersIcon,
  WarehouseIcon,
  type LucideIcon,
} from 'lucide-react';
import { ROLES_HOMOLOGACION } from '@/lib/permisos';
import { ROLES, type Rol } from '@/lib/sesion';

export interface EntradaMenu {
  /** Ruta de sus fichas cuando no cuelga de `ruta` (p. ej. `/instalaciones/12`). */
  ficha?: string;
  titulo: string;
  /** Debe existir en `router.tsx`: el tipo lo verifica al compilar. */
  ruta: NonNullable<LinkProps['to']>;
  icono: LucideIcon;
  /**
   * Solo se marca activa con la ruta exacta. Úsalo cuando otra entrada cuelga de esta ruta
   * («Inicio», o «Programación» frente a «Nota diaria»): si no, se resaltan las dos.
   */
  exacta?: boolean;
  /**
   * Si se indica, solo estos roles ven la entrada y la pantalla (el router muestra un aviso
   * a los demás). Debe coincidir con los `@Roles` de lectura de la API, que valida igual.
   */
  roles?: readonly Rol[];
  /**
   * Módulo de acceso restringido (REQ-096): la entrada solo la ven los roles a los que Gerencia
   * les dio el permiso. Coincide con el `@Modulo` de la API.
   */
  modulo?: ModuloRestringido;
}

export interface GrupoMenu {
  /** Sin título: entradas sueltas, siempre visibles. */
  titulo?: string;
  /** Con título, el grupo se despliega y se contrae en el menú. */
  icono?: LucideIcon;
  entradas: EntradaMenu[];
}

/** `true` si la entrada es la pantalla de `pathname`: igual a su ruta, o colgada de ella salvo `exacta`. */
export function entradaActiva(entrada: EntradaMenu, pathname: string): boolean {
  const ruta: string = entrada.ruta;
  if (pathname === ruta) return true;
  if (entrada.ficha && pathname.startsWith(`${entrada.ficha}/`)) return true;
  return !entrada.exacta && ruta !== '/' && pathname.startsWith(`${ruta}/`);
}

/** Una sola entrada del grupo puede estar activa: la de la ruta más específica. */
export function entradaActivaDelMenu(
  grupos: GrupoMenu[],
  pathname: string,
): EntradaMenu | undefined {
  let mejor: EntradaMenu | undefined;
  for (const grupo of grupos) {
    for (const entrada of grupo.entradas) {
      if (entradaActiva(entrada, pathname) && (!mejor || entrada.ruta.length > mejor.ruta.length)) {
        mejor = entrada;
      }
    }
  }
  return mejor;
}

/** Coincide con ROLES_ADMIN de la API: usuarios, bitácora y notificaciones solo los leen ellos. */
const SOLO_ADMIN: readonly Rol[] = ['GERENCIA', 'COORDINACION'];

/** Coincide con ROLES_OPERACION de la API: el alta guiada (REQ-052) solo la usan ellos. */
const OPERACION: readonly Rol[] = ['GERENCIA', 'COORDINACION', 'SUPERVISOR', 'ANALISTA'];

/**
 * Todos menos el SOMA: pantallas con montos (tablero, reportes, tarifas, costos) o que no
 * necesita. El SOMA gestiona la homologación (REQ-056); la API le niega los montos igual.
 */
const SIN_SOMA: readonly Rol[] = ROLES.filter((rol) => rol !== 'SOMA');

/**
 * Menú lateral, ordenado por el flujo del trabajo (REQ-155): el servicio, su planificación, el
 * almacén, lo administrativo y los reportes; al final, los datos base y la configuración.
 * Los maestros, parámetros y reportes los puede leer cualquier rol salvo el SOMA (la API solo
 * restringe la edición, y al SOMA los montos), así que solo llevan `roles` para excluirlo; la
 * pantalla oculta lo que no puede editar.
 * Para agregar una pantalla: declara la ruta en `router.tsx` y súmala aquí.
 */
export const MENU: GrupoMenu[] = [
  {
    entradas: [{ titulo: 'Inicio', ruta: '/', icono: HouseIcon, exacta: true, roles: SIN_SOMA }],
  },
  {
    titulo: 'Servicios',
    icono: BriefcaseIcon,
    entradas: [
      { titulo: 'Bolsa de servicios', ruta: '/servicios', icono: ClipboardListIcon },
      // «Importar de Solgas» cuelga de /operaciones: el menú solo marca la entrada más específica.
      {
        titulo: 'Alta de servicios',
        ruta: '/operaciones',
        icono: ClipboardPlusIcon,
        roles: OPERACION,
      },
      {
        titulo: 'Importar de Solgas',
        ruta: '/operaciones/importar',
        icono: FileUpIcon,
        // El archivo trae las tres bases: lo cargan Gerencia y Coordinación (REQ-050).
        roles: SOLO_ADMIN,
      },
      {
        titulo: 'Homologación',
        ruta: '/homologacion',
        icono: ShieldCheckIcon,
        roles: ROLES_HOMOLOGACION,
      },
    ],
  },
  {
    titulo: 'Planificación',
    icono: CalendarDaysIcon,
    entradas: [
      // «Plan semanal», «Plan de acción», «Nota diaria» y «Requerimiento» cuelgan de /programacion.
      { titulo: 'Programación', ruta: '/programacion', icono: CalendarRangeIcon, exacta: true },
      // REQ-115: lo confirma quien programa.
      {
        titulo: 'Plan semanal',
        ruta: '/programacion/plan-semanal',
        icono: CalendarCheck2Icon,
        roles: OPERACION,
      },
      // REQ-064: servicios que requieren acción por reprogramaciones o vencimientos.
      { titulo: 'Plan de acción', ruta: '/programacion/plan-accion', icono: ListTodoIcon },
      { titulo: 'Nota diaria', ruta: '/programacion/nota', icono: MessageSquareShareIcon },
    ],
  },
  {
    titulo: 'Almacén',
    icono: WarehouseIcon,
    entradas: [
      // REQ-116: entregas a los servicios, movimientos y pedido sugerido.
      {
        titulo: 'Entregas y movimientos',
        ruta: '/almacen',
        icono: PackageOpenIcon,
        roles: SIN_SOMA,
      },
      // REQ-067: el conteo físico y el mínimo de cada base.
      { titulo: 'Stock por base', ruta: '/maestros/stock', icono: BoxesIcon, roles: SIN_SOMA },
      {
        titulo: 'Requerimiento',
        ruta: '/programacion/requerimiento',
        icono: ShoppingCartIcon,
        roles: SIN_SOMA,
      },
    ],
  },
  {
    // Módulos de acceso restringido (REQ-096): Gerencia decide qué roles los ven.
    titulo: 'Administración',
    icono: LandmarkIcon,
    entradas: [
      {
        titulo: 'Acta de liquidación',
        ruta: '/acta-liquidacion',
        icono: FileCheck2Icon,
        modulo: 'ACTA_LIQUIDACION',
      },
      {
        titulo: 'Control de cobro',
        ruta: '/administrativo',
        icono: HandCoinsIcon,
        modulo: 'ADMINISTRATIVO',
      },
      {
        titulo: 'Gastos',
        ruta: '/gastos',
        icono: ReceiptTextIcon,
        modulo: 'GASTOS',
      },
    ],
  },
  {
    titulo: 'Reportes',
    icono: ChartColumnIcon,
    entradas: [
      {
        titulo: 'Reportes en Excel',
        ruta: '/reportes',
        icono: FileSpreadsheetIcon,
        roles: SIN_SOMA,
      },
      // REQ-152: qué hizo cada persona y a quién le falta trabajo.
      {
        titulo: 'Reporte de personal',
        ruta: '/reportes/personal',
        icono: UserRoundCheckIcon,
        roles: SOLO_ADMIN,
      },
    ],
  },
  {
    titulo: 'Maestros',
    icono: DatabaseIcon,
    entradas: [
      {
        titulo: 'Instalaciones',
        ruta: '/maestros/instalaciones',
        ficha: '/instalaciones',
        icono: Building2Icon,
      },
      { titulo: 'Cuadrillas y personal', ruta: '/maestros/cuadrillas', icono: UsersIcon },
      { titulo: 'Vehículos', ruta: '/maestros/vehiculos', icono: TruckIcon },
      {
        titulo: 'Actividades y partidas',
        ruta: '/maestros/actividades',
        icono: ListChecksIcon,
        roles: SIN_SOMA,
      },
      { titulo: 'Materiales', ruta: '/maestros/materiales', icono: PackageIcon, roles: SIN_SOMA },
      { titulo: 'Catálogos', ruta: '/maestros/catalogos', icono: BookOpenIcon, roles: SIN_SOMA },
    ],
  },
  {
    titulo: 'Configuración',
    icono: SettingsIcon,
    entradas: [
      // Los lee cualquier rol que ve montos; solo Gerencia y Coordinación los cambian.
      {
        titulo: 'Tipo de cambio',
        ruta: '/maestros/tipo-de-cambio',
        icono: ArrowLeftRightIcon,
        roles: SIN_SOMA,
      },
      {
        titulo: 'Parámetros',
        ruta: '/maestros/parametros',
        icono: SlidersHorizontalIcon,
        roles: SIN_SOMA,
      },
      { titulo: 'Usuarios', ruta: '/admin/usuarios', icono: UserCogIcon, roles: SOLO_ADMIN },
      {
        titulo: 'Notificaciones',
        ruta: '/admin/notificaciones',
        icono: MailIcon,
        roles: SOLO_ADMIN,
      },
      { titulo: 'Bitácora', ruta: '/admin/bitacora', icono: HistoryIcon, roles: SOLO_ADMIN },
    ],
  },
];

function entradaPermitida(
  entrada: EntradaMenu,
  rol: Rol,
  modulos: readonly ModuloRestringido[],
): boolean {
  if (entrada.roles && !entrada.roles.includes(rol)) return false;
  return !entrada.modulo || modulos.includes(entrada.modulo);
}

/**
 * Menú visible para un rol: quita las entradas restringidas y los grupos que quedan vacíos. Un
 * grupo al que solo le queda una entrada se muestra como entrada suelta: desplegarlo sobra.
 * `modulos` son los módulos de acceso restringido que el rol tiene permitidos (REQ-096).
 */
export function menuPara(rol: Rol, modulos: readonly ModuloRestringido[] = []): GrupoMenu[] {
  return MENU.flatMap((grupo) => {
    const entradas = grupo.entradas.filter((entrada) => entradaPermitida(entrada, rol, modulos));
    if (entradas.length === 0) return [];
    return [entradas.length === 1 ? { entradas } : { ...grupo, entradas }];
  });
}

function entradaDeRuta(ruta: string): EntradaMenu | undefined {
  for (const grupo of MENU) {
    const entrada = grupo.entradas.find((e) => e.ruta === ruta);
    if (entrada) return entrada;
  }
  return undefined;
}

/** Módulo de acceso restringido de una ruta del menú, si lo tiene. */
export function moduloDeRuta(ruta: string): ModuloRestringido | undefined {
  return entradaDeRuta(ruta)?.modulo;
}

/** Roles que pueden abrir una ruta del menú; `undefined` si cualquier rol con sesión puede. */
export function rolesDeRuta(ruta: string): readonly Rol[] | undefined {
  return entradaDeRuta(ruta)?.roles;
}

/** `true` si el rol puede abrir la ruta (según las restricciones del menú). */
export function rolPuedeVer(
  rol: Rol,
  ruta: string,
  modulos: readonly ModuloRestringido[] = [],
): boolean {
  const entrada = entradaDeRuta(ruta);
  return !entrada || entradaPermitida(entrada, rol, modulos);
}
