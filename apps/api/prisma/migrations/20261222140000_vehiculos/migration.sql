-- REQ-083 (fuera del contrato): módulo de vehículos. Cada cuadrilla puede tener un vehículo; se
-- registran sus documentos (SOAT y revisión técnica con vencimiento), el odómetro (con historial
-- de lecturas) y el mantenimiento por kilometraje.

-- CreateEnum
CREATE TYPE "OrigenLecturaOdometro" AS ENUM ('MANUAL', 'SERVICIO', 'MANTENIMIENTO');

-- AlterTable
ALTER TABLE "cuadrilla" ADD COLUMN "vehiculoId" INTEGER;

-- CreateTable
CREATE TABLE "vehiculo" (
    "id" SERIAL NOT NULL,
    "placa" VARCHAR(10) NOT NULL,
    "marca" VARCHAR(60) NOT NULL,
    "modelo" VARCHAR(60) NOT NULL,
    "anio" INTEGER,
    "baseId" INTEGER NOT NULL,
    "soat" VARCHAR(60),
    "soatVence" DATE,
    "revisionTecnica" VARCHAR(60),
    "revisionTecnicaVence" DATE,
    "odometroKm" INTEGER NOT NULL DEFAULT 0,
    "ultimoMantenimientoFecha" DATE,
    "ultimoMantenimientoKm" INTEGER,
    "frecuenciaMantenimientoKm" INTEGER,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehiculo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lectura_odometro" (
    "id" SERIAL NOT NULL,
    "vehiculoId" INTEGER NOT NULL,
    "km" INTEGER NOT NULL,
    "kmAnterior" INTEGER NOT NULL,
    "origen" "OrigenLecturaOdometro" NOT NULL DEFAULT 'MANUAL',
    "servicioId" INTEGER,
    "nota" VARCHAR(300),
    "usuarioId" INTEGER,
    "registradoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lectura_odometro_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vehiculo_placa_key" ON "vehiculo"("placa");

-- CreateIndex
CREATE INDEX "vehiculo_baseId_idx" ON "vehiculo"("baseId");

-- CreateIndex
CREATE INDEX "lectura_odometro_vehiculoId_registradoEn_idx" ON "lectura_odometro"("vehiculoId", "registradoEn");

-- AddForeignKey
ALTER TABLE "cuadrilla" ADD CONSTRAINT "cuadrilla_vehiculoId_fkey" FOREIGN KEY ("vehiculoId") REFERENCES "vehiculo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehiculo" ADD CONSTRAINT "vehiculo_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lectura_odometro" ADD CONSTRAINT "lectura_odometro_vehiculoId_fkey" FOREIGN KEY ("vehiculoId") REFERENCES "vehiculo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lectura_odometro" ADD CONSTRAINT "lectura_odometro_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lectura_odometro" ADD CONSTRAINT "lectura_odometro_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Parámetros de las alertas. El seed solo corre en el primer arranque: los ambientes ya
-- desplegados los reciben aquí. Idempotente: no pisa un valor que ya exista.
INSERT INTO "parametro" ("clave", "grupo", "nombre", "descripcion", "tipo", "valor", "actualizadoEn")
VALUES
  ('VEHICULO_AVISO_KM_MANTENIMIENTO', 'vehiculos', 'Aviso de mantenimiento (km)',
   'Kilómetros antes del mantenimiento en que el vehículo empieza a avisar',
   'NUMERO', '500', CURRENT_TIMESTAMP),
  ('VEHICULO_AVISO_DIAS_VENCIMIENTO', 'vehiculos', 'Aviso de vencimiento de documentos (días)',
   'Días antes del vencimiento del SOAT o de la revisión técnica en que el vehículo empieza a avisar',
   'NUMERO', '30', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
