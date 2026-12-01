-- REQ-057: programación por días dentro del plazo.
-- - Días de trabajo del servicio (`servicio_dia`): no tienen que ser seguidos; al reprogramar,
--   el día pasa a REPROGRAMADO y se crea otro que apunta a él; nada se borra (se anula).
-- - En el servicio: inicio y fin tentativos, cantidad de días y fecha del último día.
--   `fechaProgramada`, `horaProgramada` y `duracionHoras` quedan como resumen de los días.
-- - Datos: cada servicio con fecha programada pasa a tener su día n.º 1.

-- CreateEnum
CREATE TYPE "EstadoDia" AS ENUM ('PROGRAMADO', 'EN_CURSO', 'EJECUTADO', 'REPROGRAMADO', 'ANULADO');

-- AlterTable
ALTER TABLE "servicio" ADD COLUMN "diasRequeridos" INTEGER,
ADD COLUMN "fechaFinProgramada" DATE,
ADD COLUMN "finTentativo" TIMESTAMP(3),
ADD COLUMN "inicioTentativo" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "servicio_dia" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "numero" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "horaInicio" VARCHAR(5),
    "horaFin" VARCHAR(5),
    "horasEstimadas" DECIMAL(5,2),
    "estado" "EstadoDia" NOT NULL DEFAULT 'PROGRAMADO',
    "inicioReal" TIMESTAMP(3),
    "finReal" TIMESTAMP(3),
    "horasEjecutadas" DECIMAL(5,2),
    "realizado" TEXT,
    "cerradoPorId" INTEGER,
    "reprogramadoDeId" INTEGER,
    "motivoId" INTEGER,
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,
    "creadoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "servicio_dia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "servicio_dia_reprogramadoDeId_key" ON "servicio_dia"("reprogramadoDeId");

-- CreateIndex
CREATE INDEX "servicio_dia_servicioId_idx" ON "servicio_dia"("servicioId");

-- CreateIndex
CREATE INDEX "servicio_dia_fecha_idx" ON "servicio_dia"("fecha");

-- AddForeignKey
ALTER TABLE "servicio_dia" ADD CONSTRAINT "servicio_dia_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio_dia" ADD CONSTRAINT "servicio_dia_cerradoPorId_fkey" FOREIGN KEY ("cerradoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio_dia" ADD CONSTRAINT "servicio_dia_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio_dia" ADD CONSTRAINT "servicio_dia_reprogramadoDeId_fkey" FOREIGN KEY ("reprogramadoDeId") REFERENCES "servicio_dia"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio_dia" ADD CONSTRAINT "servicio_dia_motivoId_fkey" FOREIGN KEY ("motivoId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Datos: un día n.º 1 por cada servicio con fecha programada.
-- - Horas: la hora programada es el inicio; el fin es inicio + duración si ambas se conocen y no
--   pasa la medianoche (si no, queda vacío). Las horas estimadas son la duración.
-- - Ejecución: el inicio real del servicio y su culminación (fin del día).
-- - Estado: ANULADO si el servicio está anulado o cancelado; EJECUTADO si culminó (o ya está
--   ejecutado); EN_CURSO si inició; si no, PROGRAMADO.
INSERT INTO "servicio_dia" (
  "servicioId", "numero", "fecha", "horaInicio", "horaFin", "horasEstimadas", "estado",
  "inicioReal", "finReal", "cerradoPorId", "anuladoEn", "motivoAnulacion"
)
SELECT
  s."id",
  1,
  s."fechaProgramada",
  s."horaProgramada",
  CASE
    WHEN s."horaProgramada" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      AND s."duracionHoras" > 0
      AND EXTRACT(EPOCH FROM s."horaProgramada"::time) / 60 + ROUND(s."duracionHoras" * 60) < 1440
    THEN to_char(
      s."horaProgramada"::time + make_interval(mins => ROUND(s."duracionHoras" * 60)::int),
      'HH24:MI'
    )
  END,
  s."duracionHoras",
  (CASE
    WHEN s."anuladoEn" IS NOT NULL OR s."estado" = 'CANCELADO' THEN 'ANULADO'
    WHEN s."culminadoEn" IS NOT NULL OR s."estado" = 'EJECUTADO' THEN 'EJECUTADO'
    WHEN s."inicioReal" IS NOT NULL THEN 'EN_CURSO'
    ELSE 'PROGRAMADO'
  END)::"EstadoDia",
  s."inicioReal",
  s."culminadoEn",
  CASE WHEN s."culminadoEn" IS NOT NULL THEN s."culminadoPorId" END,
  CASE
    WHEN s."anuladoEn" IS NOT NULL THEN s."anuladoEn"
    WHEN s."estado" = 'CANCELADO' THEN s."actualizadoEn"
  END,
  CASE
    WHEN s."anuladoEn" IS NOT NULL THEN 'Servicio anulado (migración REQ-057)'
    WHEN s."estado" = 'CANCELADO' THEN 'Servicio cancelado (migración REQ-057)'
  END
FROM "servicio" s
WHERE s."fechaProgramada" IS NOT NULL
ORDER BY s."id";

UPDATE "servicio"
SET "diasRequeridos" = 1, "fechaFinProgramada" = "fechaProgramada"
WHERE "fechaProgramada" IS NOT NULL;
