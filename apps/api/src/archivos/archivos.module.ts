import {
  ArgumentsHost,
  Body,
  Catch,
  Controller,
  ExceptionFilter,
  Get,
  Header,
  HttpStatus,
  Module,
  Param,
  ParseIntPipe,
  PayloadTooLargeException,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { Roles, ROLES_OPERACION, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { ArchivoRecibido, disposicionDescarga, MAX_BYTES_ARCHIVO } from './almacenamiento.js';
import { ArchivosService } from './archivos.service.js';

const subirArchivo = z.object({
  // En multipart llega como texto; vacío equivale a no indicarlo.
  tipoDocumentoId: z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    z.coerce
      .number('El tipo de documento debe ser un id numérico')
      .int('El tipo de documento debe ser un id numérico')
      .positive('El tipo de documento debe ser un id numérico')
      .optional(),
  ),
});
type SubirArchivo = z.infer<typeof subirArchivo>;

const consultaArchivos = z.object({
  incluirAnulados: z
    .enum(['true', 'false'], 'Usa true o false')
    .transform((v) => v === 'true')
    .optional(),
});
type ConsultaArchivos = z.infer<typeof consultaArchivos>;

const anularArchivo = z.object({
  motivo: z.string('Indica el motivo').trim().min(3, 'Indica el motivo').max(300),
});
type AnularArchivo = z.infer<typeof anularArchivo>;

/** Multer responde en inglés cuando el archivo supera el límite: se traduce. */
@Catch(PayloadTooLargeException)
export class ArchivoGrandeFilter implements ExceptionFilter {
  catch(_error: PayloadTooLargeException, host: ArgumentsHost) {
    host.switchToHttp().getResponse<Response>().status(HttpStatus.PAYLOAD_TOO_LARGE).json({
      statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
      message: 'El archivo supera el máximo de 20 MB',
    });
  }
}

@Controller()
export class ArchivosController {
  constructor(private readonly archivos: ArchivosService) {}

  @Post('servicios/:id/archivos')
  @Roles(...ROLES_OPERACION)
  @UseFilters(ArchivoGrandeFilter)
  @UseInterceptors(
    FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_ARCHIVO, files: 1, fields: 10 } }),
  )
  subir(
    @Param('id', ParseIntPipe) servicioId: number,
    @UploadedFile() archivo: ArchivoRecibido | undefined,
    @Body(new ZodPipe(subirArchivo)) datos: SubirArchivo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.archivos.subir(servicioId, archivo, datos.tipoDocumentoId, autor);
  }

  @Get('servicios/:id/archivos')
  listar(
    @Param('id', ParseIntPipe) servicioId: number,
    @Query(new ZodPipe(consultaArchivos)) consulta: ConsultaArchivos,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.archivos.listar(servicioId, consulta.incluirAnulados ?? false, usuario);
  }

  @Get('archivos/:id/descargar')
  @Header('X-Content-Type-Options', 'nosniff')
  async descargar(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    const { flujo, nombre, mime, tamano } = await this.archivos.abrir(id, usuario);
    return new StreamableFile(flujo, {
      type: mime,
      length: tamano,
      disposition: disposicionDescarga(nombre),
    });
  }

  @Post('archivos/:id/anular')
  @Roles(...ROLES_OPERACION)
  anular(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(anularArchivo)) datos: AnularArchivo,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.archivos.anular(id, datos.motivo, autor);
  }
}

@Module({
  controllers: [ArchivosController],
  providers: [ArchivosService],
  exports: [ArchivosService],
})
export class ArchivosModule {}
