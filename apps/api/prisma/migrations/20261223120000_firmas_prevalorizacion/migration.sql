-- REQ-090 (fuera del contrato): las firmas del documento de prevalorización se pueden editar antes
-- del cierre. Vacías, el documento usa a quien elaboró la versión y al ingeniero del cliente.

-- AlterTable
ALTER TABLE "version_valorizacion" ADD COLUMN "firmaElaboradoNombre" VARCHAR(120),
ADD COLUMN "firmaElaboradoCargo" VARCHAR(80),
ADD COLUMN "firmaRevisadoNombre" VARCHAR(120),
ADD COLUMN "firmaRevisadoCargo" VARCHAR(80);
