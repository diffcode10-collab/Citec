-- REQ-149: plantilla de informe para Rotación, según un expediente real de CITEC. Las fotos dicen
-- si son del tanque retirado o del nuevo, así que no se repiten «por tanque». En las conclusiones,
-- {retirado} y {nuevo} se cambian por la serie de cada tanque al proponerlas.
-- Si CITEC ya creó una plantilla con ese nombre, o ya asignó otra a Rotación, se respeta.

WITH nueva AS (
  INSERT INTO "plantilla_informe" ("nombre", "titulo", "conclusiones")
  VALUES (
    'Rotación de tanque',
    'INFORME DE ROTACIÓN DE TANQUE',
    '["Se realizó la inspección visual y la delimitación de la zona de trabajo para ejecutar las actividades en condiciones seguras.", "Se efectuó el trasiego de GLP del tanque {retirado} al tanque {nuevo}.", "Se realizó la desconexión, el bloqueo de las líneas de consumo y el desanclaje del tanque {retirado}.", "Se ejecutó el izaje y el retiro del tanque {retirado}.", "Se efectuó el izaje y el anclaje del tanque {nuevo} en su ubicación.", "Se realizó la prueba de hermeticidad durante una hora y la prueba jabonosa para verificar la ausencia de fugas.", "Se dejó el área de trabajo limpia y ordenada, con la instalación operativa."]'::jsonb
  )
  ON CONFLICT ("nombre") DO NOTHING
  RETURNING "id"
)
INSERT INTO "plantilla_informe_item" ("plantillaId", "orden", "descripcion", "modo", "fotosMinimas", "porTanque", "obligatorio")
SELECT nueva."id", v.* FROM nueva, (VALUES
  (1, 'Fachada de la instalación', 'FOTO', 1, false, true),
  (2, 'Tanque retirado: vista panorámica', 'FOTO', 1, false, true),
  (3, 'Tanque retirado: placa', 'FOTO', 1, false, true),
  (4, 'Tanque retirado: válvulas de llenado, seguridad, drenaje, multiválvula y medidor', 'FOTO', 5, false, true),
  (5, 'Tanque nuevo: vista panorámica', 'FOTO', 1, false, true),
  (6, 'Tanque nuevo: placa', 'FOTO', 1, false, true),
  (7, 'Tanque nuevo: válvulas de llenado, seguridad, drenaje, multiválvula y medidor', 'FOTO', 5, false, true),
  (8, 'Trasiego de GLP', 'FOTO', 1, false, false),
  (9, 'Desanclaje e izaje del tanque retirado', 'FOTO', 2, false, true),
  (10, 'Izaje y anclaje del tanque nuevo', 'FOTO', 2, false, true),
  (11, 'Pintado y logotipos del tanque nuevo', 'FOTO', 2, false, false),
  (12, 'Prueba de hermeticidad del tanque nuevo', 'FOTO', 2, false, true),
  (13, 'Medida y corrección de las bases de concreto', 'ANTES_DESPUES', 2, false, false),
  (14, 'Prueba jabonosa', 'FOTO', 1, false, true)
) AS v;

UPDATE "actividad_principal"
SET "plantillaInformeId" = (SELECT "id" FROM "plantilla_informe" WHERE "nombre" = 'Rotación de tanque')
WHERE "codigo" = 'ROTACION' AND "plantillaInformeId" IS NULL;
