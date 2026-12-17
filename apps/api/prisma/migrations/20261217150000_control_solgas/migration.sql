-- REQ-068: acta de liquidación y control de Solgas (fuera del contrato: adenda de la Fase 4).
-- - Un registro por servicio valorizado (`servicioId` único), creado al guardar el primer dato:
--   fecha de envío del acta o informe a Solgas, N.° de AFI o gasto, tipo de trabajo, Solped,
--   orden de compra y hoja de entrada (HES). Cada cambio queda en la bitácora.
-- - Tabla nueva, sin cambios en las existentes: no depende de otras migraciones del día.

-- CreateTable
CREATE TABLE "control_solgas" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "fechaEnvio" DATE,
    "numeroAfiGasto" VARCHAR(40),
    "tipoTrabajo" VARCHAR(120),
    "solped" VARCHAR(40),
    "ordenCompra" VARCHAR(40),
    "hes" VARCHAR(40),
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "control_solgas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "control_solgas_servicioId_key" ON "control_solgas"("servicioId");

-- AddForeignKey
ALTER TABLE "control_solgas" ADD CONSTRAINT "control_solgas_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

