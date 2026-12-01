-- REQ-055: la prioridad al programar deja de ser un número (1 a 999) y pasa a Baja, Media o Alta.
--
-- Conversión de los datos existentes:
-- - Cualquier número (sin importar su valor) → MEDIA. La escala numérica no tenía un corte
--   acordado con CITEC, así que se deja en el punto medio y el analista la ajusta al reprogramar.
-- - NULL → NULL (el servicio sigue sin prioridad).

-- CreateEnum
CREATE TYPE "Prioridad" AS ENUM ('BAJA', 'MEDIA', 'ALTA');

-- AlterTable: se cambia el tipo de la columna convirtiendo los valores en el mismo paso.
ALTER TABLE "servicio"
  ALTER COLUMN "prioridad" TYPE "Prioridad"
  USING (CASE WHEN "prioridad" IS NULL THEN NULL ELSE 'MEDIA'::"Prioridad" END);
