-- REQ-111: días de anticipación del aviso de vencimiento de SCTR, examen médico e inducción.
-- Idempotente: no pisa un valor que ya exista.
INSERT INTO "parametro" ("clave", "grupo", "nombre", "descripcion", "tipo", "valor", "actualizadoEn")
VALUES
  ('DIAS_AVISO_DOCUMENTOS', 'alertas', 'Aviso de vencimiento de documentos del personal (días)',
   'Días antes del vencimiento del SCTR, el examen médico o la inducción en que se avisa',
   'LISTA_NUMEROS', '30,7', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
