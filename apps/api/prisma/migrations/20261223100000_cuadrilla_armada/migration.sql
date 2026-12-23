-- REQ-087: cuadrilla armada al programar. Un día puede ir sin cuadrilla del maestro: el personal
-- elegido es la cuadrilla de ese día (`armada`). Además cada día guarda el vehículo que se eligió
-- al programar. El servicio lleva `cuadrillaArmada` para distinguir «programado con una cuadrilla
-- armada» de «por asignar» (ambos sin cuadrilla del maestro).

-- AlterTable
ALTER TABLE "servicio_dia" ADD COLUMN "armada" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "vehiculoId" INTEGER;

-- AlterTable
ALTER TABLE "servicio" ADD COLUMN "cuadrillaArmada" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "servicio_dia_vehiculoId_idx" ON "servicio_dia"("vehiculoId");

-- AddForeignKey
ALTER TABLE "servicio_dia" ADD CONSTRAINT "servicio_dia_vehiculoId_fkey" FOREIGN KEY ("vehiculoId") REFERENCES "vehiculo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
