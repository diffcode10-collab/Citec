-- REQ-080: cada día del servicio admite varios turnos y tiene su propia cuadrilla.

-- AlterTable
ALTER TABLE "servicio_dia" ADD COLUMN "turnos" JSONB,
ADD COLUMN "cuadrillaId" INTEGER;

-- Los días ya programados toman la cuadrilla de su servicio.
UPDATE "servicio_dia" AS d
SET "cuadrillaId" = s."cuadrillaId"
FROM "servicio" AS s
WHERE s."id" = d."servicioId"
  AND s."cuadrillaId" IS NOT NULL
  AND d."estado" IN ('PROGRAMADO', 'EN_CURSO', 'EJECUTADO');

-- CreateIndex
CREATE INDEX "servicio_dia_cuadrillaId_fecha_idx" ON "servicio_dia"("cuadrillaId", "fecha");

-- AddForeignKey
ALTER TABLE "servicio_dia" ADD CONSTRAINT "servicio_dia_cuadrillaId_fkey" FOREIGN KEY ("cuadrillaId") REFERENCES "cuadrilla"("id") ON DELETE SET NULL ON UPDATE CASCADE;
