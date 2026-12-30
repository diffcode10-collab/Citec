import {
  Controller,
  Get,
  Module,
  Param,
  ParseIntPipe,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { z } from 'zod';
import { TIPO_XLSX } from '../comun/excel.js';
import { Roles, ROLES_CON_MONTOS, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { fechaDia } from '../tarifario/utiles.js';
import { DemandaMaterialesModule } from '../ejecucion/demanda-materiales.module.js';
import { DemandaMaterialesService } from '../ejecucion/demanda-materiales.service.js';
import { DocumentosService } from './documentos.service.js';
import { nombreArchivo } from './formato.js';
import { nombreDocumento } from './prevalorizacion.js';
import { PdfService } from './pdf.service.js';

export const TIPO_PDF = 'application/pdf';

const baseId = z.coerce
  .number({ error: 'Indica la base' })
  .int('Indica la base')
  .positive('Indica la base');

const consultaSemanal = z.object({ baseId, semana: fechaDia });
const consultaDiaria = z.object({ baseId, fecha: fechaDia });

const descarga = (archivo: Buffer, tipo: string, nombre: string) =>
  new StreamableFile(archivo, { type: tipo, disposition: `attachment; filename="${nombre}"` });

@Controller()
export class DocumentosController {
  constructor(
    private readonly documentos: DocumentosService,
    private readonly demanda: DemandaMaterialesService,
  ) {}

  /** REQ-021: PDF de la prevalorización («Ficha de control operativo»). */
  @Get('valorizaciones/:versionId/pdf')
  @Roles(...ROLES_CON_MONTOS) // el SOMA no ve montos (REQ-056)
  async pdfPrevalorizacion(
    @Param('versionId', ParseIntPipe) versionId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const { ficha, archivo } = await this.documentos.pdfPrevalorizacion(versionId, usuario);
    const nombre = nombreDocumento(ficha);
    return descarga(archivo, TIPO_PDF, nombreArchivo(nombre, 'pdf'));
  }

  /** REQ-021: Excel de la prevalorización, con la misma estructura y totales que el PDF. */
  @Get('valorizaciones/:versionId/excel')
  @Roles(...ROLES_CON_MONTOS)
  async excelPrevalorizacion(
    @Param('versionId', ParseIntPipe) versionId: number,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const { ficha, archivo } = await this.documentos.excelPrevalorizacion(versionId, usuario);
    const nombre = nombreDocumento(ficha);
    return descarga(archivo, TIPO_XLSX, nombreArchivo(nombre, 'xlsx'));
  }

  /** REQ-041: FO-OP-07, programación semanal (lunes a sábado) de la base. */
  @Get('programacion/formatos/semanal.pdf')
  async semanal(
    @Query(new ZodPipe(consultaSemanal)) consulta: z.infer<typeof consultaSemanal>,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const { archivo, nombre } = await this.documentos.pdfSemanal(
      consulta.baseId,
      consulta.semana,
      usuario,
    );
    return descarga(archivo, TIPO_PDF, nombreArchivo(nombre, 'pdf'));
  }

  /** REQ-126: el mismo formato en Excel. */
  @Get('programacion/formatos/semanal.xlsx')
  async semanalExcel(
    @Query(new ZodPipe(consultaSemanal)) consulta: z.infer<typeof consultaSemanal>,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const { archivo, nombre } = await this.documentos.excelSemanal(
      consulta.baseId,
      consulta.semana,
      usuario,
    );
    return descarga(archivo, TIPO_XLSX, nombreArchivo(nombre, 'xlsx'));
  }

  /** REQ-113: a qué servicios del día les alcanza el material de la base. Sin montos. */
  @Get('programacion/material-del-dia')
  materialDelDia(
    @Query(new ZodPipe(consultaDiaria)) consulta: z.infer<typeof consultaDiaria>,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    return this.demanda.delDia(consulta.baseId, consulta.fecha, usuario);
  }

  /** REQ-041: FO-OP-08, programación diaria por cuadrilla de la base. */
  @Get('programacion/formatos/diaria.pdf')
  async diaria(
    @Query(new ZodPipe(consultaDiaria)) consulta: z.infer<typeof consultaDiaria>,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const { archivo, nombre } = await this.documentos.pdfDiaria(
      consulta.baseId,
      consulta.fecha,
      usuario,
    );
    return descarga(archivo, TIPO_PDF, nombreArchivo(nombre, 'pdf'));
  }

  /** REQ-126: el mismo formato en Excel. */
  @Get('programacion/formatos/diaria.xlsx')
  async diariaExcel(
    @Query(new ZodPipe(consultaDiaria)) consulta: z.infer<typeof consultaDiaria>,
    @UsuarioActual() usuario: UsuarioSesion,
  ) {
    const { archivo, nombre } = await this.documentos.excelDiaria(
      consulta.baseId,
      consulta.fecha,
      usuario,
    );
    return descarga(archivo, TIPO_XLSX, nombreArchivo(nombre, 'xlsx'));
  }
}

/**
 * Documentos imprimibles: PDF y Excel de la prevalorización (REQ-021) y formatos de
 * programación FO-OP-07/08 en PDF y Excel (REQ-041, REQ-126). Exporta `PdfService` para otros documentos.
 */
@Module({
  imports: [DemandaMaterialesModule],
  controllers: [DocumentosController],
  providers: [PdfService, DocumentosService],
  exports: [PdfService],
})
export class DocumentosModule {}
