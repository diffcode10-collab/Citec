-- REQ-147: servicios contratados en B.3 y grúa contratada. Solo agrega columnas.
ALTER TABLE "linea_valorizacion"
  ADD COLUMN "monedaCosto" "Moneda",
  ADD COLUMN "tipoContratacion" VARCHAR(10),
  ADD COLUMN "proveedor" VARCHAR(160),
  ADD COLUMN "detalle" VARCHAR(600);

ALTER TABLE "grua_servicio"
  ADD COLUMN "contratadaEn" TIMESTAMP(3),
  ADD COLUMN "contratadaPorId" INTEGER,
  ADD COLUMN "proveedorContratado" VARCHAR(160),
  ADD COLUMN "notaContratacion" VARCHAR(300);

ALTER TABLE "grua_servicio"
  ADD CONSTRAINT "grua_servicio_contratadaPorId_fkey"
  FOREIGN KEY ("contratadaPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
