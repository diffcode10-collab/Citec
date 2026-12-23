-- REQ-100 (Fase 3): plantillas de informe técnico por actividad. Cada plantilla trae su lista
-- de fotos (checklist) y sus conclusiones; los grupos de fotos del acta pasan a ser casilleros.

-- CreateTable
CREATE TABLE "plantilla_informe" (
    "id" SERIAL NOT NULL,
    "nombre" VARCHAR(80) NOT NULL,
    "titulo" VARCHAR(120) NOT NULL,
    "conclusiones" JSONB NOT NULL DEFAULT '[]',
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plantilla_informe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plantilla_informe_item" (
    "id" SERIAL NOT NULL,
    "plantillaId" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "descripcion" VARCHAR(200) NOT NULL,
    "modo" VARCHAR(15) NOT NULL DEFAULT 'FOTO',
    "fotosMinimas" INTEGER NOT NULL DEFAULT 1,
    "porTanque" BOOLEAN NOT NULL DEFAULT false,
    "obligatorio" BOOLEAN NOT NULL DEFAULT true,
    "retiradoEn" TIMESTAMP(3),
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plantilla_informe_item_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "actividad_principal" ADD COLUMN "plantillaInformeId" INTEGER;

-- AlterTable
ALTER TABLE "expediente_grupo_foto" ADD COLUMN "plantillaItemId" INTEGER,
ADD COLUMN "tanqueId" INTEGER,
ADD COLUMN "modo" VARCHAR(15) NOT NULL DEFAULT 'LIBRE',
ADD COLUMN "fotosMinimas" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "obligatorio" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "verificado" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "plantilla_informe_nombre_key" ON "plantilla_informe"("nombre");

-- CreateIndex
CREATE INDEX "plantilla_informe_item_plantillaId_idx" ON "plantilla_informe_item"("plantillaId");

-- AddForeignKey
ALTER TABLE "plantilla_informe_item" ADD CONSTRAINT "plantilla_informe_item_plantillaId_fkey" FOREIGN KEY ("plantillaId") REFERENCES "plantilla_informe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actividad_principal" ADD CONSTRAINT "actividad_principal_plantillaInformeId_fkey" FOREIGN KEY ("plantillaInformeId") REFERENCES "plantilla_informe"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_grupo_foto" ADD CONSTRAINT "expediente_grupo_foto_plantillaItemId_fkey" FOREIGN KEY ("plantillaItemId") REFERENCES "plantilla_informe_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expediente_grupo_foto" ADD CONSTRAINT "expediente_grupo_foto_tanqueId_fkey" FOREIGN KEY ("tanqueId") REFERENCES "tanque"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Plantillas iniciales, según los formatos de informe y los checklists de fotos de CITEC.

INSERT INTO "plantilla_informe" ("nombre", "titulo", "conclusiones") VALUES ('Mantenimiento y visita técnica', 'INFORME DE VISITA TÉCNICA Y MANTENIMIENTO', '[]'::jsonb);

INSERT INTO "plantilla_informe_item" ("plantillaId", "orden", "descripcion", "modo", "fotosMinimas", "porTanque", "obligatorio")
SELECT p."id", v.* FROM "plantilla_informe" p, (VALUES
  (1, 'Fachada de la instalación', 'FOTO', 1, false, true),
  (2, 'Vista panorámica del tanque', 'ANTES_DESPUES', 2, true, true),
  (3, 'Placa del tanque', 'FOTO', 1, true, true),
  (4, 'Válvula de llenado', 'ANTES_DESPUES', 2, true, true),
  (5, 'Válvula de seguridad', 'ANTES_DESPUES', 2, true, true),
  (6, 'Multiválvula', 'ANTES_DESPUES', 2, true, true),
  (7, 'Válvula de drenaje', 'ANTES_DESPUES', 2, true, true),
  (8, 'Medidor de nivel', 'ANTES_DESPUES', 2, true, true),
  (9, 'Dial', 'ANTES_DESPUES', 2, true, true),
  (10, 'Manómetro en la multiválvula (0-300 psi)', 'ANTES_DESPUES', 2, true, true),
  (11, 'Manómetro en el regulador de primera etapa (0-60 psi)', 'ANTES_DESPUES', 2, false, true),
  (12, 'Válvulas de corte en las líneas de llenado, retorno y consumo', 'ANTES_DESPUES', 2, false, true),
  (13, 'Líneas de llenado, retorno, consumo y consumo líquido', 'ANTES_DESPUES', 2, false, true),
  (14, 'Chicote pool', 'ANTES_DESPUES', 2, false, true),
  (15, 'Regulador de primera etapa', 'ANTES_DESPUES', 2, false, true),
  (16, 'Regulador de segunda etapa', 'ANTES_DESPUES', 2, false, true),
  (17, 'Manómetro en el regulador de segunda etapa', 'FOTO', 1, false, true),
  (18, 'Anclajes y pernos del tanque', 'ANTES_DESPUES', 2, true, true),
  (19, 'Bases de concreto', 'FOTO', 1, true, true),
  (20, 'Escalera de dos pasos (tanques de 500 gal o más)', 'FOTO', 1, true, false),
  (21, 'Extintor: certificación, vencimiento, prueba hidrostática, manómetro y gabinete', 'FOTO', 1, false, true),
  (22, 'Válvula de alivio de 38 psi', 'ANTES_DESPUES', 2, false, true),
  (23, 'Válvula de alivio hidrostático de 450 psi en líneas líquidas', 'ANTES_DESPUES', 2, false, true),
  (24, 'Válvula Pull Away', 'FOTO', 1, false, false),
  (25, 'Vaporizador', 'ANTES_DESPUES', 2, false, false),
  (26, 'Placa del vaporizador', 'FOTO', 1, false, false),
  (27, 'Decantador', 'ANTES_DESPUES', 2, false, false),
  (28, 'Placa del decantador', 'FOTO', 1, false, false),
  (29, 'Quemador', 'ANTES_DESPUES', 2, false, false),
  (30, 'Dispensador de gas', 'ANTES_DESPUES', 2, false, false),
  (31, 'Bomba', 'ANTES_DESPUES', 2, false, false),
  (32, 'Tablero', 'ANTES_DESPUES', 2, false, false),
  (33, 'Estabilizador', 'ANTES_DESPUES', 2, false, false),
  (34, 'Detector', 'ANTES_DESPUES', 2, false, false),
  (35, 'Caja de toma de recarga', 'ANTES_DESPUES', 2, false, true),
  (36, 'Válvula de llenado en la toma', 'ANTES_DESPUES', 2, false, true),
  (37, 'Válvula de retorno en la toma', 'ANTES_DESPUES', 2, false, true),
  (38, 'Video de las pruebas jabonosas', 'VIDEO', 0, false, true),
  (39, 'Zona de acceso al tanque', 'FOTO', 1, false, true),
  (40, 'Prueba de hermeticidad a la línea de consumo (60 psi)', 'ANTES_DESPUES', 2, false, true),
  (41, 'Prueba de hermeticidad a las líneas líquidas (350 psi)', 'ANTES_DESPUES', 2, false, true),
  (42, 'Redes internas en los galpones (granjas)', 'FOTO', 1, false, false),
  (43, 'Medidas de los ductos (más de 3 m)', 'FOTO', 1, false, true),
  (44, 'Medidas de los cables eléctricos respecto a la válvula de seguridad (más de 4.6 m)', 'FOTO', 1, false, true),
  (45, 'Medidas de los aires acondicionados respecto al tanque (más de 6.1 m)', 'FOTO', 1, false, true),
  (46, 'Medidas de los materiales inflamables (más de 3 m)', 'FOTO', 1, false, true),
  (47, 'Protectores antichoques', 'FOTO', 1, false, false),
  (48, 'Letreros de seguridad en el cerco perimétrico', 'FOTO', 1, false, false),
  (49, 'Sticker de mantenimiento', 'FOTO', 1, true, true),
  (50, 'Pruebas jabonosas a los medidores (instalaciones canalizadas)', 'FOTO', 1, false, false)
) AS v WHERE p."nombre" = 'Mantenimiento y visita técnica';

UPDATE "actividad_principal" SET "plantillaInformeId" = (SELECT "id" FROM "plantilla_informe" WHERE "nombre" = 'Mantenimiento y visita técnica')
WHERE "codigo" IN ('PREVENTIVO', 'CORRECTIVO', 'INSPECCION');

INSERT INTO "plantilla_informe" ("nombre", "titulo", "conclusiones") VALUES ('Cambio de válvulas', 'INFORME DE CAMBIO DE VÁLVULAS', '["Se realizó el reemplazo de las válvulas del tanque de GLP: válvula de llenado, de seguridad, de drenaje, multiválvula y medidor de nivel.", "Se realizaron las operaciones de trasiego de GLP, quemado y purgado.", "Se realizó la prueba jabonosa a las válvulas y se validó que no exista fuga de gas ni caída de presión con una prueba de hermeticidad a 120 psi."]'::jsonb);

INSERT INTO "plantilla_informe_item" ("plantillaId", "orden", "descripcion", "modo", "fotosMinimas", "porTanque", "obligatorio")
SELECT p."id", v.* FROM "plantilla_informe" p, (VALUES
  (1, 'Fachada de la instalación', 'FOTO', 1, false, true),
  (2, 'Vista panorámica del tanque', 'FOTO', 1, true, true),
  (3, 'Placa del tanque', 'FOTO', 1, true, true),
  (4, 'Válvula de llenado', 'ANTES_DESPUES', 2, true, true),
  (5, 'Válvula de seguridad', 'ANTES_DESPUES', 2, true, true),
  (6, 'Multiválvula', 'ANTES_DESPUES', 2, true, true),
  (7, 'Válvula de drenaje', 'ANTES_DESPUES', 2, true, true),
  (8, 'Medidor de nivel', 'ANTES_DESPUES', 2, true, true),
  (9, 'Dial', 'ANTES_DESPUES', 2, true, true),
  (10, 'Video de las pruebas jabonosas de las válvulas', 'VIDEO', 0, false, true),
  (11, 'Quemado de GLP residual', 'FOTO', 1, false, true),
  (12, 'Trasiego de GLP', 'FOTO', 1, false, true),
  (13, 'Presurización a 120 psi por 1 hora', 'FOTO', 1, false, true)
) AS v WHERE p."nombre" = 'Cambio de válvulas';

UPDATE "actividad_principal" SET "plantillaInformeId" = (SELECT "id" FROM "plantilla_informe" WHERE "nombre" = 'Cambio de válvulas')
WHERE "codigo" IN ('CAMBIO_VALVULAS');

INSERT INTO "plantilla_informe" ("nombre", "titulo", "conclusiones") VALUES ('Presurización de nitrógeno', 'INFORME DE PRESURIZACIÓN DE NITRÓGENO', '["Se realizó el inyecto de nitrógeno de forma progresiva, según las indicaciones de los inspectores, para el ensayo de emisiones acústicas.", "Después de la prueba se purgó el nitrógeno y el tanque quedó a la presión inicial encontrada.", "Se revisaron las conexiones con prueba jabonosa, sin evidencia de fuga ni caída de presión."]'::jsonb);

INSERT INTO "plantilla_informe_item" ("plantillaId", "orden", "descripcion", "modo", "fotosMinimas", "porTanque", "obligatorio")
SELECT p."id", v.* FROM "plantilla_informe" p, (VALUES
  (1, 'Fachada de la instalación', 'FOTO', 1, false, true),
  (2, 'Vista panorámica del tanque', 'FOTO', 1, true, true),
  (3, 'Placa del tanque', 'FOTO', 1, true, true),
  (4, 'Medidor de nivel inicial', 'FOTO', 1, true, true),
  (5, 'Manómetro en la multiválvula (0-300 psi)', 'ANTES_DESPUES', 2, true, true),
  (6, 'Incremento de presión con nitrógeno', 'FOTO', 4, true, true),
  (7, 'Pruebas jabonosas en las conexiones', 'FOTO', 1, false, true),
  (8, 'Video de las pruebas jabonosas', 'VIDEO', 0, false, true)
) AS v WHERE p."nombre" = 'Presurización de nitrógeno';

UPDATE "actividad_principal" SET "plantillaInformeId" = (SELECT "id" FROM "plantilla_informe" WHERE "nombre" = 'Presurización de nitrógeno')
WHERE "codigo" IN ('RECERTIFICACION', 'INYECTO_ASISTIDO');
