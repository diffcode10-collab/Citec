-- REQ-139: un gasto registrado en el módulo Gastos se puede asociar a un servicio.
ALTER TABLE "rendicion_gasto" ADD COLUMN "servicioId" INTEGER;
CREATE INDEX "rendicion_gasto_servicioId_idx" ON "rendicion_gasto"("servicioId");
ALTER TABLE "rendicion_gasto" ADD CONSTRAINT "rendicion_gasto_servicioId_fkey"
  FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
