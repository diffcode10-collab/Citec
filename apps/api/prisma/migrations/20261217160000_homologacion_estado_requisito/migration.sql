-- REQ-072: cada requisito de homologación tiene su propio estado (mismo flujo que la homologación).
-- Los requisitos existentes toman: Concluido si ya estaban subsanados; si no, el estado que tenía
-- la homologación de su servicio (Elaborado si aún no se enviaba).

-- AlterTable
ALTER TABLE "requisito_homologacion" ADD COLUMN "estado" "EstadoHomologacion" NOT NULL DEFAULT 'ELABORADO';

UPDATE "requisito_homologacion" r
SET "estado" = CASE
  WHEN r."subsanado" THEN 'CONCLUIDO'::"EstadoHomologacion"
  ELSE COALESCE(
    (SELECT CASE s."estadoHomologacion"
              WHEN 'CONCLUIDO' THEN 'LEVANTAMIENTO_OBSERVACIONES'::"EstadoHomologacion"
              ELSE s."estadoHomologacion"
            END
     FROM "servicio" s WHERE s."id" = r."servicioId"),
    'ELABORADO'::"EstadoHomologacion")
END;
