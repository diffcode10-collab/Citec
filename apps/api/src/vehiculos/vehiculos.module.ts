import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Module,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ArchivoRecibido,
  disposicionDescarga,
  MAX_BYTES_ARCHIVO,
} from '../archivos/almacenamiento.js';
import { ArchivoGrandeFilter, ArchivosModule } from '../archivos/archivos.module.js';
import { Roles, ROLES_OPERACION, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { ParametrosModule } from '../parametros/parametros.module.js';
import {
  CambioEstado,
  cambioEstado,
  CrearVehiculo,
  crearVehiculo,
  EditarVehiculo,
  editarVehiculo,
  FiltroVehiculos,
  filtroVehiculos,
  RegistrarMantenimiento,
  registrarMantenimiento,
  RegistrarOdometro,
  registrarOdometro,
} from './esquemas.js';
import { DocumentoVehiculo, DOCUMENTOS_VEHICULO, VehiculosService } from './vehiculos.service.js';

/** `soat` o `revision-tecnica`; cualquier otro valor es un 400. */
function tipoDocumento(valor: string): DocumentoVehiculo {
  if (!Object.hasOwn(DOCUMENTOS_VEHICULO, valor)) {
    throw new BadRequestException('El documento debe ser «soat» o «revision-tecnica»');
  }
  return valor as DocumentoVehiculo;
}

/** Vehículos de las cuadrillas (REQ-083, fuera del contrato). */
@Controller('vehiculos')
export class VehiculosController {
  constructor(private readonly vehiculos: VehiculosService) {}

  @Get()
  listar(
    @Query(new ZodPipe(filtroVehiculos)) filtro: FiltroVehiculos,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.vehiculos.listar(filtro, usuario);
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.vehiculos.obtener(id, usuario);
  }

  @Post()
  @Roles(...ROLES_OPERACION)
  crear(
    @Body(new ZodPipe(crearVehiculo)) datos: CrearVehiculo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.crear(datos, autor);
  }

  @Patch(':id')
  @Roles(...ROLES_OPERACION)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarVehiculo)) datos: EditarVehiculo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.editar(id, datos, autor);
  }

  @Post(':id/inactivar')
  @Roles(...ROLES_OPERACION)
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.cambiarEstado(id, false, datos.motivo, autor);
  }

  @Post(':id/activar')
  @Roles(...ROLES_OPERACION)
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.cambiarEstado(id, true, datos.motivo, autor);
  }

  @Post(':id/odometro')
  @Roles(...ROLES_OPERACION)
  odometro(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(registrarOdometro)) datos: RegistrarOdometro,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.registrarOdometro(id, datos, autor);
  }

  @Post(':id/mantenimiento')
  @Roles(...ROLES_OPERACION)
  mantenimiento(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(registrarMantenimiento)) datos: RegistrarMantenimiento,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.registrarMantenimiento(id, datos, autor);
  }

  /** REQ-092: adjunta (o reemplaza) el archivo del SOAT o de la revisión técnica. */
  @Post(':id/documentos/:tipo')
  @Roles(...ROLES_OPERACION)
  @UseFilters(ArchivoGrandeFilter)
  @UseInterceptors(
    FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_ARCHIVO, files: 1, fields: 5 } }),
  )
  subirDocumento(
    @Param('id', ParseIntPipe) id: number,
    @Param('tipo') tipo: string,
    @UploadedFile() archivo: ArchivoRecibido | undefined,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.vehiculos.subirDocumento(id, tipoDocumento(tipo), archivo, autor);
  }

  @Get(':id/documentos/:tipo')
  @Header('X-Content-Type-Options', 'nosniff')
  async descargarDocumento(
    @Param('id', ParseIntPipe) id: number,
    @Param('tipo') tipo: string,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const { flujo, nombre, mime, tamano } = await this.vehiculos.abrirDocumento(
      id,
      tipoDocumento(tipo),
      usuario,
    );
    return new StreamableFile(flujo, {
      type: mime,
      length: tamano,
      disposition: disposicionDescarga(nombre),
    });
  }
}

@Module({
  imports: [ParametrosModule, ArchivosModule],
  controllers: [VehiculosController],
  providers: [VehiculosService],
  exports: [VehiculosService],
})
export class VehiculosModule {}
