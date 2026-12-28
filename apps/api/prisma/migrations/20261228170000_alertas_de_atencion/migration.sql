-- REQ-120: tolerancia de la alerta de servicio programado sin inicio.
-- Idempotente: no pisa un valor que ya exista.
INSERT INTO "parametro" ("clave", "grupo", "nombre", "descripcion", "tipo", "valor", "actualizadoEn")
VALUES
  ('MINUTOS_TOLERANCIA_INICIO', 'alertas', 'Tolerancia para la alerta «Sin inicio» (minutos)',
   'Minutos después de la hora programada en que un servicio sin inicio registrado empieza a avisar',
   'NUMERO', '30', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
