-- REQ-063: kit de materiales por actividad principal y rango de capacidad.
-- - kit_material: material, cantidad por tanque y si se factura a Solgas, por actividad y rango
--   de capacidad (inclusivo; null = sin límite). No se borra: se inactiva con motivo.
-- - sugerencia_material: materiales del kit propuestos en A. Suministros de una versión de la
--   valorización, con lo que aceptó o corrigió la persona.

-- CreateTable
CREATE TABLE "kit_material" (
    "id" SERIAL NOT NULL,
    "actividadId" INTEGER NOT NULL,
    "materialId" INTEGER NOT NULL,
    "capacidadMinGal" DECIMAL(10,2),
    "capacidadMaxGal" DECIMAL(10,2),
    "cantidadPorTanque" DECIMAL(12,4) NOT NULL,
    "facturable" BOOLEAN NOT NULL DEFAULT true,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kit_material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sugerencia_material" (
    "id" SERIAL NOT NULL,
    "versionId" INTEGER NOT NULL,
    "materialId" INTEGER NOT NULL,
    "cantidadPropuesta" DECIMAL(12,4) NOT NULL,
    "facturable" BOOLEAN NOT NULL,
    "aceptada" BOOLEAN,
    "cantidadAceptada" DECIMAL(12,4),
    "usuarioId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resueltoEn" TIMESTAMP(3),

    CONSTRAINT "sugerencia_material_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "kit_material_actividadId_idx" ON "kit_material"("actividadId");

-- CreateIndex
CREATE INDEX "kit_material_materialId_idx" ON "kit_material"("materialId");

-- CreateIndex
CREATE INDEX "sugerencia_material_versionId_idx" ON "sugerencia_material"("versionId");

-- AddForeignKey
ALTER TABLE "kit_material" ADD CONSTRAINT "kit_material_actividadId_fkey" FOREIGN KEY ("actividadId") REFERENCES "actividad_principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kit_material" ADD CONSTRAINT "kit_material_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sugerencia_material" ADD CONSTRAINT "sugerencia_material_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "version_valorizacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sugerencia_material" ADD CONSTRAINT "sugerencia_material_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sugerencia_material" ADD CONSTRAINT "sugerencia_material_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
