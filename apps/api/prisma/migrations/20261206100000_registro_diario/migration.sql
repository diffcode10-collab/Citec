-- REQ-058: registro diario de ejecución que alimenta la valorización.
-- - gasto_dia: lo gastado en cada día trabajado (horas-hombre, movilización, repuestos, grúa
--   u otros), con la foto del costo. No se borra: se anula con motivo.
-- - linea_valorizacion.gastoDiaId y el origen REGISTRO_DIARIO: la línea que sale de un gasto.
-- - persona.perfilManoObraId: perfil que se propone al registrar sus horas-hombre.

-- CreateEnum
CREATE TYPE "TipoGastoDia" AS ENUM ('HORAS_HOMBRE', 'MOVILIZACION', 'REPUESTO', 'GRUA', 'OTRO');

-- AlterEnum
ALTER TYPE "OrigenLinea" ADD VALUE 'REGISTRO_DIARIO';

-- AlterTable
ALTER TABLE "linea_valorizacion" ADD COLUMN     "gastoDiaId" INTEGER;

-- AlterTable
ALTER TABLE "persona" ADD COLUMN     "perfilManoObraId" INTEGER;

-- CreateTable
CREATE TABLE "gasto_dia" (
    "id" SERIAL NOT NULL,
    "servicioDiaId" INTEGER NOT NULL,
    "tipo" "TipoGastoDia" NOT NULL,
    "seccion" "SeccionLinea" NOT NULL,
    "personaId" INTEGER,
    "perfilId" INTEGER,
    "materialId" INTEGER,
    "tipoOtroId" INTEGER,
    "descripcion" VARCHAR(300) NOT NULL,
    "unidad" VARCHAR(20),
    "cantidad" DECIMAL(12,4) NOT NULL,
    "moneda" "Moneda" NOT NULL DEFAULT 'PEN',
    "costoUnitario" DECIMAL(14,4) NOT NULL,
    "cobrable" BOOLEAN NOT NULL DEFAULT true,
    "archivoId" INTEGER,
    "creadoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,

    CONSTRAINT "gasto_dia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "gasto_dia_servicioDiaId_idx" ON "gasto_dia"("servicioDiaId");

-- CreateIndex
CREATE INDEX "linea_valorizacion_gastoDiaId_idx" ON "linea_valorizacion"("gastoDiaId");

-- AddForeignKey
ALTER TABLE "persona" ADD CONSTRAINT "persona_perfilManoObraId_fkey" FOREIGN KEY ("perfilManoObraId") REFERENCES "perfil_mano_obra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_dia" ADD CONSTRAINT "gasto_dia_servicioDiaId_fkey" FOREIGN KEY ("servicioDiaId") REFERENCES "servicio_dia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_dia" ADD CONSTRAINT "gasto_dia_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "persona"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_dia" ADD CONSTRAINT "gasto_dia_perfilId_fkey" FOREIGN KEY ("perfilId") REFERENCES "perfil_mano_obra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_dia" ADD CONSTRAINT "gasto_dia_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "material"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_dia" ADD CONSTRAINT "gasto_dia_tipoOtroId_fkey" FOREIGN KEY ("tipoOtroId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_dia" ADD CONSTRAINT "gasto_dia_archivoId_fkey" FOREIGN KEY ("archivoId") REFERENCES "archivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_dia" ADD CONSTRAINT "gasto_dia_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linea_valorizacion" ADD CONSTRAINT "linea_valorizacion_gastoDiaId_fkey" FOREIGN KEY ("gastoDiaId") REFERENCES "gasto_dia"("id") ON DELETE SET NULL ON UPDATE CASCADE;

