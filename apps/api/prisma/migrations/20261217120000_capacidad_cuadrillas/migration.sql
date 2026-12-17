-- REQ-065 (fuera del contrato): capacidad de las cuadrillas.
-- Cada cuadrilla puede tener su capacidad en servicios por día; sin valor, usa el parámetro
-- CAPACIDAD_CUADRILLA_DIA. La programación semanal compara lo programado con esa capacidad en
-- los días laborables de la semana (parámetro DIAS_LABORABLES_SEMANA).

-- AlterTable
ALTER TABLE "cuadrilla" ADD COLUMN     "capacidadDia" INTEGER;

-- Parámetros. El seed solo corre en el primer arranque: los ambientes ya desplegados los reciben
-- aquí. Idempotente: no pisa un valor que ya exista.
INSERT INTO "parametro" ("clave", "grupo", "nombre", "descripcion", "tipo", "valor", "actualizadoEn")
VALUES
  ('CAPACIDAD_CUADRILLA_DIA', 'programacion', 'Servicios por cuadrilla por día',
   'Capacidad diaria de una cuadrilla que no tiene la suya. Superarla se avisa, no se bloquea',
   'NUMERO', '2', CURRENT_TIMESTAMP),
  ('DIAS_LABORABLES_SEMANA', 'programacion', 'Días laborables por semana',
   'Días de trabajo de la semana desde el lunes (6 = lunes a sábado). Con ellos se calcula la capacidad semanal de cada cuadrilla',
   'NUMERO', '6', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
