-- REQ-140: gastos que se anticipan antes de ejecutar el servicio.
ALTER TABLE "rendicion_gasto" ADD COLUMN "previsto" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "rendicion_gasto" ADD COLUMN "tipo" "TipoGastoDia";
