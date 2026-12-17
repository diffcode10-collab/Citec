import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseIntPipe,
  Patch,
  StreamableFile,
} from '@nestjs/common';
import {
  Roles,
  ROLES_CON_MONTOS,
  ROLES_OPERACION,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { DocumentosModule } from '../documentos/documentos.module.js';
import { nombreArchivo } from '../documentos/formato.js';
import { ControlSolgasService } from './control-solgas.service.js';
import { GuardarControlSolgas, guardarControlSolgas } from './esquemas.js';

// Montos y datos de cobro: el SOMA no los ve (REQ-056).
@Controller('servicios/:servicioId')
@Roles(...ROLES_CON_MONTOS)
export class ControlSolgasController {
  constructor(private readonly control: ControlSolgasService) {}

  /** REQ-068: datos de Solgas, estado de liquidación y versión FINAL del acta. */
  @Get('control-solgas')
  obtener(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.control.obtener(servicioId, usuario);
  }

  /** REQ-068: registra o corrige los datos de Solgas (los mismos roles que la valorización). */
  @Patch('control-solgas')
  @Roles(...ROLES_OPERACION)
  guardar(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @Body(new ZodPipe(guardarControlSolgas)) datos: GuardarControlSolgas,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.control.guardar(servicioId, datos, autor);
  }

  /** REQ-068: acta de liquidación en PDF, con la última versión FINAL de la valorización. */
  @Get('acta-liquidacion/pdf')
  async actaPdf(
    @Param('servicioId', ParseIntPipe) servicioId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const { acta, archivo } = await this.control.pdfActa(servicioId, usuario);
    const nombre = nombreArchivo(`acta-liquidacion-${acta.cabecera.codigoActa}`, 'pdf');
    return new StreamableFile(archivo, {
      type: 'application/pdf',
      disposition: `attachment; filename="${nombre}"`,
    });
  }
}

/**
 * Control Solgas y acta de liquidación (REQ-068, fuera del contrato: adenda de la Fase 4).
 * El filtro por estado de liquidación vive en la bolsa (`GET /servicios?liquidacion=`) y los
 * indicadores, en el panel (`GET /tablero`).
 */
@Module({
  imports: [DocumentosModule],
  controllers: [ControlSolgasController],
  providers: [ControlSolgasService],
})
export class ControlSolgasModule {}
