-- REQ-096 (fuera del contrato): los módulos de acceso restringido se asignan por rol.

-- CreateTable
CREATE TABLE "permiso_modulo" (
    "rol" "Rol" NOT NULL,
    "modulo" VARCHAR(30) NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permiso_modulo_pkey" PRIMARY KEY ("rol","modulo")
);

-- Permisos iniciales: Administrativo para Gerencia, Coordinación y Administración; Gastos suma
-- al Analista.
INSERT INTO "permiso_modulo" ("rol", "modulo") VALUES
  ('GERENCIA', 'ADMINISTRATIVO'),
  ('COORDINACION', 'ADMINISTRATIVO'),
  ('ADMINISTRACION', 'ADMINISTRATIVO'),
  ('GERENCIA', 'GASTOS'),
  ('COORDINACION', 'GASTOS'),
  ('ADMINISTRACION', 'GASTOS'),
  ('ANALISTA', 'GASTOS');
