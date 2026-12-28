-- REQ-117: requisitos de acceso de la instalación e intentos de contacto con el cliente.
ALTER TABLE "instalacion" ADD COLUMN "requisitosAcceso" VARCHAR(1000);

ALTER TYPE "TipoHistorial" ADD VALUE 'CONTACTO';

CREATE TYPE "MedioContacto" AS ENUM ('LLAMADA', 'WHATSAPP', 'CORREO', 'PRESENCIAL');
CREATE TYPE "ResultadoContacto" AS ENUM ('CONFIRMA', 'PIDE_OTRA_FECHA', 'MENSAJE_ENVIADO', 'SIN_RESPUESTA', 'DATO_ERRADO');

CREATE TABLE "contacto_cliente" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL,
    "medio" "MedioContacto" NOT NULL,
    "resultado" "ResultadoContacto" NOT NULL,
    "comentario" VARCHAR(500),
    "fechaCita" DATE,
    "registradoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contacto_cliente_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "contacto_cliente_servicioId_idx" ON "contacto_cliente"("servicioId");

ALTER TABLE "contacto_cliente" ADD CONSTRAINT "contacto_cliente_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "contacto_cliente" ADD CONSTRAINT "contacto_cliente_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
