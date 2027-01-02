import {
  Body,
  Controller,
  Get,
  Header,
  Module,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import {
  ArchivoRecibido,
  disposicionDescarga,
  MAX_BYTES_ARCHIVO,
} from '../archivos/almacenamiento.js';
import { ArchivoGrandeFilter, ArchivosModule } from '../archivos/archivos.module.js';
import { Modulo, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { DocumentosModule } from '../documentos/documentos.module.js';
import { ParametrosModule } from '../parametros/parametros.module.js';
import {
  actualizarElementos,
  ActualizarElementos,
  actualizarTanque,
  ActualizarTanque,
  consultaLista,
  ConsultaLista,
  describirFoto,
  DescribirFoto,
  grupoFoto,
  GrupoFoto,
  guardarExpediente,
  GuardarExpediente,
  guardarFirmante,
  GuardarFirmante,
  guardarPlantilla,
  GuardarPlantilla,
  ordenar,
  Ordenar,
  subirAnexo,
  subirLegajo,
} from './esquemas.js';
import { ExpedienteService } from './expediente.service.js';
import { FirmantesService } from './firmantes.service.js';
import { PlantillasInformeService } from './plantillas-informe.service.js';

const unArchivo = () =>
  FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES_ARCHIVO, files: 1, fields: 5 } });

interface Abierto {
  flujo: NodeJS.ReadableStream;
  nombre: string;
  mime: string;
  tamano: number;
}

/** Devuelve un archivo guardado. `enLinea` lo muestra en la página (miniaturas, vista previa). */
export function entregar(abierto: Abierto, enLinea = false) {
  return new StreamableFile(abierto.flujo as never, {
    type: abierto.mime,
    length: abierto.tamano,
    disposition: enLinea ? 'inline' : disposicionDescarga(abierto.nombre),
  });
}

const pdf = (archivo: Buffer, nombre: string, enLinea: boolean) =>
  new StreamableFile(archivo, {
    type: 'application/pdf',
    disposition: enLinea ? 'inline' : `attachment; filename="${nombre}"`,
  });

const consultaVistaPrevia = z.object({ legajo: z.enum(['true', 'false']).default('false') });

/**
 * Módulo «Acta de liquidación» (REQ-099): expediente que se envía a Solgas por cada servicio
 * ejecutado. Entran los roles con permiso del módulo (REQ-096).
 */
@Controller('expedientes-acta')
@Modulo('ACTA_LIQUIDACION')
export class ExpedienteController {
  constructor(private readonly expedientes: ExpedienteService) {}

  @Get()
  listar(
    @Query(new ZodPipe(consultaLista)) consulta: ConsultaLista,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.expedientes.listar(consulta, usuario);
  }

  // Las rutas fijas van antes de `:servicioId`.

  @Put('grupos/:grupoId')
  editarGrupo(
    @Param('grupoId', ParseIntPipe) grupoId: number,
    @Body(new ZodPipe(grupoFoto)) datos: GrupoFoto,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.editarGrupo(grupoId, datos, autor);
  }

  @Post('grupos/:grupoId/retirar')
  retirarGrupo(
    @Param('grupoId', ParseIntPipe) grupoId: number,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.retirarGrupo(grupoId, autor);
  }

  @Post('grupos/:grupoId/fotos')
  @UseFilters(ArchivoGrandeFilter)
  @UseInterceptors(unArchivo())
  subirFoto(
    @Param('grupoId', ParseIntPipe) grupoId: number,
    @UploadedFile() archivo: ArchivoRecibido | undefined,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.subirFoto(grupoId, archivo, autor);
  }

  @Put('adjuntos/:adjuntoId')
  describirFoto(
    @Param('adjuntoId', ParseIntPipe) adjuntoId: number,
    @Body(new ZodPipe(describirFoto)) datos: DescribirFoto,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.describirFoto(adjuntoId, datos.descripcion, autor);
  }

  @Post('adjuntos/:adjuntoId/retirar')
  retirarAdjunto(
    @Param('adjuntoId', ParseIntPipe) adjuntoId: number,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.retirarAdjunto(adjuntoId, autor);
  }

  @Get('adjuntos/:adjuntoId/archivo')
  @Header('X-Content-Type-Options', 'nosniff')
  async abrirAdjunto(
    @Param('adjuntoId', ParseIntPipe) adjuntoId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return entregar(await this.expedientes.abrirAdjunto(adjuntoId, usuario), true);
  }

  @Get('versiones/:versionId/archivo')
  @Header('X-Content-Type-Options', 'nosniff')
  async abrirVersion(
    @Param('versionId', ParseIntPipe) versionId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return entregar(await this.expedientes.abrirVersion(versionId, usuario));
  }

  /** Lleva al maestro del tanque el fabricante y los accesorios corregidos en el acta. */
  @Put('tanques/:tanqueId')
  actualizarTanque(
    @Param('tanqueId', ParseIntPipe) tanqueId: number,
    @Body(new ZodPipe(actualizarTanque)) datos: ActualizarTanque,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.actualizarTanque(tanqueId, datos, autor);
  }

  @Get(':servicioId')
  obtener(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.expedientes.obtener(servicioId, usuario);
  }

  @Put(':servicioId')
  guardar(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(guardarExpediente)) datos: GuardarExpediente,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.guardar(servicioId, datos, autor);
  }

  @Get(':servicioId/conclusiones-propuestas')
  proponer(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.expedientes.proponerConclusiones(servicioId, usuario);
  }

  @Post(':servicioId/grupos')
  crearGrupo(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(grupoFoto)) datos: GrupoFoto,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.crearGrupo(servicioId, datos, autor);
  }

  /** Crea los casilleros de foto de la plantilla de informe de la actividad (REQ-100). */
  @Post(':servicioId/aplicar-plantilla')
  aplicarPlantilla(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.aplicarPlantilla(servicioId, autor);
  }

  /** «No cuenta con dicho elemento» en todos los opcionales que siguen sin foto (REQ-153). */
  @Post(':servicioId/grupos/no-cuenta')
  marcarQueNoCuenta(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.marcarQueNoCuenta(servicioId, autor);
  }

  /** Lleva a la instalación los accesorios en redes y los equipos escritos en el acta (REQ-153). */
  @Put(':servicioId/elementos')
  actualizarElementos(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(actualizarElementos)) datos: ActualizarElementos,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.actualizarElementos(servicioId, datos, autor);
  }

  @Put(':servicioId/grupos/orden')
  ordenarGrupos(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(ordenar)) orden: Ordenar,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.ordenarGrupos(servicioId, orden, autor);
  }

  @Post(':servicioId/anexos')
  @UseFilters(ArchivoGrandeFilter)
  @UseInterceptors(unArchivo())
  subirAnexo(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(subirAnexo)) datos: z.infer<typeof subirAnexo>,
    @UploadedFile() archivo: ArchivoRecibido | undefined,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.subirAnexo(servicioId, datos.tipo, datos.titulo, archivo, autor);
  }

  @Get(':servicioId/vista-previa.pdf')
  async vistaPrevia(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Query(new ZodPipe(consultaVistaPrevia)) consulta: z.infer<typeof consultaVistaPrevia>,
    @UsuarioActual() usuario: UsuarioSesion,
    @Res({ passthrough: true }) respuesta: Response,
  ) {
    // Si la pantalla pide otra vista previa, cierra esta conexión: no se sigue imprimiendo.
    const abandono = new AbortController();
    respuesta.once('close', () => abandono.abort());
    const { archivo, nombre, paginaSustento, paginaAdjuntos } = await this.expedientes.vistaPrevia(
      servicioId,
      consulta.legajo === 'true',
      usuario,
      abandono.signal,
    );
    if (paginaSustento) respuesta.setHeader('X-Pagina-Sustento', String(paginaSustento));
    if (paginaAdjuntos) respuesta.setHeader('X-Pagina-Adjuntos', String(paginaAdjuntos));
    return pdf(archivo, nombre, true);
  }

  /** Word editable de la carátula, la cotización y el informe. */
  @Get(':servicioId/word')
  async word(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const { archivo, nombre } = await this.expedientes.word(servicioId, usuario);
    return new StreamableFile(archivo, {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      disposition: `attachment; filename="${nombre}"`,
    });
  }

  /** Genera el PDF definitivo (exige valorización FINAL) y lo guarda como versión. */
  @Post(':servicioId/generar')
  generar(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.expedientes.generar(servicioId, autor);
  }
}

/** Biblioteca de firmantes: datos, firma escaneada y legajo (REQ-099). */
@Controller('firmantes')
@Modulo('ACTA_LIQUIDACION')
export class FirmantesController {
  constructor(private readonly firmantes: FirmantesService) {}

  @Get()
  listar() {
    return this.firmantes.listar();
  }

  @Post()
  crear(
    @Body(new ZodPipe(guardarFirmante)) datos: GuardarFirmante,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.firmantes.crear(datos, autor);
  }

  @Post('documentos/:documentoId/retirar')
  retirarDocumento(
    @Param('documentoId', ParseIntPipe) documentoId: number,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.firmantes.retirarDocumento(documentoId, autor);
  }

  @Get('documentos/:documentoId/archivo')
  @Header('X-Content-Type-Options', 'nosniff')
  async abrirDocumento(@Param('documentoId', ParseIntPipe) documentoId: number) {
    return entregar(await this.firmantes.abrirDocumento(documentoId));
  }

  @Patch(':id')
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(guardarFirmante)) datos: GuardarFirmante,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.firmantes.editar(id, datos, autor);
  }

  @Post(':id/firma')
  @UseFilters(ArchivoGrandeFilter)
  @UseInterceptors(unArchivo())
  subirFirma(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() archivo: ArchivoRecibido | undefined,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.firmantes.subirFirma(id, archivo, autor);
  }

  @Get(':id/firma')
  @Header('X-Content-Type-Options', 'nosniff')
  async abrirFirma(@Param('id', ParseIntPipe) id: number) {
    return entregar(await this.firmantes.abrirFirma(id), true);
  }

  @Post(':id/documentos')
  @UseFilters(ArchivoGrandeFilter)
  @UseInterceptors(unArchivo())
  subirDocumento(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(subirLegajo)) datos: z.infer<typeof subirLegajo>,
    @UploadedFile() archivo: ArchivoRecibido | undefined,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.firmantes.subirDocumento(id, datos.titulo, datos.vence, archivo, autor);
  }
}

/** Maestro de plantillas de informe por actividad (REQ-100). */
@Controller('plantillas-informe')
@Modulo('ACTA_LIQUIDACION')
export class PlantillasInformeController {
  constructor(private readonly plantillas: PlantillasInformeService) {}

  @Get()
  listar() {
    return this.plantillas.listar();
  }

  @Post()
  crear(
    @Body(new ZodPipe(guardarPlantilla)) datos: GuardarPlantilla,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.plantillas.crear(datos, autor);
  }

  @Put(':id')
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(guardarPlantilla)) datos: GuardarPlantilla,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.plantillas.editar(id, datos, autor);
  }
}

@Module({
  imports: [DocumentosModule, ArchivosModule, ParametrosModule],
  controllers: [ExpedienteController, FirmantesController, PlantillasInformeController],
  providers: [ExpedienteService, FirmantesService, PlantillasInformeService],
  exports: [ExpedienteService],
})
export class ActaLiquidacionModule {}
