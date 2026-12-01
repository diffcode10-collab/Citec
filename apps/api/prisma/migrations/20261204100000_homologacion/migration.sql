-- REQ-056: módulo de Homologación con rol SOMA.
-- - Rol SOMA (seguridad, salud ocupacional y medio ambiente): gestiona la homologación.
-- - El estado de homologación se reemplaza por el flujo Elaborado → Pendiente de homologación →
--   Observado → Levantamiento de observaciones → Concluido. Los datos se migran:
--   PENDIENTE → ELABORADO, EN_TRAMITE → PENDIENTE_HOMOLOGACION, APROBADA → CONCLUIDO.
-- - Requisitos de homologación por servicio (con observación y archivo de sustento).
-- - Historial: tipo HOMOLOGACION.

-- AlterEnum: el enum se recrea con los estados nuevos y se convierten los valores existentes.
CREATE TYPE "EstadoHomologacion_new" AS ENUM ('ELABORADO', 'PENDIENTE_HOMOLOGACION', 'OBSERVADO', 'LEVANTAMIENTO_OBSERVACIONES', 'CONCLUIDO');
ALTER TABLE "servicio" ALTER COLUMN "estadoHomologacion" TYPE "EstadoHomologacion_new" USING (
  CASE "estadoHomologacion"::text
    WHEN 'PENDIENTE' THEN 'ELABORADO'
    WHEN 'EN_TRAMITE' THEN 'PENDIENTE_HOMOLOGACION'
    WHEN 'APROBADA' THEN 'CONCLUIDO'
  END
)::"EstadoHomologacion_new";
ALTER TYPE "EstadoHomologacion" RENAME TO "EstadoHomologacion_old";
ALTER TYPE "EstadoHomologacion_new" RENAME TO "EstadoHomologacion";
DROP TYPE "public"."EstadoHomologacion_old";

-- Coherencia: el estado solo existe si el servicio requiere homologación.
UPDATE "servicio" SET "estadoHomologacion" = 'ELABORADO'
  WHERE "requiereHomologacion" = true AND "estadoHomologacion" IS NULL;
UPDATE "servicio" SET "estadoHomologacion" = NULL
  WHERE "requiereHomologacion" = false AND "estadoHomologacion" IS NOT NULL;

-- AlterEnum
ALTER TYPE "Rol" ADD VALUE 'SOMA';

-- AlterEnum
ALTER TYPE "TipoHistorial" ADD VALUE 'HOMOLOGACION';

-- CreateTable
CREATE TABLE "requisito_homologacion" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "descripcion" VARCHAR(300) NOT NULL,
    "observacion" VARCHAR(1000),
    "sustentoId" INTEGER,
    "subsanado" BOOLEAN NOT NULL DEFAULT false,
    "subsanadoEn" TIMESTAMP(3),
    "subsanadoPorId" INTEGER,
    "creadoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,

    CONSTRAINT "requisito_homologacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "requisito_homologacion_sustentoId_key" ON "requisito_homologacion"("sustentoId");

-- CreateIndex
CREATE INDEX "requisito_homologacion_servicioId_idx" ON "requisito_homologacion"("servicioId");

-- AddForeignKey
ALTER TABLE "requisito_homologacion" ADD CONSTRAINT "requisito_homologacion_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisito_homologacion" ADD CONSTRAINT "requisito_homologacion_sustentoId_fkey" FOREIGN KEY ("sustentoId") REFERENCES "archivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisito_homologacion" ADD CONSTRAINT "requisito_homologacion_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisito_homologacion" ADD CONSTRAINT "requisito_homologacion_subsanadoPorId_fkey" FOREIGN KEY ("subsanadoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
