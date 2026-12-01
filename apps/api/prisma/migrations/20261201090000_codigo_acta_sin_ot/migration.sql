-- REQ-051: el código de acta de Solgas identifica al servicio y la OT deja de usarse.

-- Si hay códigos de acta repetidos, la migración se detiene: hay que corregirlos a mano
-- (editando el servicio) antes de volver a desplegar. No se deduplica en silencio.
DO $$
DECLARE
  repetidos TEXT;
BEGIN
  SELECT string_agg(format('%s (%s servicios)', "codigoActa", total), ', ' ORDER BY "codigoActa")
    INTO repetidos
    FROM (
      SELECT "codigoActa", count(*) AS total
        FROM "servicio"
       GROUP BY "codigoActa"
      HAVING count(*) > 1
    ) AS r;
  IF repetidos IS NOT NULL THEN
    RAISE EXCEPTION 'No se puede hacer único el código de acta: hay códigos repetidos en la tabla servicio: %. Corrige esos servicios y vuelve a ejecutar la migración.', repetidos;
  END IF;
END $$;

-- DropIndex
DROP INDEX "servicio_ot_instalacionId_key";

-- AlterTable
ALTER TABLE "servicio" DROP COLUMN "ot";

-- CreateIndex
CREATE UNIQUE INDEX "servicio_codigoActa_key" ON "servicio"("codigoActa");

-- CreateIndex
CREATE INDEX "servicio_instalacionId_idx" ON "servicio"("instalacionId");
