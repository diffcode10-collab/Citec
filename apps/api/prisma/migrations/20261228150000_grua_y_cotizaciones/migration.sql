-- REQ-118: reglas de grúa, corrección por servicio y cotizaciones.
CREATE TABLE "regla_grua" (
    "id" SERIAL NOT NULL,
    "actividadId" INTEGER,
    "tipoTanqueId" INTEGER,
    "capacidadMinGal" DECIMAL(10,2),
    "capacidadMaxGal" DECIMAL(10,2),
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "regla_grua_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "grua_servicio" (
    "servicioId" INTEGER NOT NULL,
    "necesita" BOOLEAN,
    "motivo" VARCHAR(300),
    "horas" DECIMAL(6,2),

    CONSTRAINT "grua_servicio_pkey" PRIMARY KEY ("servicioId")
);

CREATE TABLE "cotizacion_grua" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "proveedor" VARCHAR(160) NOT NULL,
    "moneda" "Moneda" NOT NULL,
    "precioHora" DECIMAL(14,4) NOT NULL,
    "horasMinimas" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "movilizacion" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "certOperatividad" BOOLEAN NOT NULL DEFAULT false,
    "operadorCertificado" BOOLEAN NOT NULL DEFAULT false,
    "riggerCertificado" BOOLEAN NOT NULL DEFAULT false,
    "planIzaje" BOOLEAN NOT NULL DEFAULT false,
    "soat" BOOLEAN NOT NULL DEFAULT false,
    "poliza" BOOLEAN NOT NULL DEFAULT false,
    "observaciones" VARCHAR(500),
    "registradoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "elegidaEn" TIMESTAMP(3),
    "elegidaPorId" INTEGER,
    "motivoEleccion" VARCHAR(300),
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" VARCHAR(300),

    CONSTRAINT "cotizacion_grua_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "cotizacion_grua_servicioId_idx" ON "cotizacion_grua"("servicioId");

ALTER TABLE "regla_grua" ADD CONSTRAINT "regla_grua_actividadId_fkey" FOREIGN KEY ("actividadId") REFERENCES "actividad_principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "regla_grua" ADD CONSTRAINT "regla_grua_tipoTanqueId_fkey" FOREIGN KEY ("tipoTanqueId") REFERENCES "catalogo_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "grua_servicio" ADD CONSTRAINT "grua_servicio_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cotizacion_grua" ADD CONSTRAINT "cotizacion_grua_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cotizacion_grua" ADD CONSTRAINT "cotizacion_grua_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cotizacion_grua" ADD CONSTRAINT "cotizacion_grua_elegidaPorId_fkey" FOREIGN KEY ("elegidaPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
