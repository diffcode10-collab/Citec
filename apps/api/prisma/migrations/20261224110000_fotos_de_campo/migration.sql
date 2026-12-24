-- REQ-103: fotos tomadas con la app de campo. Cada foto recuerda la operación que la envió (un
-- reenvío no la duplica), cuándo se tomó y dónde.

-- AlterTable
ALTER TABLE "expediente_adjunto" ADD COLUMN "operacionCampoId" UUID,
ADD COLUMN "tomadaEn" TIMESTAMP(3),
ADD COLUMN "latitud" DECIMAL(9,6),
ADD COLUMN "longitud" DECIMAL(9,6);

-- CreateIndex
CREATE UNIQUE INDEX "expediente_adjunto_operacionCampoId_key" ON "expediente_adjunto"("operacionCampoId");
