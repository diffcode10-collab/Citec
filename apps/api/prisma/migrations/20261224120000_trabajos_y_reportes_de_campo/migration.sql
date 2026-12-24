-- REQ-104: lo que el líder informa desde la app: partidas cotizadas que se hicieron y adicionales
-- propuestos con su foto de sustento.

-- CreateTable
CREATE TABLE "trabajo_campo" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "lineaId" INTEGER NOT NULL,
    "servicioDiaId" INTEGER NOT NULL,
    "realizado" BOOLEAN NOT NULL,
    "marcadoPorId" INTEGER NOT NULL,
    "marcadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trabajo_campo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reporte_campo" (
    "id" SERIAL NOT NULL,
    "operacionCampoId" UUID NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "servicioDiaId" INTEGER NOT NULL,
    "tipo" VARCHAR(20) NOT NULL,
    "descripcion" VARCHAR(1000) NOT NULL,
    "cantidad" DECIMAL(12,4),
    "archivoId" INTEGER,
    "estado" VARCHAR(12) NOT NULL DEFAULT 'PENDIENTE',
    "respuesta" VARCHAR(500),
    "adicionalId" INTEGER,
    "creadoPorId" INTEGER NOT NULL,
    "ocurridoEn" TIMESTAMP(3) NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atendidoPorId" INTEGER,
    "atendidoEn" TIMESTAMP(3),

    CONSTRAINT "reporte_campo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "trabajo_campo_lineaId_key" ON "trabajo_campo"("lineaId");

-- CreateIndex
CREATE INDEX "trabajo_campo_servicioId_idx" ON "trabajo_campo"("servicioId");

-- CreateIndex
CREATE UNIQUE INDEX "reporte_campo_operacionCampoId_key" ON "reporte_campo"("operacionCampoId");

-- CreateIndex
CREATE UNIQUE INDEX "reporte_campo_archivoId_key" ON "reporte_campo"("archivoId");

-- CreateIndex
CREATE UNIQUE INDEX "reporte_campo_adicionalId_key" ON "reporte_campo"("adicionalId");

-- CreateIndex
CREATE INDEX "reporte_campo_servicioId_idx" ON "reporte_campo"("servicioId");

-- CreateIndex
CREATE INDEX "reporte_campo_estado_idx" ON "reporte_campo"("estado");

-- AddForeignKey
ALTER TABLE "trabajo_campo" ADD CONSTRAINT "trabajo_campo_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trabajo_campo" ADD CONSTRAINT "trabajo_campo_lineaId_fkey" FOREIGN KEY ("lineaId") REFERENCES "linea_valorizacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trabajo_campo" ADD CONSTRAINT "trabajo_campo_servicioDiaId_fkey" FOREIGN KEY ("servicioDiaId") REFERENCES "servicio_dia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trabajo_campo" ADD CONSTRAINT "trabajo_campo_marcadoPorId_fkey" FOREIGN KEY ("marcadoPorId") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reporte_campo" ADD CONSTRAINT "reporte_campo_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reporte_campo" ADD CONSTRAINT "reporte_campo_servicioDiaId_fkey" FOREIGN KEY ("servicioDiaId") REFERENCES "servicio_dia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reporte_campo" ADD CONSTRAINT "reporte_campo_archivoId_fkey" FOREIGN KEY ("archivoId") REFERENCES "archivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reporte_campo" ADD CONSTRAINT "reporte_campo_adicionalId_fkey" FOREIGN KEY ("adicionalId") REFERENCES "adicional"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reporte_campo" ADD CONSTRAINT "reporte_campo_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reporte_campo" ADD CONSTRAINT "reporte_campo_atendidoPorId_fkey" FOREIGN KEY ("atendidoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

