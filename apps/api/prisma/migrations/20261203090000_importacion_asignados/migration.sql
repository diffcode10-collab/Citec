-- REQ-050: importación del Excel de asignados de Solgas por lote.
-- - Lote de importación (L-AAAAMMDD-NN) con el detalle fila por fila.
-- - Catálogos que se alimentan solos: servicio de Solgas (mapeado a la actividad principal),
--   alcance, rubro y clasificación.
-- - Servicio: datos de Solgas, lote que lo creó, base por confirmar y marca de revisión.
-- - Historial: tipo IMPORTACION (qué datos de Solgas cambió un lote).

-- AlterEnum
ALTER TYPE "TipoCatalogo" ADD VALUE 'SERVICIO_SOLGAS';
ALTER TYPE "TipoCatalogo" ADD VALUE 'ALCANCE';
ALTER TYPE "TipoCatalogo" ADD VALUE 'RUBRO';
ALTER TYPE "TipoCatalogo" ADD VALUE 'CLASIFICACION';

-- AlterEnum
ALTER TYPE "TipoHistorial" ADD VALUE 'IMPORTACION';

-- AlterTable
ALTER TABLE "catalogo_item" ADD COLUMN     "actividadId" INTEGER;

-- AlterTable
ALTER TABLE "instalacion" ADD COLUMN     "rubroId" INTEGER;

-- AlterTable
ALTER TABLE "servicio" ADD COLUMN     "alcanceId" INTEGER,
ADD COLUMN     "baseConfirmada" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "clasificacionId" INTEGER,
ADD COLUMN     "loteId" INTEGER,
ADD COLUMN     "revisarImportacion" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "servicioSolgasId" INTEGER;

-- CreateTable
CREATE TABLE "lote_importacion" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "archivoNombre" VARCHAR(260) NOT NULL,
    "archivoSha256" VARCHAR(64) NOT NULL,
    "usuarioId" INTEGER NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "filas" INTEGER NOT NULL,
    "nuevos" INTEGER NOT NULL,
    "actualizados" INTEGER NOT NULL,
    "omitidos" INTEGER NOT NULL,
    "conError" INTEGER NOT NULL,
    "detalle" JSONB NOT NULL,

    CONSTRAINT "lote_importacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lote_importacion_codigo_key" ON "lote_importacion"("codigo");

-- CreateIndex
CREATE INDEX "lote_importacion_archivoSha256_idx" ON "lote_importacion"("archivoSha256");

-- CreateIndex
CREATE INDEX "lote_importacion_creadoEn_idx" ON "lote_importacion"("creadoEn");

-- CreateIndex
CREATE INDEX "servicio_instalacionId_actividadId_idx" ON "servicio"("instalacionId", "actividadId");

-- CreateIndex
CREATE INDEX "servicio_loteId_idx" ON "servicio"("loteId");

-- AddForeignKey
ALTER TABLE "catalogo_item" ADD CONSTRAINT "catalogo_item_actividadId_fkey" FOREIGN KEY ("actividadId") REFERENCES "actividad_principal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instalacion" ADD CONSTRAINT "instalacion_rubroId_fkey" FOREIGN KEY ("rubroId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_servicioSolgasId_fkey" FOREIGN KEY ("servicioSolgasId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_clasificacionId_fkey" FOREIGN KEY ("clasificacionId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_alcanceId_fkey" FOREIGN KEY ("alcanceId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_loteId_fkey" FOREIGN KEY ("loteId") REFERENCES "lote_importacion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lote_importacion" ADD CONSTRAINT "lote_importacion_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Servicios de Solgas conocidos, mapeados a su actividad principal. Solo si la base ya tiene
-- actividades (en una base nueva los crea el seed). Idempotente y queda en la bitácora.
-- El tipo se compara como texto: un valor nuevo del enum no se puede usar en la misma
-- transacción en que se agrega.
WITH conocidos ("codigo", "nombre", "actividad", "orden") AS (
  VALUES
    ('ROTACION', 'Rotación', 'ROTACION', 0),
    ('CAMBIO_DE_VALVULAS', 'Cambio de Válvulas', 'CAMBIO_VALVULAS', 1),
    ('INSPECCION', 'Inspección', 'INSPECCION', 2),
    ('RECERTIFICACION', 'Recertificación', 'RECERTIFICACION', 3),
    ('INYECTO_ASISTIDO', 'Inyecto Asistido', 'INYECTO_ASISTIDO', 4),
    ('MANTENIMIENTO_CORRECTIVO_PROGR', 'Mantenimiento Correctivo Programado', 'CORRECTIVO', 5),
    ('MANTENIMIENTO_PREVENTIVO', 'Mantenimiento Preventivo', 'PREVENTIVO', 6)
),
creados AS (
  INSERT INTO "catalogo_item" ("tipo", "codigo", "nombre", "orden", "actividadId")
  SELECT 'SERVICIO_SOLGAS', c."codigo", c."nombre", c."orden", a."id"
    FROM conocidos c
    JOIN "actividad_principal" a ON a."codigo" = c."actividad"
   WHERE NOT EXISTS (
     SELECT 1 FROM "catalogo_item" i
      WHERE i."tipo"::text = 'SERVICIO_SOLGAS' AND i."codigo" = c."codigo"
   )
  RETURNING "id", "tipo", "codigo", "nombre", "orden", "actividadId"
)
INSERT INTO "bitacora" ("entidad", "entidadId", "accion", "despues", "motivo")
SELECT 'CatalogoItem',
       "id"::text,
       'CREAR',
       to_jsonb(creados),
       'REQ-050: servicio de Solgas mapeado a la actividad principal'
  FROM creados;
