-- CreateEnum
CREATE TYPE "EstadoNotificacion" AS ENUM ('PENDIENTE', 'ENVIADA', 'ERROR', 'OMITIDA');

-- AlterTable
ALTER TABLE "servicio" ADD COLUMN     "culminadoPorId" INTEGER;

-- CreateTable
CREATE TABLE "sugerencia_partida" (
    "id" SERIAL NOT NULL,
    "versionId" INTEGER NOT NULL,
    "partidaId" INTEGER NOT NULL,
    "cantidadPropuesta" DECIMAL(12,4) NOT NULL,
    "aceptada" BOOLEAN,
    "cantidadAceptada" DECIMAL(12,4),
    "usuarioId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resueltoEn" TIMESTAMP(3),

    CONSTRAINT "sugerencia_partida_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notificacion" (
    "id" SERIAL NOT NULL,
    "clave" VARCHAR(200) NOT NULL,
    "tipo" VARCHAR(60) NOT NULL,
    "destinatarios" TEXT NOT NULL,
    "asunto" VARCHAR(300) NOT NULL,
    "cuerpo" TEXT NOT NULL,
    "entidad" VARCHAR(60),
    "entidadId" VARCHAR(60),
    "estado" "EstadoNotificacion" NOT NULL DEFAULT 'PENDIENTE',
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enviadoEn" TIMESTAMP(3),

    CONSTRAINT "notificacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sugerencia_partida_versionId_idx" ON "sugerencia_partida"("versionId");

-- CreateIndex
CREATE UNIQUE INDEX "notificacion_clave_key" ON "notificacion"("clave");

-- CreateIndex
CREATE INDEX "notificacion_estado_idx" ON "notificacion"("estado");

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_culminadoPorId_fkey" FOREIGN KEY ("culminadoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sugerencia_partida" ADD CONSTRAINT "sugerencia_partida_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "version_valorizacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sugerencia_partida" ADD CONSTRAINT "sugerencia_partida_partidaId_fkey" FOREIGN KEY ("partidaId") REFERENCES "partida"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sugerencia_partida" ADD CONSTRAINT "sugerencia_partida_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
