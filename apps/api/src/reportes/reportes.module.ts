import { Controller, Get, Module, Query, StreamableFile } from '@nestjs/common';
import { TIPO_XLSX } from '../comun/excel.js';
import { Roles, ROLES_CON_MONTOS, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { hoyEnLima } from '../tipo-cambio/tipo-cambio.module.js';
import { ParametrosModule } from '../parametros/parametros.module.js';
import { FiltroReporte, filtroReporte, ReportesService } from './reportes.service.js';

const xlsx = (archivo: Buffer, nombre: string) =>
  new StreamableFile(archivo, {
    type: TIPO_XLSX,
    disposition: `attachment; filename="${nombre}-${hoyEnLima()}.xlsx"`,
  });

/** REQ-034: reportes en Excel. Todos filtran por `baseId`, `desde` y `hasta` y respetan la base del usuario. */
// El SOMA no ve montos (REQ-056).
@Controller('reportes')
@Roles(...ROLES_CON_MONTOS)
export class ReportesController {
  constructor(private readonly reportes: ReportesService) {}

  /** Reportes disponibles (para la UI). */
  @Get()
  listar() {
    return this.reportes.listar();
  }

  @Get('servicios.xlsx')
  async servicios(
    @Query(new ZodPipe(filtroReporte)) filtro: FiltroReporte,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return xlsx(await this.reportes.servicios(filtro, usuario), 'reporte-servicios');
  }

  @Get('servicios-pendientes.xlsx')
  async serviciosPendientes(
    @Query(new ZodPipe(filtroReporte)) filtro: FiltroReporte,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return xlsx(
      await this.reportes.serviciosPendientes(filtro, usuario),
      'reporte-servicios-pendientes',
    );
  }

  @Get('valorizaciones.xlsx')
  async valorizaciones(
    @Query(new ZodPipe(filtroReporte)) filtro: FiltroReporte,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return xlsx(await this.reportes.valorizaciones(filtro, usuario), 'reporte-valorizaciones');
  }

  @Get('diferencias.xlsx')
  async diferencias(
    @Query(new ZodPipe(filtroReporte)) filtro: FiltroReporte,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return xlsx(await this.reportes.diferencias(filtro, usuario), 'reporte-diferencias');
  }

  @Get('cumplimiento-12h.xlsx')
  async cumplimiento(
    @Query(new ZodPipe(filtroReporte)) filtro: FiltroReporte,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return xlsx(await this.reportes.cumplimiento(filtro, usuario), 'reporte-cumplimiento-12h');
  }
}

@Module({
  imports: [ParametrosModule],
  controllers: [ReportesController],
  providers: [ReportesService],
})
export class ReportesModule {}
