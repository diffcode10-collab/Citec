-- REQ-097 (fuera del contrato): control administrativo del servicio. Guarda solo lo que
-- Administración registra a mano; lo demás sale del servicio y del control de Solgas.

-- CreateTable
CREATE TABLE "control_administrativo" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "ot" VARCHAR(40),
    "estadoManttoneId" INTEGER,
    "estadoPagoManttoneId" INTEGER,
    "statusInforme" VARCHAR(20),
    "statusActaId" INTEGER,
    "fechaFirmaActa" DATE,
    "detraccionEstado" VARCHAR(20),
    "detraccionFechaPago" DATE,
    "detraccionMonto" DECIMAL(14,2),
    "fechaOrdenCompra" DATE,
    "fechaHes" DATE,
    "numeroFactura" VARCHAR(40),
    "fechaFacturacion" DATE,
    "fechaVencimiento" DATE,
    "pagoReal" DECIMAL(14,2),
    "fechaPago" DATE,
    "ordenTelebanking" VARCHAR(40),
    "observaciones" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "control_administrativo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "control_administrativo_servicioId_key" ON "control_administrativo"("servicioId");

-- AddForeignKey
ALTER TABLE "control_administrativo" ADD CONSTRAINT "control_administrativo_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "control_administrativo" ADD CONSTRAINT "control_administrativo_statusActaId_fkey" FOREIGN KEY ("statusActaId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "control_administrativo" ADD CONSTRAINT "control_administrativo_estadoManttoneId_fkey" FOREIGN KEY ("estadoManttoneId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "control_administrativo" ADD CONSTRAINT "control_administrativo_estadoPagoManttoneId_fkey" FOREIGN KEY ("estadoPagoManttoneId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Valores iniciales de las listas (se editan en Catálogos).
INSERT INTO "catalogo_item" ("tipo", "codigo", "nombre", "orden") VALUES
  ('STATUS_ACTA', 'PENDIENTE', 'Pendiente', 0),
  ('STATUS_ACTA', 'OBSERVADO', 'Observado', 1),
  ('STATUS_ACTA', 'EJECUTADO', 'Ejecutado', 2),
  ('STATUS_ACTA', 'ENTREGADO', 'Entregado', 3),
  ('STATUS_ACTA', 'FIRMADO', 'Firmado', 4),
  ('ESTADO_MANTTONE', 'ASIGNADO', 'Asignado', 0),
  ('ESTADO_MANTTONE', 'EJECUTADO', 'Ejecutado', 1),
  ('ESTADO_MANTTONE', 'APROBADO', 'Aprobado', 2),
  ('ESTADO_MANTTONE', 'OBSERVADO', 'Observado', 3),
  ('ESTADO_MANTTONE', 'CERTIFICADO', 'Certificado', 4),
  ('ESTADO_PAGO_MANTTONE', 'PENDIENTE', 'Pendiente', 0),
  ('ESTADO_PAGO_MANTTONE', 'EN_PROCESO_DE_PAGO', 'En proceso de pago', 1),
  ('ESTADO_PAGO_MANTTONE', 'PAGADO', 'Pagado', 2),
  ('ESTADO_PAGO_MANTTONE', 'OBSERVADO', 'Observado', 3),
  ('ESTADO_PAGO_MANTTONE', 'CERTIFICADO', 'Certificado', 4),
  ('ESTADO_PAGO_MANTTONE', 'RECHAZADO', 'Rechazado', 5),
  ('ESTADO_PAGO_MANTTONE', 'POR_CONTRATOS', 'Por contratos', 6)
ON CONFLICT ("tipo", "codigo") DO NOTHING;

-- Porcentaje con el que se sugiere la detracción (se edita en Parámetros).
INSERT INTO "parametro" ("clave", "grupo", "nombre", "descripcion", "tipo", "valor", "actualizadoEn")
VALUES ('DETRACCION', 'calculo', 'Detracción (%)', 'Sugerencia del módulo Administrativo, sobre el monto con IGV; el analista puede corregirla', 'PORCENTAJE', '12', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
