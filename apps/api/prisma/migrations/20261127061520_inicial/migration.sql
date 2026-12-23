-- CreateEnum
CREATE TYPE "Rol" AS ENUM ('GERENCIA', 'COORDINACION', 'SUPERVISOR', 'ANALISTA', 'PRACTICANTE', 'ALMACEN', 'ADMINISTRACION');

-- CreateEnum
CREATE TYPE "Moneda" AS ENUM ('USD', 'PEN');

-- CreateEnum
CREATE TYPE "TipoCatalogo" AS ENUM ('CODIGO_SERVICIO', 'ACTIVO_ACTA', 'TIPO_INSTALACION', 'TIPO_TANQUE', 'CARGO_PERSONAL', 'FAMILIA_MATERIAL', 'TIPO_OTRO', 'TIPO_DOCUMENTO', 'MOTIVO_REPROGRAMACION', 'MOTIVO_CANCELACION', 'MOTIVO_REASIGNACION', 'MOTIVO_ANULACION', 'MOTIVO_ADICIONAL', 'MOTIVO_DIFERENCIA', 'MOTIVO_OBSERVACION');

-- CreateEnum
CREATE TYPE "EstadoServicio" AS ENUM ('PENDIENTE', 'PROGRAMADO', 'REPROGRAMADO', 'EJECUTADO', 'OBSERVADO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "EstadoHomologacion" AS ENUM ('PENDIENTE', 'EN_TRAMITE', 'APROBADA');

-- CreateEnum
CREATE TYPE "TipoHistorial" AS ENUM ('CREACION', 'CAMBIO_ESTADO', 'PROGRAMACION', 'REPROGRAMACION', 'CANCELACION', 'REASIGNACION', 'CULMINACION', 'ANULACION');

-- CreateEnum
CREATE TYPE "EstadoValorizacion" AS ENUM ('BORRADOR', 'PRELIMINAR', 'EN_ACTUALIZACION', 'POR_VALIDAR', 'OBSERVADA', 'FINAL');

-- CreateEnum
CREATE TYPE "SeccionLinea" AS ENUM ('SUMINISTRO', 'MANO_OBRA', 'FACILIDAD', 'ACTIVIDAD_SECUNDARIA', 'GRUA', 'OTRO');

-- CreateEnum
CREATE TYPE "OrigenLinea" AS ENUM ('PREVALORIZADA', 'SUGERIDA', 'ADICIONAL', 'AJUSTE');

-- CreateEnum
CREATE TYPE "TipoManoObra" AS ENUM ('DIRECTA', 'INDIRECTA');

-- CreateEnum
CREATE TYPE "EstadoAdicional" AS ENUM ('PENDIENTE', 'AUTORIZADO', 'RECHAZADO');

-- CreateEnum
CREATE TYPE "TipoDiferencia" AS ENUM ('D1', 'D2', 'D3');

-- CreateEnum
CREATE TYPE "FuenteTipoCambio" AS ENUM ('BCRP', 'SUNAT', 'MANUAL');

-- CreateEnum
CREATE TYPE "TipoParametro" AS ENUM ('NUMERO', 'PORCENTAJE', 'TEXTO', 'BOOLEANO', 'LISTA_NUMEROS');

-- CreateTable
CREATE TABLE "base" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(10) NOT NULL,
    "nombre" VARCHAR(60) NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "base_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuario" (
    "id" SERIAL NOT NULL,
    "usuario" VARCHAR(60) NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "correo" VARCHAR(160),
    "claveHash" TEXT NOT NULL,
    "rol" "Rol" NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "debeCambiarClave" BOOLEAN NOT NULL DEFAULT false,
    "intentosFallidos" INTEGER NOT NULL DEFAULT 0,
    "bloqueadoHasta" TIMESTAMP(3),
    "ultimoAcceso" TIMESTAMP(3),
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuario_base" (
    "usuarioId" INTEGER NOT NULL,
    "baseId" INTEGER NOT NULL,

    CONSTRAINT "usuario_base_pkey" PRIMARY KEY ("usuarioId","baseId")
);

-- CreateTable
CREATE TABLE "sesion" (
    "id" UUID NOT NULL,
    "usuarioId" INTEGER NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiraEn" TIMESTAMP(3) NOT NULL,
    "revocadaEn" TIMESTAMP(3),
    "creadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "agente" VARCHAR(300),

    CONSTRAINT "sesion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bitacora" (
    "id" BIGSERIAL NOT NULL,
    "entidad" VARCHAR(60) NOT NULL,
    "entidadId" VARCHAR(60) NOT NULL,
    "accion" VARCHAR(40) NOT NULL,
    "antes" JSONB,
    "despues" JSONB,
    "motivo" TEXT,
    "usuarioId" INTEGER,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bitacora_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalogo_item" (
    "id" SERIAL NOT NULL,
    "tipo" "TipoCatalogo" NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "nombre" VARCHAR(160) NOT NULL,
    "descripcion" TEXT,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "catalogo_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parametro" (
    "clave" VARCHAR(60) NOT NULL,
    "grupo" VARCHAR(40) NOT NULL,
    "nombre" VARCHAR(160) NOT NULL,
    "descripcion" TEXT,
    "tipo" "TipoParametro" NOT NULL,
    "valor" TEXT NOT NULL,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "parametro_pkey" PRIMARY KEY ("clave")
);

-- CreateTable
CREATE TABLE "condicion_horaria" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "nombre" VARCHAR(80) NOT NULL,
    "recargoPorcentaje" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "condicion_horaria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tipo_cambio" (
    "fecha" DATE NOT NULL,
    "compra" DECIMAL(10,4) NOT NULL,
    "venta" DECIMAL(10,4) NOT NULL,
    "fuente" "FuenteTipoCambio" NOT NULL,
    "usuarioId" INTEGER,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tipo_cambio_pkey" PRIMARY KEY ("fecha")
);

-- CreateTable
CREATE TABLE "correlativo" (
    "clave" VARCHAR(60) NOT NULL,
    "ultimo" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "correlativo_pkey" PRIMARY KEY ("clave")
);

-- CreateTable
CREATE TABLE "persona" (
    "id" SERIAL NOT NULL,
    "nombres" VARCHAR(120) NOT NULL,
    "apellidos" VARCHAR(120) NOT NULL,
    "documento" VARCHAR(20),
    "telefono" VARCHAR(30),
    "cargoId" INTEGER,
    "baseId" INTEGER NOT NULL,
    "sctrVence" DATE,
    "examenMedicoVence" DATE,
    "induccionVence" DATE,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "persona_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cuadrilla" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "nombre" VARCHAR(80),
    "baseId" INTEGER NOT NULL,
    "liderId" INTEGER,
    "placaUnidad" VARCHAR(15),
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cuadrilla_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cuadrilla_integrante" (
    "cuadrillaId" INTEGER NOT NULL,
    "personaId" INTEGER NOT NULL,

    CONSTRAINT "cuadrilla_integrante_pkey" PRIMARY KEY ("cuadrillaId","personaId")
);

-- CreateTable
CREATE TABLE "instalacion" (
    "id" SERIAL NOT NULL,
    "numero" VARCHAR(20) NOT NULL,
    "razonSocial" VARCHAR(200) NOT NULL,
    "tipoId" INTEGER,
    "baseId" INTEGER NOT NULL,
    "direccion" VARCHAR(300),
    "distrito" VARCHAR(80),
    "provincia" VARCHAR(80),
    "departamento" VARCHAR(80),
    "ubigeo" VARCHAR(6),
    "latitud" DECIMAL(10,7),
    "longitud" DECIMAL(10,7),
    "enlaceMapa" VARCHAR(500),
    "zonaMovilizacion" VARCHAR(60),
    "contactoNombre" VARCHAR(120),
    "contactoTelefono" VARCHAR(60),
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "instalacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tanque" (
    "id" SERIAL NOT NULL,
    "instalacionId" INTEGER NOT NULL,
    "serie" VARCHAR(40) NOT NULL,
    "capacidadGal" DECIMAL(10,2) NOT NULL,
    "tipoId" INTEGER,
    "anioFabricacion" INTEGER,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tanque_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "actividad_principal" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "codigoServicioId" INTEGER,
    "activoActaId" INTEGER,
    "usaSerieTanque" BOOLEAN NOT NULL DEFAULT false,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "actividad_principal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partida" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "descripcion" VARCHAR(400) NOT NULL,
    "unidad" VARCHAR(20) NOT NULL,
    "capacidadMinGal" DECIMAL(10,2),
    "capacidadMaxGal" DECIMAL(10,2),
    "contractual" BOOLEAN NOT NULL DEFAULT true,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partida_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tarifa_partida" (
    "id" SERIAL NOT NULL,
    "partidaId" INTEGER NOT NULL,
    "monto" DECIMAL(14,4) NOT NULL,
    "moneda" "Moneda" NOT NULL DEFAULT 'USD',
    "vigenteDesde" DATE NOT NULL,
    "vigenteHasta" DATE,
    "referencia" VARCHAR(160),
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tarifa_partida_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "actividad_partida" (
    "id" SERIAL NOT NULL,
    "actividadId" INTEGER NOT NULL,
    "partidaId" INTEGER NOT NULL,
    "capacidadMinGal" DECIMAL(10,2),
    "capacidadMaxGal" DECIMAL(10,2),
    "cantidadSugerida" DECIMAL(12,4) NOT NULL DEFAULT 1,
    "porTanque" BOOLEAN NOT NULL DEFAULT true,
    "obligatoria" BOOLEAN NOT NULL DEFAULT false,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "actividad_partida_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(40) NOT NULL,
    "descripcion" VARCHAR(300) NOT NULL,
    "unidad" VARCHAR(20) NOT NULL,
    "familiaId" INTEGER,
    "facturable" BOOLEAN NOT NULL DEFAULT true,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "precio_material" (
    "id" SERIAL NOT NULL,
    "materialId" INTEGER NOT NULL,
    "costo" DECIMAL(14,4) NOT NULL,
    "moneda" "Moneda" NOT NULL DEFAULT 'PEN',
    "vigenteDesde" DATE NOT NULL,
    "vigenteHasta" DATE,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "precio_material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "perfil_mano_obra" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "tipo" "TipoManoObra" NOT NULL DEFAULT 'DIRECTA',
    "unidad" VARCHAR(20) NOT NULL DEFAULT 'H-H',
    "costo" DECIMAL(14,4) NOT NULL,
    "moneda" "Moneda" NOT NULL DEFAULT 'PEN',
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "perfil_mano_obra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "servicio" (
    "id" SERIAL NOT NULL,
    "ot" CHAR(8) NOT NULL,
    "instalacionId" INTEGER NOT NULL,
    "baseId" INTEGER NOT NULL,
    "actividadId" INTEGER NOT NULL,
    "tanqueId" INTEGER,
    "codigoServicioId" INTEGER,
    "activoActaId" INTEGER,
    "codigoActa" VARCHAR(80) NOT NULL,
    "estado" "EstadoServicio" NOT NULL DEFAULT 'PENDIENTE',
    "fechaAsignacion" DATE NOT NULL,
    "fechaLimite" DATE NOT NULL,
    "condicionHorariaId" INTEGER,
    "ingenieroSolgas" VARCHAR(120),
    "requiereHomologacion" BOOLEAN NOT NULL DEFAULT false,
    "estadoHomologacion" "EstadoHomologacion",
    "indicaciones" TEXT,
    "observaciones" TEXT,
    "cuadrillaId" INTEGER,
    "fechaProgramada" DATE,
    "horaProgramada" VARCHAR(5),
    "duracionHoras" DECIMAL(5,2),
    "prioridad" INTEGER,
    "coordinadoConCliente" BOOLEAN NOT NULL DEFAULT false,
    "reprogramaciones" INTEGER NOT NULL DEFAULT 0,
    "inicioReal" TIMESTAMP(3),
    "culminadoEn" TIMESTAMP(3),
    "valorizadoEn" TIMESTAMP(3),
    "fueraDePlazo" BOOLEAN NOT NULL DEFAULT false,
    "montoPreliminar" DECIMAL(14,4),
    "montoFinal" DECIMAL(14,4),
    "montoPresentado" DECIMAL(14,4),
    "montoAprobado" DECIMAL(14,4),
    "paraRevision" BOOLEAN NOT NULL DEFAULT false,
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "servicio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "historial_servicio" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "tipo" "TipoHistorial" NOT NULL,
    "motivoId" INTEGER,
    "comentario" TEXT,
    "antes" JSONB,
    "despues" JSONB,
    "usuarioId" INTEGER,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historial_servicio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "version_valorizacion" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "numero" INTEGER NOT NULL,
    "estado" "EstadoValorizacion" NOT NULL DEFAULT 'BORRADOR',
    "numeroCotizacion" VARCHAR(40),
    "tipoCambio" DECIMAL(10,4) NOT NULL,
    "fechaTipoCambio" DATE NOT NULL,
    "factorRentabilidad" DECIMAL(8,4) NOT NULL,
    "recargoPorcentaje" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "igvPorcentaje" DECIMAL(5,2) NOT NULL DEFAULT 18,
    "ingresoUsd" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "costoUsd" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "margenUsd" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "igvUsd" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "totalUsd" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "comentario" TEXT,
    "creadoPorId" INTEGER,
    "validadoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cerradoEn" TIMESTAMP(3),
    "validadoEn" TIMESTAMP(3),

    CONSTRAINT "version_valorizacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "linea_valorizacion" (
    "id" SERIAL NOT NULL,
    "versionId" INTEGER NOT NULL,
    "seccion" "SeccionLinea" NOT NULL,
    "origen" "OrigenLinea" NOT NULL DEFAULT 'PREVALORIZADA',
    "orden" INTEGER NOT NULL DEFAULT 0,
    "partidaId" INTEGER,
    "materialId" INTEGER,
    "perfilId" INTEGER,
    "tipoOtroId" INTEGER,
    "descripcion" VARCHAR(400) NOT NULL,
    "unidad" VARCHAR(20),
    "cantidad" DECIMAL(12,4) NOT NULL,
    "moneda" "Moneda" NOT NULL DEFAULT 'USD',
    "costoUnitario" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "precioUnitario" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "montoPropuesto" DECIMAL(14,4),
    "cobrable" BOOLEAN NOT NULL DEFAULT true,
    "aplicaRecargo" BOOLEAN NOT NULL DEFAULT false,
    "realizada" BOOLEAN,
    "costoUsd" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "ingresoUsd" DECIMAL(14,4) NOT NULL DEFAULT 0,

    CONSTRAINT "linea_valorizacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "adicional" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "partidaId" INTEGER,
    "descripcion" VARCHAR(400) NOT NULL,
    "cantidad" DECIMAL(12,4) NOT NULL,
    "montoUsd" DECIMAL(14,4) NOT NULL,
    "motivoId" INTEGER,
    "estado" "EstadoAdicional" NOT NULL DEFAULT 'PENDIENTE',
    "requiereAutorizacion" BOOLEAN NOT NULL DEFAULT true,
    "sustentoId" INTEGER,
    "autorizacionId" INTEGER,
    "comentario" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resueltoEn" TIMESTAMP(3),
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,

    CONSTRAINT "adicional_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diferencia" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER NOT NULL,
    "tipo" "TipoDiferencia" NOT NULL,
    "montoUsd" DECIMAL(14,4) NOT NULL,
    "motivoId" INTEGER,
    "comentario" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "diferencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "archivo" (
    "id" SERIAL NOT NULL,
    "servicioId" INTEGER,
    "tipoDocumentoId" INTEGER,
    "nombreOriginal" VARCHAR(260) NOT NULL,
    "ruta" VARCHAR(500) NOT NULL,
    "mime" VARCHAR(120) NOT NULL,
    "tamanoBytes" INTEGER NOT NULL,
    "subidoPorId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,

    CONSTRAINT "archivo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "base_codigo_key" ON "base"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "usuario_usuario_key" ON "usuario"("usuario");

-- CreateIndex
CREATE UNIQUE INDEX "sesion_tokenHash_key" ON "sesion"("tokenHash");

-- CreateIndex
CREATE INDEX "sesion_usuarioId_idx" ON "sesion"("usuarioId");

-- CreateIndex
CREATE INDEX "bitacora_entidad_entidadId_idx" ON "bitacora"("entidad", "entidadId");

-- CreateIndex
CREATE INDEX "bitacora_fecha_idx" ON "bitacora"("fecha");

-- CreateIndex
CREATE UNIQUE INDEX "catalogo_item_tipo_codigo_key" ON "catalogo_item"("tipo", "codigo");

-- CreateIndex
CREATE UNIQUE INDEX "condicion_horaria_codigo_key" ON "condicion_horaria"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "persona_documento_key" ON "persona"("documento");

-- CreateIndex
CREATE INDEX "persona_baseId_idx" ON "persona"("baseId");

-- CreateIndex
CREATE UNIQUE INDEX "cuadrilla_baseId_codigo_key" ON "cuadrilla"("baseId", "codigo");

-- CreateIndex
CREATE UNIQUE INDEX "instalacion_numero_key" ON "instalacion"("numero");

-- CreateIndex
CREATE INDEX "instalacion_baseId_idx" ON "instalacion"("baseId");

-- CreateIndex
CREATE UNIQUE INDEX "tanque_instalacionId_serie_key" ON "tanque"("instalacionId", "serie");

-- CreateIndex
CREATE UNIQUE INDEX "actividad_principal_codigo_key" ON "actividad_principal"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "partida_codigo_key" ON "partida"("codigo");

-- CreateIndex
CREATE INDEX "tarifa_partida_partidaId_vigenteDesde_idx" ON "tarifa_partida"("partidaId", "vigenteDesde");

-- CreateIndex
CREATE INDEX "actividad_partida_actividadId_idx" ON "actividad_partida"("actividadId");

-- CreateIndex
CREATE UNIQUE INDEX "material_codigo_key" ON "material"("codigo");

-- CreateIndex
CREATE INDEX "precio_material_materialId_vigenteDesde_idx" ON "precio_material"("materialId", "vigenteDesde");

-- CreateIndex
CREATE UNIQUE INDEX "perfil_mano_obra_codigo_key" ON "perfil_mano_obra"("codigo");

-- CreateIndex
CREATE INDEX "servicio_baseId_estado_idx" ON "servicio"("baseId", "estado");

-- CreateIndex
CREATE INDEX "servicio_fechaLimite_idx" ON "servicio"("fechaLimite");

-- CreateIndex
CREATE INDEX "servicio_fechaProgramada_cuadrillaId_idx" ON "servicio"("fechaProgramada", "cuadrillaId");

-- CreateIndex
CREATE UNIQUE INDEX "servicio_ot_instalacionId_key" ON "servicio"("ot", "instalacionId");

-- CreateIndex
CREATE INDEX "historial_servicio_servicioId_idx" ON "historial_servicio"("servicioId");

-- CreateIndex
CREATE UNIQUE INDEX "version_valorizacion_servicioId_numero_key" ON "version_valorizacion"("servicioId", "numero");

-- CreateIndex
CREATE INDEX "linea_valorizacion_versionId_idx" ON "linea_valorizacion"("versionId");

-- CreateIndex
CREATE UNIQUE INDEX "adicional_sustentoId_key" ON "adicional"("sustentoId");

-- CreateIndex
CREATE UNIQUE INDEX "adicional_autorizacionId_key" ON "adicional"("autorizacionId");

-- CreateIndex
CREATE INDEX "adicional_servicioId_idx" ON "adicional"("servicioId");

-- CreateIndex
CREATE UNIQUE INDEX "diferencia_servicioId_tipo_key" ON "diferencia"("servicioId", "tipo");

-- CreateIndex
CREATE INDEX "archivo_servicioId_idx" ON "archivo"("servicioId");

-- AddForeignKey
ALTER TABLE "usuario_base" ADD CONSTRAINT "usuario_base_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuario_base" ADD CONSTRAINT "usuario_base_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sesion" ADD CONSTRAINT "sesion_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bitacora" ADD CONSTRAINT "bitacora_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tipo_cambio" ADD CONSTRAINT "tipo_cambio_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "persona" ADD CONSTRAINT "persona_cargoId_fkey" FOREIGN KEY ("cargoId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "persona" ADD CONSTRAINT "persona_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cuadrilla" ADD CONSTRAINT "cuadrilla_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cuadrilla" ADD CONSTRAINT "cuadrilla_liderId_fkey" FOREIGN KEY ("liderId") REFERENCES "persona"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cuadrilla_integrante" ADD CONSTRAINT "cuadrilla_integrante_cuadrillaId_fkey" FOREIGN KEY ("cuadrillaId") REFERENCES "cuadrilla"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cuadrilla_integrante" ADD CONSTRAINT "cuadrilla_integrante_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instalacion" ADD CONSTRAINT "instalacion_tipoId_fkey" FOREIGN KEY ("tipoId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instalacion" ADD CONSTRAINT "instalacion_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tanque" ADD CONSTRAINT "tanque_instalacionId_fkey" FOREIGN KEY ("instalacionId") REFERENCES "instalacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tanque" ADD CONSTRAINT "tanque_tipoId_fkey" FOREIGN KEY ("tipoId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actividad_principal" ADD CONSTRAINT "actividad_principal_codigoServicioId_fkey" FOREIGN KEY ("codigoServicioId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actividad_principal" ADD CONSTRAINT "actividad_principal_activoActaId_fkey" FOREIGN KEY ("activoActaId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tarifa_partida" ADD CONSTRAINT "tarifa_partida_partidaId_fkey" FOREIGN KEY ("partidaId") REFERENCES "partida"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actividad_partida" ADD CONSTRAINT "actividad_partida_actividadId_fkey" FOREIGN KEY ("actividadId") REFERENCES "actividad_principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actividad_partida" ADD CONSTRAINT "actividad_partida_partidaId_fkey" FOREIGN KEY ("partidaId") REFERENCES "partida"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material" ADD CONSTRAINT "material_familiaId_fkey" FOREIGN KEY ("familiaId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "precio_material" ADD CONSTRAINT "precio_material_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_instalacionId_fkey" FOREIGN KEY ("instalacionId") REFERENCES "instalacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_actividadId_fkey" FOREIGN KEY ("actividadId") REFERENCES "actividad_principal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_tanqueId_fkey" FOREIGN KEY ("tanqueId") REFERENCES "tanque"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_codigoServicioId_fkey" FOREIGN KEY ("codigoServicioId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_activoActaId_fkey" FOREIGN KEY ("activoActaId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_condicionHorariaId_fkey" FOREIGN KEY ("condicionHorariaId") REFERENCES "condicion_horaria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_cuadrillaId_fkey" FOREIGN KEY ("cuadrillaId") REFERENCES "cuadrilla"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_servicio" ADD CONSTRAINT "historial_servicio_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_servicio" ADD CONSTRAINT "historial_servicio_motivoId_fkey" FOREIGN KEY ("motivoId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_servicio" ADD CONSTRAINT "historial_servicio_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "version_valorizacion" ADD CONSTRAINT "version_valorizacion_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "version_valorizacion" ADD CONSTRAINT "version_valorizacion_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "version_valorizacion" ADD CONSTRAINT "version_valorizacion_validadoPorId_fkey" FOREIGN KEY ("validadoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linea_valorizacion" ADD CONSTRAINT "linea_valorizacion_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "version_valorizacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linea_valorizacion" ADD CONSTRAINT "linea_valorizacion_partidaId_fkey" FOREIGN KEY ("partidaId") REFERENCES "partida"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linea_valorizacion" ADD CONSTRAINT "linea_valorizacion_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "material"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linea_valorizacion" ADD CONSTRAINT "linea_valorizacion_perfilId_fkey" FOREIGN KEY ("perfilId") REFERENCES "perfil_mano_obra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linea_valorizacion" ADD CONSTRAINT "linea_valorizacion_tipoOtroId_fkey" FOREIGN KEY ("tipoOtroId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adicional" ADD CONSTRAINT "adicional_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adicional" ADD CONSTRAINT "adicional_partidaId_fkey" FOREIGN KEY ("partidaId") REFERENCES "partida"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adicional" ADD CONSTRAINT "adicional_motivoId_fkey" FOREIGN KEY ("motivoId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adicional" ADD CONSTRAINT "adicional_sustentoId_fkey" FOREIGN KEY ("sustentoId") REFERENCES "archivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adicional" ADD CONSTRAINT "adicional_autorizacionId_fkey" FOREIGN KEY ("autorizacionId") REFERENCES "archivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diferencia" ADD CONSTRAINT "diferencia_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diferencia" ADD CONSTRAINT "diferencia_motivoId_fkey" FOREIGN KEY ("motivoId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivo" ADD CONSTRAINT "archivo_servicioId_fkey" FOREIGN KEY ("servicioId") REFERENCES "servicio"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivo" ADD CONSTRAINT "archivo_tipoDocumentoId_fkey" FOREIGN KEY ("tipoDocumentoId") REFERENCES "catalogo_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivo" ADD CONSTRAINT "archivo_subidoPorId_fkey" FOREIGN KEY ("subidoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
