-- REQ-101: rol del líder de cuadrilla que usa la app de campo y tipo de historial para lo que
-- la app envió y no se pudo aplicar. Los valores nuevos van en su propia migración: no se pueden
-- usar en la misma transacción que los crea.
ALTER TYPE "Rol" ADD VALUE 'CAMPO';
ALTER TYPE "TipoHistorial" ADD VALUE 'CAMPO';
