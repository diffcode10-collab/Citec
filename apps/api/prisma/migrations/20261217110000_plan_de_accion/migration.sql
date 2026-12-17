-- REQ-064 (fuera del contrato): plan de acción y escalamiento de las reprogramaciones.
-- Cada motivo de reprogramación (catálogo MOTIVO_REPROGRAMACION) tiene su plan: categoría,
-- responsable de la acción, acción sugerida y plazo en días para reprogramar. Se guarda en una
-- tabla 1:1 para que el catálogo siga siendo genérico. Los motivos existentes quedan sin plan
-- hasta que se configure en Maestros → Catálogos.

-- CreateEnum
CREATE TYPE "CategoriaMotivo" AS ENUM ('CLIENTE_FINAL', 'SOLGAS', 'CITEC_INTERNO', 'SEGURIDAD', 'EXTERNO', 'OTRO');

-- CreateTable
CREATE TABLE "motivo_accion" (
    "catalogoItemId" INTEGER NOT NULL,
    "categoria" "CategoriaMotivo" NOT NULL,
    "responsable" VARCHAR(120) NOT NULL,
    "accionSugerida" VARCHAR(500) NOT NULL,
    "plazoDias" INTEGER NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "motivo_accion_pkey" PRIMARY KEY ("catalogoItemId")
);

-- AddForeignKey
ALTER TABLE "motivo_accion" ADD CONSTRAINT "motivo_accion_catalogoItemId_fkey" FOREIGN KEY ("catalogoItemId") REFERENCES "catalogo_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Parámetros del escalamiento. El seed solo corre en el primer arranque: los ambientes ya
-- desplegados los reciben aquí. Idempotente: no pisa un valor que ya exista.
INSERT INTO "parametro" ("clave", "grupo", "nombre", "descripcion", "tipo", "valor", "actualizadoEn")
VALUES
  ('ESCALAR_SUPERVISOR_DESDE', 'programacion', 'Escalar al supervisor de Solgas desde la reprogramación N.º',
   'Con esta cantidad de reprogramaciones el servicio se escala al supervisor de Solgas y se avisa a Coordinación. 0 desactiva el escalamiento',
   'NUMERO', '2', CURRENT_TIMESTAMP),
  ('ESCALAR_GERENCIA_DESDE', 'programacion', 'Escalar a Gerencia desde la reprogramación N.º',
   'Con esta cantidad de reprogramaciones el servicio se escala a Gerencia y se le avisa por correo. 0 desactiva el escalamiento',
   'NUMERO', '3', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
