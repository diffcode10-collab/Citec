-- REQ-101: API de campo. Usuario enlazado a su ficha de personal, operación que creó cada gasto
-- registrado desde la app y registro de las operaciones que envía el teléfono.

-- AlterTable
ALTER TABLE "usuario" ADD COLUMN "personaId" INTEGER;

-- AlterTable
ALTER TABLE "gasto_dia" ADD COLUMN "operacionCampoId" UUID;

-- CreateTable
CREATE TABLE "operacion_campo" (
    "id" UUID NOT NULL,
    "usuarioId" INTEGER NOT NULL,
    "tipo" VARCHAR(30) NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "diaId" INTEGER,
    "estado" VARCHAR(12) NOT NULL,
    "error" TEXT,
    "ocurridoEn" TIMESTAMP(3) NOT NULL,
    "latitud" DECIMAL(9,6),
    "longitud" DECIMAL(9,6),
    "datos" JSONB NOT NULL,
    "resultado" JSONB,
    "recibidoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operacion_campo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "usuario_personaId_key" ON "usuario"("personaId");

-- CreateIndex
CREATE UNIQUE INDEX "gasto_dia_operacionCampoId_key" ON "gasto_dia"("operacionCampoId");

-- CreateIndex
CREATE INDEX "operacion_campo_servicioId_idx" ON "operacion_campo"("servicioId");

-- CreateIndex
CREATE INDEX "operacion_campo_usuarioId_recibidoEn_idx" ON "operacion_campo"("usuarioId", "recibidoEn");

-- AddForeignKey
ALTER TABLE "usuario" ADD CONSTRAINT "usuario_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "persona"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operacion_campo" ADD CONSTRAINT "operacion_campo_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
