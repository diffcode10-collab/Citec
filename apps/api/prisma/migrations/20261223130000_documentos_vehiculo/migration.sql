-- REQ-092 (fuera del contrato): el SOAT y la revisión técnica del vehículo se adjuntan como
-- archivo. La fecha de vencimiento se conserva; el archivo es opcional.

-- AlterTable
ALTER TABLE "vehiculo" ADD COLUMN "soatArchivoId" INTEGER,
ADD COLUMN "revisionTecnicaArchivoId" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "vehiculo_soatArchivoId_key" ON "vehiculo"("soatArchivoId");

-- CreateIndex
CREATE UNIQUE INDEX "vehiculo_revisionTecnicaArchivoId_key" ON "vehiculo"("revisionTecnicaArchivoId");

-- AddForeignKey
ALTER TABLE "vehiculo" ADD CONSTRAINT "vehiculo_soatArchivoId_fkey" FOREIGN KEY ("soatArchivoId") REFERENCES "archivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehiculo" ADD CONSTRAINT "vehiculo_revisionTecnicaArchivoId_fkey" FOREIGN KEY ("revisionTecnicaArchivoId") REFERENCES "archivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
