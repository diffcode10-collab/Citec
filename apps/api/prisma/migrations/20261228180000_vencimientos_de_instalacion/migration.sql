-- REQ-121: vencimientos de preventivo, recertificación e inspección por instalación.
CREATE TABLE "vencimiento_instalacion" (
    "id" SERIAL NOT NULL,
    "instalacionId" INTEGER NOT NULL,
    "tanqueId" INTEGER,
    "tipo" VARCHAR(20) NOT NULL,
    "vence" DATE NOT NULL,
    "nota" VARCHAR(300),
    "realizadoEn" DATE,
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" VARCHAR(300),
    "registradoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vencimiento_instalacion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "vencimiento_instalacion_instalacionId_idx" ON "vencimiento_instalacion"("instalacionId");
CREATE INDEX "vencimiento_instalacion_vence_idx" ON "vencimiento_instalacion"("vence");

ALTER TABLE "vencimiento_instalacion" ADD CONSTRAINT "vencimiento_instalacion_instalacionId_fkey" FOREIGN KEY ("instalacionId") REFERENCES "instalacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vencimiento_instalacion" ADD CONSTRAINT "vencimiento_instalacion_tanqueId_fkey" FOREIGN KEY ("tanqueId") REFERENCES "tanque"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vencimiento_instalacion" ADD CONSTRAINT "vencimiento_instalacion_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Idempotente: no pisa un valor que ya exista.
INSERT INTO "parametro" ("clave", "grupo", "nombre", "descripcion", "tipo", "valor", "actualizadoEn")
VALUES
  ('DIAS_AVISO_INSTALACIONES', 'alertas', 'Aviso de vencimientos de las instalaciones (días)',
   'Días antes del preventivo, la recertificación o la inspección en que se avisa',
   'LISTA_NUMEROS', '30,7', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
