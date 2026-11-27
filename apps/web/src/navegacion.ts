import type { LinkProps } from '@tanstack/react-router';
import {
  ArrowLeftRightIcon,
  BookOpenIcon,
  Building2Icon,
  CalendarRangeIcon,
  ClipboardListIcon,
  HistoryIcon,
  HouseIcon,
  ListChecksIcon,
  MessageSquareShareIcon,
  PackageIcon,
  SlidersHorizontalIcon,
  UserCogIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';

export interface EntradaMenu {
  titulo: string;
  /** Debe existir en `router.tsx`: el tipo lo verifica al compilar. */
  ruta: NonNullable<LinkProps['to']>;
  icono: LucideIcon;
  /** Solo se marca activa con la ruta exacta (para «Inicio»). */
  exacta?: boolean;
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
    ],
  },
];
