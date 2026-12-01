-- REQ-053: «Recertificación» pasa a ser «Recertificación / Emisiones acústicas» (una sola
-- actividad) y se agrega la actividad principal «Otros».
-- Solo datos: no cambia el esquema. Es idempotente y deja cada cambio en la bitácora.
-- En una base nueva (sin actividades) no hace nada: el seed crea las actividades ya con estos
-- nombres.

-- 1. Renombra Recertificación, solo si conserva el nombre del seed (no pisa un nombre editado
--    en Maestros).
WITH renombrada AS (
  UPDATE "actividad_principal"
     SET "nombre" = 'Recertificación / Emisiones acústicas'
   WHERE "codigo" = 'RECERTIFICACION'
     AND "nombre" = 'Recertificación'
  RETURNING "id"
)
INSERT INTO "bitacora" ("entidad", "entidadId", "accion", "antes", "despues", "motivo")
SELECT 'ActividadPrincipal',
       "id"::text,
       'EDITAR',
       jsonb_build_object('nombre', 'Recertificación'),
       jsonb_build_object('nombre', 'Recertificación / Emisiones acústicas'),
       'REQ-053: recertificación y emisiones acústicas son una sola actividad'
  FROM renombrada;

-- 2. Crea «Otros» si la base ya tiene actividades y aún no existe. No tiene ayuda memoria ni
--    activo fijo; su código de servicio sugerido es OTS (si el acta trae uno conocido, manda el
--    del acta).
WITH creada AS (
  INSERT INTO "actividad_principal"
    ("codigo", "nombre", "codigoServicioId", "activoActaId", "usaSerieTanque", "orden")
  SELECT 'OTROS',
         'Otros',
         (SELECT "id" FROM "catalogo_item" WHERE "tipo" = 'CODIGO_SERVICIO' AND "codigo" = 'OTS'),
         NULL,
         false,
         (SELECT COALESCE(MAX("orden"), -1) + 1 FROM "actividad_principal")
   WHERE EXISTS (SELECT 1 FROM "actividad_principal")
     AND NOT EXISTS (SELECT 1 FROM "actividad_principal" WHERE "codigo" = 'OTROS')
  RETURNING "id", "codigo", "nombre", "codigoServicioId", "activoActaId", "usaSerieTanque",
            "orden", "activo"
)
INSERT INTO "bitacora" ("entidad", "entidadId", "accion", "despues", "motivo")
SELECT 'ActividadPrincipal',
       "id"::text,
       'CREAR',
       to_jsonb(creada),
       'REQ-053: actividad principal «Otros»'
  FROM creada;
