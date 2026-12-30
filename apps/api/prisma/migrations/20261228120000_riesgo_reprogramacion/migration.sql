-- REQ-114: desde cuántas reprogramaciones se marca una instalación con riesgo.
-- Idempotente: no pisa un valor que ya exista.
INSERT INTO "parametro" ("clave", "grupo", "nombre", "descripcion", "tipo", "valor", "actualizadoEn")
VALUES
  ('RIESGO_REPROGRAMACIONES_DESDE', 'programacion', 'Marcar riesgo desde N reprogramaciones',
   'Reprogramaciones de una instalación, sumando todos sus servicios, desde las que se marca con riesgo de reprogramación. Un motivo repetido también la marca. 0 desactiva la marca',
   'NUMERO', '2', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
