-- REQ-110 (Fase 2): servidor de correo y avisos configurables desde el sistema. Solo agrega.

-- AlterTable
ALTER TABLE "base" ADD COLUMN     "correoSupervisorSolgas" VARCHAR(160);

-- CreateTable
CREATE TABLE "configuracion_correo" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "host" VARCHAR(200) NOT NULL,
    "puerto" INTEGER NOT NULL DEFAULT 587,
    "usuario" VARCHAR(160),
    "claveCifrada" TEXT,
    "remitenteNombre" VARCHAR(120) NOT NULL,
    "remitenteCorreo" VARCHAR(160) NOT NULL,
    "actualizadoPorId" INTEGER,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "configuracion_correo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aviso_correo" (
    "tipo" VARCHAR(60) NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "correosAdicionales" TEXT NOT NULL DEFAULT '',
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "aviso_correo_pkey" PRIMARY KEY ("tipo")
);

-- AddForeignKey
ALTER TABLE "configuracion_correo" ADD CONSTRAINT "configuracion_correo_actualizadoPorId_fkey" FOREIGN KEY ("actualizadoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
