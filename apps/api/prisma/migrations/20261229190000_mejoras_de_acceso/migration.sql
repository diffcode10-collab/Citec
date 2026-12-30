-- REQ-128: mejoras de acceso. Solo agrega.

-- CreateEnum
CREATE TYPE "ResultadoAcceso" AS ENUM ('INGRESO', 'INGRESO_TEMPORAL', 'CLAVE_INCORRECTA', 'CUENTA_BLOQUEADA', 'USUARIO_INACTIVO', 'CANAL_INCORRECTO', 'RECUPERACION_ENVIADA', 'RECUPERACION_FALLIDA', 'RECUPERACION_SIN_CORREO');

-- AlterTable
ALTER TABLE "usuario" ADD COLUMN     "claveTemporalExpira" TIMESTAMP(3),
ADD COLUMN     "claveTemporalHash" TEXT,
ADD COLUMN     "recuperacionPedidaEn" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "sesion" ADD COLUMN     "ip" VARCHAR(45),
ADD COLUMN     "tokenAnteriorHash" TEXT,
ADD COLUMN     "ultimoUsoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "registro_acceso" (
    "id" SERIAL NOT NULL,
    "usuarioId" INTEGER NOT NULL,
    "resultado" "ResultadoAcceso" NOT NULL,
    "ip" VARCHAR(45),
    "agente" VARCHAR(300),
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "registro_acceso_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "registro_acceso_usuarioId_fecha_idx" ON "registro_acceso"("usuarioId", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "sesion_tokenAnteriorHash_key" ON "sesion"("tokenAnteriorHash");

-- AddForeignKey
ALTER TABLE "registro_acceso" ADD CONSTRAINT "registro_acceso_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Las sesiones que ya existían: su último uso conocido es la fecha en que se crearon.
UPDATE "sesion" SET "ultimoUsoEn" = "creadaEn";
