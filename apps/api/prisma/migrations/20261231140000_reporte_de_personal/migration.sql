-- REQ-152: jornada y ocupación mínima del reporte de personal.
-- Idempotente: no pisa un valor que ya exista.
INSERT INTO "parametro" ("clave", "grupo", "nombre", "descripcion", "tipo", "valor", "actualizadoEn")
VALUES
  ('HORAS_JORNADA', 'programacion', 'Jornada normal de una persona (horas)',
   'Horas de un día normal de trabajo. Con ellas y los días laborables, el reporte de personal calcula la ocupación de cada persona',
   'NUMERO', '8', CURRENT_TIMESTAMP),
  ('OCUPACION_MINIMA', 'programacion', 'Poca asignación: ocupación menor de (%)',
   'El reporte de personal señala con «poca asignación» a quien queda por debajo de este porcentaje de su jornada',
   'PORCENTAJE', '50', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
