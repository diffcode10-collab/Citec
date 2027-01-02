import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ActividadesModule } from './actividades/actividades.module.js';
import { AlertasModule } from './alertas/alertas.module.js';
import { ArchivosModule } from './archivos/archivos.module.js';
import { AdministrativoModule } from './administrativo/administrativo.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AvisosModule } from './avisos/avisos.module.js';
import { BitacoraModule } from './bitacora/bitacora.module.js';
import { CatalogosModule } from './catalogos/catalogos.module.js';
import { ActaLiquidacionModule } from './acta-liquidacion/acta-liquidacion.module.js';
import { ContactoClienteModule } from './contacto-cliente/contacto-cliente.module.js';
import { ControlSolgasModule } from './control-solgas/control-solgas.module.js';
import { CampoModule } from './campo/campo.module.js';
import { GastosModule } from './gastos/gastos.module.js';
import { PrismaErrorFilter } from './comun/prisma-error.filter.js';
import { HealthController } from './health/health.controller.js';
import { DocumentosModule } from './documentos/documentos.module.js';
import { EjecucionModule } from './ejecucion/ejecucion.module.js';
import { GruaModule } from './grua/grua.module.js';
import { HomologacionModule } from './homologacion/homologacion.module.js';
import { ImportacionAsignadosModule } from './importacion-asignados/importacion-asignados.module.js';
import { InstalacionesModule } from './instalaciones/instalaciones.module.js';
import { MaterialesModule } from './materiales/materiales.module.js';
import { NotificacionesModule } from './notificaciones/notificaciones.module.js';
import { OperacionesModule } from './operaciones/operaciones.module.js';
import { ParametrosModule } from './parametros/parametros.module.js';
import { PersonalModule } from './personal/personal.module.js';
import { ProgramacionModule } from './programacion/programacion.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ServiciosModule } from './servicios/servicios.module.js';
import { StockModule } from './stock/stock.module.js';
import { ReportesModule } from './reportes/reportes.module.js';
import { TableroModule } from './tablero/tablero.module.js';
import { TarifarioModule } from './tarifario/tarifario.module.js';
import { ValorizacionModule } from './valorizacion/valorizacion.module.js';
import { TipoCambioModule } from './tipo-cambio/tipo-cambio.module.js';
import { UsuariosModule } from './usuarios/usuarios.module.js';
import { VehiculosModule } from './vehiculos/vehiculos.module.js';

@Module({
  imports: [
    // El .env vive en la raíz del monorepo; en producción se usan variables del contenedor.
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['../../.env', '.env'] }),
    // Tareas programadas (reloj de 12 h, tipo de cambio del BCRP…).
    ScheduleModule.forRoot(),
    PrismaModule,
    BitacoraModule,
    AuthModule,
    UsuariosModule,
    // ── módulos de negocio ──
    CatalogosModule,
    ParametrosModule,
    PersonalModule,
    VehiculosModule,
    InstalacionesModule,
    TarifarioModule,
    ActividadesModule,
    MaterialesModule,
    StockModule,
    ServiciosModule,
    ContactoClienteModule,
    GruaModule,
    ImportacionAsignadosModule,
    ValorizacionModule,
    OperacionesModule,
    ProgramacionModule,
    AlertasModule,
    TableroModule,
    TipoCambioModule,
    NotificacionesModule,
    AvisosModule,
    ArchivosModule,
    EjecucionModule,
    DocumentosModule,
    ReportesModule,
    HomologacionModule,
    ControlSolgasModule,
    ActaLiquidacionModule,
    AdministrativoModule,
    GastosModule,
    CampoModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: PrismaErrorFilter }],
})
export class AppModule {}
