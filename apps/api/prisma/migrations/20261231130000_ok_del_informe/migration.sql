-- REQ-151: envíos del informe de campo y el OK del analista. Solo crea una tabla.
CREATE TABLE "informe_campo" (
  "id" SERIAL NOT NULL,
  "operacionCampoId" UUID NOT NULL,
  "servicioId" INTEGER NOT NULL,
  "servicioDiaId" INTEGER NOT NULL,
  "estado" VARCHAR(12) NOT NULL DEFAULT 'ENVIADO',
  "enviadoPorId" INTEGER NOT NULL,
  "enviadoEn" TIMESTAMP(3) NOT NULL,
  "okInternoDe" VARCHAR(120),
  "okInternoEn" TIMESTAMP(3),
  "okInternoPorId" INTEGER,
  "resueltoPorId" INTEGER,
  "resueltoEn" TIMESTAMP(3),
  "nota" VARCHAR(500),
  "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "informe_campo_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "informe_campo_operacionCampoId_key" ON "informe_campo"("operacionCampoId");
CREATE INDEX "informe_campo_servicioId_idx" ON "informe_campo"("servicioId");
CREATE INDEX "informe_campo_servicioDiaId_idx" ON "informe_campo"("servicioDiaId");
CREATE INDEX "informe_campo_estado_idx" ON "informe_campo"("estado");

ALTER TABLE "informe_campo" ADD CONSTRAINT "informe_campo_servicioId_fkey"
  FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "informe_campo" ADD CONSTRAINT "informe_campo_servicioDiaId_fkey"
  FOREIGN KEY ("servicioDiaId") REFERENCES "servicio_dia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "informe_campo" ADD CONSTRAINT "informe_campo_enviadoPorId_fkey"
  FOREIGN KEY ("enviadoPorId") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "informe_campo" ADD CONSTRAINT "informe_campo_okInternoPorId_fkey"
  FOREIGN KEY ("okInternoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "informe_campo" ADD CONSTRAINT "informe_campo_resueltoPorId_fkey"
  FOREIGN KEY ("resueltoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
