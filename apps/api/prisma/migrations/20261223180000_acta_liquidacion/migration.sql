-- REQ-099 (fuera del contrato): módulo «Acta de liquidación». Expediente que se envía a Solgas
-- por cada servicio ejecutado: carátula, cotización, informe con fotos, anexos y legajo.

-- AlterTable
ALTER TABLE "instalacion" ADD COLUMN     "ruc" VARCHAR(15);

-- AlterTable
ALTER TABLE "partida" ADD COLUMN     "fraseConclusion" VARCHAR(300);

-- AlterTable
ALTER TABLE "tanque" ADD COLUMN     "accesorios" JSONB,
ADD COLUMN     "fabricante" VARCHAR(80);

-- CreateTable
CREATE TABLE "firmante" (
    "id" SERIAL NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "cargo" VARCHAR(120),
    "documento" VARCHAR(20),
    "colegiatura" VARCHAR(40),
    "telefono" VARCHAR(40),
    "correo" VARCHAR(120),
    "firmaArchivoId" INTEGER,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "firmante_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "firmante_documento" (
    "id" SERIAL NOT NULL,
    "firmanteId" INTEGER NOT NULL,
    "titulo" VARCHAR(160) NOT NULL,
    "archivoId" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "vence" DATE,
    "retiradoEn" TIMESTAMP(3),
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "firmante_documento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expediente_acta" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "datos" JSONB NOT NULL DEFAULT '{}',
    "responsableId" INTEGER,
    "cotizadorId" INTEGER,
    "ingenieroId" INTEGER,
    "incluirLegajo" BOOLEAN NOT NULL DEFAULT true,
    "actualizadoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expediente_acta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expediente_grupo_foto" (
    "id" SERIAL NOT NULL,
    "expedienteId" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "descripcion" VARCHAR(300) NOT NULL,
    "retiradoEn" TIMESTAMP(3),
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expediente_grupo_foto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expediente_adjunto" (
    "id" SERIAL NOT NULL,
    "expedienteId" INTEGER NOT NULL,
    "archivoId" INTEGER NOT NULL,
    "clase" VARCHAR(10) NOT NULL,
    "grupoId" INTEGER,
    "tipo" VARCHAR(30),
    "titulo" VARCHAR(160),
    "orden" INTEGER NOT NULL DEFAULT 0,
    "retiradoEn" TIMESTAMP(3),
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expediente_adjunto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expediente_version" (
    "id" SERIAL NOT NULL,
    "expedienteId" INTEGER NOT NULL,
    "numero" INTEGER NOT NULL,
    "archivoId" INTEGER NOT NULL,
    "paginas" INTEGER NOT NULL,
    "generadoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expediente_version_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "firmante_firmaArchivoId_key" ON "firmante"("firmaArchivoId");

-- CreateIndex
CREATE UNIQUE INDEX "firmante_documento_archivoId_key" ON "firmante_documento"("archivoId");

-- CreateIndex
CREATE INDEX "firmante_documento_firmanteId_idx" ON "firmante_documento"("firmanteId");

-- CreateIndex
CREATE UNIQUE INDEX "expediente_acta_servicioId_key" ON "expediente_acta"("servicioId");

-- CreateIndex
CREATE INDEX "expediente_grupo_foto_expedienteId_idx" ON "expediente_grupo_foto"("expedienteId");

-- CreateIndex
CREATE UNIQUE INDEX "expediente_adjunto_archivoId_key" ON "expediente_adjunto"("archivoId");

-- CreateIndex
CREATE INDEX "expediente_adjunto_expedienteId_idx" ON "expediente_adjunto"("expedienteId");

-- CreateIndex
CREATE INDEX "expediente_adjunto_grupoId_idx" ON "expediente_adjunto"("grupoId");

-- CreateIndex
CREATE UNIQUE INDEX "expediente_version_archivoId_key" ON "expediente_version"("archivoId");

-- CreateIndex
CREATE UNIQUE INDEX "expediente_version_expedienteId_numero_key" ON "expediente_version"("expedienteId", "numero");

-- AddForeignKey
ALTER TABLE "firmante" ADD CONSTRAINT "firmante_firmaArchivoId_fkey" FOREIGN KEY ("firmaArchivoId") REFERENCES "archivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "firmante_documento" ADD CONSTRAINT "firmante_documento_firmanteId_fkey" FOREIGN KEY ("firmanteId") REFERENCES "firmante"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "firmante_documento" ADD CONSTRAINT "firmante_documento_archivoId_fkey" FOREIGN KEY ("archivoId") REFERENCES "archivo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_acta" ADD CONSTRAINT "expediente_acta_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_acta" ADD CONSTRAINT "expediente_acta_responsableId_fkey" FOREIGN KEY ("responsableId") REFERENCES "firmante"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_acta" ADD CONSTRAINT "expediente_acta_cotizadorId_fkey" FOREIGN KEY ("cotizadorId") REFERENCES "firmante"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_acta" ADD CONSTRAINT "expediente_acta_ingenieroId_fkey" FOREIGN KEY ("ingenieroId") REFERENCES "firmante"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_grupo_foto" ADD CONSTRAINT "expediente_grupo_foto_expedienteId_fkey" FOREIGN KEY ("expedienteId") REFERENCES "expediente_acta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_adjunto" ADD CONSTRAINT "expediente_adjunto_expedienteId_fkey" FOREIGN KEY ("expedienteId") REFERENCES "expediente_acta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_adjunto" ADD CONSTRAINT "expediente_adjunto_archivoId_fkey" FOREIGN KEY ("archivoId") REFERENCES "archivo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_adjunto" ADD CONSTRAINT "expediente_adjunto_grupoId_fkey" FOREIGN KEY ("grupoId") REFERENCES "expediente_grupo_foto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_version" ADD CONSTRAINT "expediente_version_expedienteId_fkey" FOREIGN KEY ("expedienteId") REFERENCES "expediente_acta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_version" ADD CONSTRAINT "expediente_version_archivoId_fkey" FOREIGN KEY ("archivoId") REFERENCES "archivo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_version" ADD CONSTRAINT "expediente_version_generadoPorId_fkey" FOREIGN KEY ("generadoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Permiso inicial del módulo: Gerencia, Coordinación y Administración (REQ-096).
INSERT INTO "permiso_modulo" ("rol", "modulo") VALUES
  ('GERENCIA', 'ACTA_LIQUIDACION'),
  ('COORDINACION', 'ACTA_LIQUIDACION'),
  ('ADMINISTRACION', 'ACTA_LIQUIDACION');
