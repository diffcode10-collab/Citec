-- REQ-067: stock de materiales por base.
-- - conteo_stock: cada conteo físico de un material en una base, con su fecha. El vigente es el
--   último no anulado; un conteo errado se corrige con otro o se anula con motivo (no se borra).
-- - stock_minimo: stock mínimo de un material en una base (null = sin mínimo).
-- No agrega parámetros ni catálogos: el aviso diario de stock bajo el mínimo es código.

-- CreateTable
CREATE TABLE "conteo_stock" (
    "id" SERIAL NOT NULL,
    "materialId" INTEGER NOT NULL,
    "baseId" INTEGER NOT NULL,
    "cantidad" DECIMAL(14,4) NOT NULL,
    "fechaConteo" DATE NOT NULL,
    "registradoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,

    CONSTRAINT "conteo_stock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_minimo" (
    "id" SERIAL NOT NULL,
    "materialId" INTEGER NOT NULL,
    "baseId" INTEGER NOT NULL,
    "minimo" DECIMAL(14,4),
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_minimo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conteo_stock_materialId_baseId_fechaConteo_idx" ON "conteo_stock"("materialId", "baseId", "fechaConteo");

-- CreateIndex
CREATE INDEX "conteo_stock_baseId_idx" ON "conteo_stock"("baseId");

-- CreateIndex
CREATE INDEX "stock_minimo_baseId_idx" ON "stock_minimo"("baseId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_minimo_materialId_baseId_key" ON "stock_minimo"("materialId", "baseId");

-- AddForeignKey
ALTER TABLE "conteo_stock" ADD CONSTRAINT "conteo_stock_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conteo_stock" ADD CONSTRAINT "conteo_stock_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conteo_stock" ADD CONSTRAINT "conteo_stock_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_minimo" ADD CONSTRAINT "stock_minimo_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_minimo" ADD CONSTRAINT "stock_minimo_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
