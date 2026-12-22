-- REQ-086: correo del contacto de la instalación, para la nota diaria. CITEC lo registra a mano.

-- AlterTable
ALTER TABLE "instalacion" ADD COLUMN "contactoCorreo" VARCHAR(120);
