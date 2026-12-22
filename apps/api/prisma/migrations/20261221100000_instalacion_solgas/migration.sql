-- REQ-073: datos de referencia de Solgas por instalación (base B2B): nombre de la instalación,
-- canal, ficha según SAP, dirección de Osinergmin, coordenadas y tanques según SAP.
-- Tabla nueva, sin relación con `instalacion`: se busca por el número de instalación, así los datos
-- sirven también para las instalaciones que todavía no están en el maestro.

-- CreateTable
CREATE TABLE "instalacion_solgas" (
    "id" SERIAL NOT NULL,
    "numero" VARCHAR(20) NOT NULL,
    "nombreInstalacion" VARCHAR(160),
    "canal" VARCHAR(20),
    "fichaSap" VARCHAR(60),
    "direccionOsinergmin" VARCHAR(300),
    "distritoOsinergmin" VARCHAR(80),
    "provinciaOsinergmin" VARCHAR(80),
    "departamentoOsinergmin" VARCHAR(80),
    "latitud" DECIMAL(10,7),
    "longitud" DECIMAL(10,7),
    "tanquesSap" JSONB NOT NULL DEFAULT '[]',
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "instalacion_solgas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "instalacion_solgas_numero_key" ON "instalacion_solgas"("numero");
