-- REQ-098 (fuera del contrato): rendición de gastos. Cada gasto del registro diario tiene una
-- rendición; también se registran gastos sin servicio, a cargo de un responsable.

-- CreateTable
CREATE TABLE "rendicion_gasto" (
    "id" SERIAL NOT NULL,
    "gastoDiaId" INTEGER,
    "fecha" DATE NOT NULL,
    "baseId" INTEGER NOT NULL,
    "responsableId" INTEGER,
    "concepto" VARCHAR(120),
    "detalle" VARCHAR(300),
    "montoEstimado" DECIMAL(14,2),
    "moneda" "Moneda" NOT NULL DEFAULT 'PEN',
    "modalidad" VARCHAR(20),
    "montoDepositado" DECIMAL(14,2),
    "fechaDeposito" DATE,
    "nombreAbonado" VARCHAR(120),
    "abonoArchivoId" INTEGER,
    "montoReal" DECIMAL(14,2),
    "sustentoArchivoId" INTEGER,
    "saldadoEn" DATE,
    "saldoArchivoId" INTEGER,
    "observaciones" TEXT,
    "creadoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,

    CONSTRAINT "rendicion_gasto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rendicion_gasto_gastoDiaId_key" ON "rendicion_gasto"("gastoDiaId");

-- CreateIndex
CREATE UNIQUE INDEX "rendicion_gasto_abonoArchivoId_key" ON "rendicion_gasto"("abonoArchivoId");

-- CreateIndex
CREATE UNIQUE INDEX "rendicion_gasto_sustentoArchivoId_key" ON "rendicion_gasto"("sustentoArchivoId");

-- CreateIndex
CREATE UNIQUE INDEX "rendicion_gasto_saldoArchivoId_key" ON "rendicion_gasto"("saldoArchivoId");

-- CreateIndex
CREATE INDEX "rendicion_gasto_fecha_idx" ON "rendicion_gasto"("fecha");

-- CreateIndex
CREATE INDEX "rendicion_gasto_baseId_fecha_idx" ON "rendicion_gasto"("baseId", "fecha");

-- CreateIndex
CREATE INDEX "rendicion_gasto_responsableId_idx" ON "rendicion_gasto"("responsableId");

-- AddForeignKey
ALTER TABLE "rendicion_gasto" ADD CONSTRAINT "rendicion_gasto_gastoDiaId_fkey" FOREIGN KEY ("gastoDiaId") REFERENCES "gasto_dia"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rendicion_gasto" ADD CONSTRAINT "rendicion_gasto_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rendicion_gasto" ADD CONSTRAINT "rendicion_gasto_responsableId_fkey" FOREIGN KEY ("responsableId") REFERENCES "persona"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rendicion_gasto" ADD CONSTRAINT "rendicion_gasto_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rendicion_gasto" ADD CONSTRAINT "rendicion_gasto_abonoArchivoId_fkey" FOREIGN KEY ("abonoArchivoId") REFERENCES "archivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rendicion_gasto" ADD CONSTRAINT "rendicion_gasto_sustentoArchivoId_fkey" FOREIGN KEY ("sustentoArchivoId") REFERENCES "archivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rendicion_gasto" ADD CONSTRAINT "rendicion_gasto_saldoArchivoId_fkey" FOREIGN KEY ("saldoArchivoId") REFERENCES "archivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Una rendición por cada gasto que ya existe en el registro diario.
INSERT INTO "rendicion_gasto" ("gastoDiaId", "fecha", "baseId", "responsableId", "moneda", "creadoPorId", "creadoEn")
SELECT g."id", d."fecha", s."baseId", g."personaId", g."moneda", g."creadoPorId", g."creadoEn"
FROM "gasto_dia" g
JOIN "servicio_dia" d ON d."id" = g."servicioDiaId"
JOIN "servicio" s ON s."id" = d."servicioId";
