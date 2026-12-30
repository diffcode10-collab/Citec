-- REQ-116: movimientos de almacén (ingresos, salidas por servicio y devoluciones).
CREATE TYPE "TipoMovimientoStock" AS ENUM ('INGRESO', 'SALIDA', 'DEVOLUCION');

CREATE TABLE "movimiento_stock" (
    "id" SERIAL NOT NULL,
    "tipo" "TipoMovimientoStock" NOT NULL,
    "materialId" INTEGER NOT NULL,
    "baseId" INTEGER NOT NULL,
    "servicioId" INTEGER,
    "cantidad" DECIMAL(14,4) NOT NULL,
    "fecha" DATE NOT NULL,
    "referencia" VARCHAR(120),
    "motivo" VARCHAR(300),
    "registradoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" VARCHAR(300),

    CONSTRAINT "movimiento_stock_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "movimiento_stock_materialId_baseId_fecha_idx" ON "movimiento_stock"("materialId", "baseId", "fecha");
CREATE INDEX "movimiento_stock_baseId_fecha_idx" ON "movimiento_stock"("baseId", "fecha");
CREATE INDEX "movimiento_stock_servicioId_idx" ON "movimiento_stock"("servicioId");

ALTER TABLE "movimiento_stock" ADD CONSTRAINT "movimiento_stock_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "movimiento_stock" ADD CONSTRAINT "movimiento_stock_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "movimiento_stock" ADD CONSTRAINT "movimiento_stock_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "movimiento_stock" ADD CONSTRAINT "movimiento_stock_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
