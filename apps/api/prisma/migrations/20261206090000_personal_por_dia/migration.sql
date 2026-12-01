-- REQ-059: armado de la cuadrilla de cada día con el personal disponible.
-- - Personal asignado a cada día de trabajo (`asignacion_personal`): la cuadrilla real del día.
--   La cuadrilla del servicio queda como equipo/plantilla (código, líder, placa, fila del Gantt).
-- - `fecha` es copia de la del día (índice por persona y fecha para saber quién está ocupado).
-- - `baseOrigenId` es la base de la persona al asignarla (foto).
-- - Nada se borra: una asignación se anula con motivo.
-- - Datos: cada día vigente de un servicio con cuadrilla recibe al líder y a los integrantes de
--   esa cuadrilla (como se programaba antes de REQ-059).

-- CreateTable
CREATE TABLE "asignacion_personal" (
    "id" SERIAL NOT NULL,
    "servicioDiaId" INTEGER NOT NULL,
    "personaId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "esLider" BOOLEAN NOT NULL DEFAULT false,
    "baseOrigenId" INTEGER NOT NULL,
    "creadoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,

    CONSTRAINT "asignacion_personal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "asignacion_personal_personaId_fecha_idx" ON "asignacion_personal"("personaId", "fecha");

-- CreateIndex
CREATE INDEX "asignacion_personal_servicioDiaId_idx" ON "asignacion_personal"("servicioDiaId");

-- AddForeignKey
ALTER TABLE "asignacion_personal" ADD CONSTRAINT "asignacion_personal_servicioDiaId_fkey" FOREIGN KEY ("servicioDiaId") REFERENCES "servicio_dia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignacion_personal" ADD CONSTRAINT "asignacion_personal_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignacion_personal" ADD CONSTRAINT "asignacion_personal_baseOrigenId_fkey" FOREIGN KEY ("baseOrigenId") REFERENCES "base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignacion_personal" ADD CONSTRAINT "asignacion_personal_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Datos: el personal de cada día vigente (programado, en curso o ejecutado) de un servicio con
-- cuadrilla es el de su cuadrilla: el líder (esLider) y los integrantes (sin repetir al líder).
-- Los días reprogramados y anulados quedan sin personal (son historial). Si ya había choques (una
-- persona en dos cuadrillas con servicios el mismo día y horas que se cruzan), se conservan tal
-- cual: la regla de ocupado se aplica a las asignaciones nuevas.
INSERT INTO "asignacion_personal" ("servicioDiaId", "personaId", "fecha", "esLider", "baseOrigenId")
SELECT x."diaId", x."personaId", x."fecha", x."esLider", p."baseId"
FROM (
  SELECT d."id" AS "diaId", c."liderId" AS "personaId", d."fecha", true AS "esLider"
  FROM "servicio_dia" d
  JOIN "servicio" s ON s."id" = d."servicioId"
  JOIN "cuadrilla" c ON c."id" = s."cuadrillaId"
  WHERE d."estado" IN ('PROGRAMADO', 'EN_CURSO', 'EJECUTADO') AND c."liderId" IS NOT NULL
  UNION ALL
  SELECT d."id", ci."personaId", d."fecha", false
  FROM "servicio_dia" d
  JOIN "servicio" s ON s."id" = d."servicioId"
  JOIN "cuadrilla" c ON c."id" = s."cuadrillaId"
  JOIN "cuadrilla_integrante" ci ON ci."cuadrillaId" = c."id"
  WHERE d."estado" IN ('PROGRAMADO', 'EN_CURSO', 'EJECUTADO')
    AND ci."personaId" IS DISTINCT FROM c."liderId"
) x
JOIN "persona" p ON p."id" = x."personaId"
ORDER BY x."diaId", x."esLider" DESC, x."personaId";
