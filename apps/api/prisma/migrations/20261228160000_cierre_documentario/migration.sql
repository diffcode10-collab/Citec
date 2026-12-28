-- REQ-119: plazo para completar el informe y el acta desde la culminación.
-- Idempotente: no pisa un valor que ya exista.
INSERT INTO "parametro" ("clave", "grupo", "nombre", "descripcion", "tipo", "valor", "actualizadoEn")
VALUES
  ('DIAS_CIERRE_DOCUMENTARIO', 'alertas', 'Plazo del cierre documentario (días)',
   'Días desde la culminación para completar el informe y el acta. 0 desactiva el plazo',
   'NUMERO', '7', CURRENT_TIMESTAMP),
  ('DIAS_AVISO_CIERRE', 'alertas', 'Aviso del cierre documentario (días)',
   'Días antes de que venza el plazo en que se avisa; también se avisa al vencer',
   'LISTA_NUMEROS', '2', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
