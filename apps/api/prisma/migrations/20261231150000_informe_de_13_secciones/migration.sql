-- REQ-153: informe largo de inspección y mantenimiento (13 secciones). La plantilla dice qué
-- formato usa su informe y en qué sección sale cada foto; los accesorios en redes y los equipos se
-- guardan en la instalación, para que la siguiente acta ya los traiga.

ALTER TABLE "plantilla_informe" ADD COLUMN "formato" VARCHAR(10) NOT NULL DEFAULT 'CORTO';
ALTER TABLE "plantilla_informe_item" ADD COLUMN "seccion" VARCHAR(15) NOT NULL DEFAULT 'TRABAJOS';
ALTER TABLE "expediente_grupo_foto" ADD COLUMN "seccion" VARCHAR(15) NOT NULL DEFAULT 'TRABAJOS',
ADD COLUMN "sinFoto" VARCHAR(15);
ALTER TABLE "instalacion" ADD COLUMN "elementos" JSONB NOT NULL DEFAULT '{}';

-- El preventivo, el correctivo y la inspección se entregan con el informe largo.
UPDATE "plantilla_informe" SET "formato" = 'LARGO' WHERE "nombre" = 'Mantenimiento y visita técnica';

-- Fotos comunes a todas las plantillas de CITEC.
UPDATE "plantilla_informe_item" SET "seccion" = 'ESTABLECIMIENTO'
WHERE "descripcion" = 'Fachada de la instalación';
UPDATE "plantilla_informe_item" SET "seccion" = 'ELEMENTOS'
WHERE "descripcion" IN ('Vista panorámica del tanque', 'Placa del tanque');

-- En la de mantenimiento, cada foto de un elemento va a la sección 8; las pruebas son trabajos.
UPDATE "plantilla_informe_item" i SET "seccion" = 'ELEMENTOS'
FROM "plantilla_informe" p
WHERE i."plantillaId" = p."id" AND p."nombre" = 'Mantenimiento y visita técnica'
  AND i."modo" <> 'VIDEO'
  AND i."descripcion" <> 'Fachada de la instalación'
  AND i."descripcion" NOT ILIKE 'prueba%';

-- Los casilleros ya creados toman la sección de su ítem.
UPDATE "expediente_grupo_foto" g SET "seccion" = i."seccion"
FROM "plantilla_informe_item" i WHERE g."plantillaItemId" = i."id";
