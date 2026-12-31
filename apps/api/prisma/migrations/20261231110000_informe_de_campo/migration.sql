-- REQ-148: descripción de cada foto y trabajos agregados desde la app de campo. Solo agrega columnas.
ALTER TABLE "expediente_adjunto" ADD COLUMN "descripcion" VARCHAR(500);

ALTER TABLE "expediente_grupo_foto" ADD COLUMN "operacionCampoId" UUID;
CREATE UNIQUE INDEX "expediente_grupo_foto_operacionCampoId_key"
  ON "expediente_grupo_foto"("operacionCampoId");
