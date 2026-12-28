import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ArchivoSubido, MAX_BYTES_IMPORTACION, TIPO_XLSX } from '../comun/excel.js';
import {
  Roles,
  ROLES_ADMIN,
  ROLES_OPERACION,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { ParametrosModule } from '../parametros/parametros.module.js';
import {
  CambioEstado,
  cambioEstado,
  ConsultaImportar,
  consultaImportar,
  CrearInstalacion,
  crearInstalacion,
  CrearTanque,
  crearTanque,
  EditarInstalacion,
  editarInstalacion,
  EditarTanque,
  editarTanque,
  FiltroInstalaciones,
  filtroInstalaciones,
} from './esquemas.js';
import { DatosSolgasService } from './datos-solgas.service.js';
import {
  FichaInstalacionService,
  RealizarVencimiento,
  realizarVencimiento,
  RegistrarVencimiento,
  registrarVencimiento,
} from './ficha.service.js';
import { InstalacionesService } from './instalaciones.service.js';

@Controller('instalaciones')
export class InstalacionesController {
  constructor(
    private readonly instalaciones: InstalacionesService,
    private readonly datosSolgas: DatosSolgasService,
    private readonly ficha: FichaInstalacionService,
  ) {}

  @Get()
  listar(
    @Query(new ZodPipe(filtroInstalaciones)) filtro: FiltroInstalaciones,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.instalaciones.listar(filtro, usuario);
  }

  // Antes de `:id` para que «plantilla» no se tome como un identificador.
  @Get('plantilla')
  async plantilla() {
    const archivo = await this.instalaciones.plantilla();
    return new StreamableFile(archivo, {
      type: TIPO_XLSX,
      disposition: 'attachment; filename="plantilla-instalaciones.xlsx"',
    });
  }

  @Post('importar')
  @Roles(...ROLES_ADMIN)
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_IMPORTACION } }))
  importar(
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Query(new ZodPipe(consultaImportar)) consulta: ConsultaImportar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.instalaciones.importar(archivo, consulta.simular, autor);
  }

  // REQ-073: datos de referencia de Solgas por instalación (base B2B).
  @Get('datos-solgas/plantilla')
  @Roles(...ROLES_ADMIN)
  async plantillaDatosSolgas() {
    return new StreamableFile(await this.datosSolgas.plantilla(), {
      type: TIPO_XLSX,
      disposition: 'attachment; filename="plantilla-datos-solgas.xlsx"',
    });
  }

  @Post('datos-solgas/importar')
  @Roles(...ROLES_ADMIN)
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_IMPORTACION } }))
  importarDatosSolgas(
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Query(new ZodPipe(consultaImportar)) consulta: ConsultaImportar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.datosSolgas.importar(archivo, consulta.simular, autor);
  }

  // REQ-074: completa el tanque de los servicios abiertos que se crearon antes de cargar tanques.
  @Post('completar-tanques-servicios')
  @Roles(...ROLES_ADMIN)
  completarTanquesDeServicios(@UsuarioActual() autor: UsuarioSesion) {
    return this.instalaciones.completarTanquesDeServicios(autor);
  }

  @Get('por-numero/:numero')
  obtenerPorNumero(@Param('numero') numero: string, @UsuarioActual() usuario: UsuarioSesion) {
    return this.instalaciones.obtenerPorNumero(numero, usuario);
  }

  /** Datos, historial de servicios, documentos, vencimientos e indicadores (REQ-121). */
  @Get(':id/ficha')
  leerFicha(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.ficha.leer(id, usuario);
  }

  @Post(':id/vencimientos')
  @Roles(...ROLES_OPERACION)
  registrarVencimiento(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(registrarVencimiento)) datos: RegistrarVencimiento,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.ficha.registrar(id, datos, autor);
  }

  @Post(':id/vencimientos/:vencimientoId/realizar')
  @Roles(...ROLES_OPERACION)
  realizarVencimiento(
    @Param('id', ParseIntPipe) id: number,
    @Param('vencimientoId', ParseIntPipe) vencimientoId: number,
    @Body(new ZodPipe(realizarVencimiento)) datos: RealizarVencimiento,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.ficha.realizar(id, vencimientoId, datos, autor);
  }

  @Post(':id/vencimientos/:vencimientoId/anular')
  @Roles(...ROLES_OPERACION)
  anularVencimiento(
    @Param('id', ParseIntPipe) id: number,
    @Param('vencimientoId', ParseIntPipe) vencimientoId: number,
    @Body(new ZodPipe(cambioEstado)) { motivo }: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.ficha.anular(id, vencimientoId, motivo, autor);
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.instalaciones.obtener(id, usuario);
  }

  @Post()
  @Roles(...ROLES_OPERACION)
  crear(
    @Body(new ZodPipe(crearInstalacion)) datos: CrearInstalacion,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.instalaciones.crear(datos, autor);
  }

  @Patch(':id')
  @Roles(...ROLES_OPERACION)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarInstalacion)) datos: EditarInstalacion,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.instalaciones.editar(id, datos, autor);
  }

  @Post(':id/inactivar')
  @Roles(...ROLES_OPERACION)
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.instalaciones.cambiarEstado(id, false, datos.motivo, autor);
  }

  @Post(':id/activar')
  @Roles(...ROLES_OPERACION)
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.instalaciones.cambiarEstado(id, true, datos.motivo, autor);
  }

  // ── Tanques ──

  @Post(':id/tanques')
  @Roles(...ROLES_OPERACION)
  crearTanque(
    @Param('id', ParseIntPipe) instalacionId: number,
    @Body(new ZodPipe(crearTanque)) datos: CrearTanque,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.instalaciones.crearTanque(instalacionId, datos, autor);
  }

  @Patch('tanques/:id')
  @Roles(...ROLES_OPERACION)
  editarTanque(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarTanque)) datos: EditarTanque,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.instalaciones.editarTanque(id, datos, autor);
  }

  @Post('tanques/:id/inactivar')
  @Roles(...ROLES_OPERACION)
  inactivarTanque(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.instalaciones.cambiarEstadoTanque(id, false, datos.motivo, autor);
  }

  @Post('tanques/:id/activar')
  @Roles(...ROLES_OPERACION)
  activarTanque(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.instalaciones.cambiarEstadoTanque(id, true, datos.motivo, autor);
  }
}

@Module({
  imports: [ParametrosModule],
  controllers: [InstalacionesController],
  providers: [InstalacionesService, DatosSolgasService, FichaInstalacionService],
  exports: [InstalacionesService, DatosSolgasService],
})
export class InstalacionesModule {}
