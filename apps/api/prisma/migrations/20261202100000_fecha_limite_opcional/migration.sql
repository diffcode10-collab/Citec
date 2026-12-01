-- REQ-054: la fecha límite pasa a ser opcional. Solgas asigna muchos servicios sin fecha
-- límite y el analista la completa después. Sin fecha límite no cuenta para vencidos ni alertas.

-- AlterTable
ALTER TABLE "servicio" ALTER COLUMN "fechaLimite" DROP NOT NULL;
