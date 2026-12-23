-- REQ-097 (fuera del contrato): listas editables del módulo Administrativo. Los valores nuevos
-- de un enum no se pueden usar en la misma transacción: se cargan en la migración siguiente.

-- AlterEnum
ALTER TYPE "TipoCatalogo" ADD VALUE 'STATUS_ACTA';
ALTER TYPE "TipoCatalogo" ADD VALUE 'ESTADO_MANTTONE';
ALTER TYPE "TipoCatalogo" ADD VALUE 'ESTADO_PAGO_MANTTONE';
