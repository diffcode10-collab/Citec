import type { LinkProps } from '@tanstack/react-router';
import {
  ArrowLeftRightIcon,
  BookOpenIcon,
  Building2Icon,
  CalendarRangeIcon,
  ClipboardListIcon,
  FileSpreadsheetIcon,
  HistoryIcon,
  HouseIcon,
  ListChecksIcon,
  MailIcon,
  MessageSquareShareIcon,
  PackageIcon,
  PackageOpenIcon,
  SlidersHorizontalIcon,
  UserCogIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import type { Rol } from '@/lib/sesion';

export interface EntradaMenu {
  titulo: string;
  /** Debe existir en `router.tsx`: el tipo lo verifica al compilar. */
  ruta: NonNullable<LinkProps['to']>;
  icono: LucideIcon;
  /** Solo se marca activa con la ruta exacta (para «Inicio»). */
  exacta?: boolean;
  /** Si se indica, solo estos roles ven la entrada (la API valida igual). */
  roles?: Rol[];
}

export interface GrupoMenu {
  /** Sin título: entradas principales. */
  titulo?: string;
  entradas: EntradaMenu[];
}

/** Menú lateral. Para agregar una pantalla: declara la ruta en `router.tsx` y súmala aquí. */
export const MENU: GrupoMenu[] = [
  {
    entradas: [
      { titulo: 'Inicio', ruta: '/', icono: HouseIcon, exacta: true },
      { titulo: 'Servicios', ruta: '/servicios', icono: ClipboardListIcon },
      { titulo: 'Programación', ruta: '/programacion', icono: CalendarRangeIcon },
      { titulo: 'Nota diaria', ruta: '/programacion/nota', icono: MessageSquareShareIcon },
      {
        titulo: 'Requerimiento de materiales',
        ruta: '/programacion/requerimiento',
        icono: PackageOpenIcon,
      },
      { titulo: 'Reportes', ruta: '/reportes', icono: FileSpreadsheetIcon },
    ],
  },
  {
    titulo: 'Maestros',
    entradas: [
      { titulo: 'Instalaciones', ruta: '/maestros/instalaciones', icono: Building2Icon },
      { titulo: 'Cuadrillas y personal', ruta: '/maestros/cuadrillas', icono: UsersIcon },
      { titulo: 'Actividades y partidas', ruta: '/maestros/actividades', icono: ListChecksIcon },
      { titulo: 'Materiales', ruta: '/maestros/materiales', icono: PackageIcon },
      { titulo: 'Catálogos', ruta: '/maestros/catalogos', icono: BookOpenIcon },
      { titulo: 'Parámetros', ruta: '/maestros/parametros', icono: SlidersHorizontalIcon },
      { titulo: 'Tipo de cambio', ruta: '/maestros/tipo-de-cambio', icono: ArrowLeftRightIcon },
    ],
  },
  {
    titulo: 'Administración',
    entradas: [
      { titulo: 'Usuarios', ruta: '/admin/usuarios', icono: UserCogIcon },
      { titulo: 'Bitácora', ruta: '/admin/bitacora', icono: HistoryIcon },
      {
        titulo: 'Notificaciones',
        ruta: '/admin/notificaciones',
        icono: MailIcon,
        roles: ['GERENCIA', 'COORDINACION'],
      },
    ],
  },
];

/** Menú visible para un rol: quita las entradas restringidas y los grupos que quedan vacíos. */
export function menuPara(rol: Rol): GrupoMenu[] {
  return MENU.map((grupo) => ({
    ...grupo,
    entradas: grupo.entradas.filter((entrada) => !entrada.roles || entrada.roles.includes(rol)),
  })).filter((grupo) => grupo.entradas.length > 0);
}
