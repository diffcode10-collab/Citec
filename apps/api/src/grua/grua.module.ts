import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  Roles,
  ROLES_ADMIN,
  ROLES_CON_MONTOS,
  ROLES_OPERACION,
  UsuarioActual,
  UsuarioSesion,
} from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { Rol } from '../generated/prisma/enums.js';
import { CambioEstado, cambioEstado } from '../tarifario/utiles.js';
import { TipoCambioModule } from '../tipo-cambio/tipo-cambio.module.js';
import {
  ContratarGrua,
  contratarGrua,
  CorregirMarca,
  corregirMarca,
  GuardarRegla,
  guardarRegla,
  IndicarHoras,
  indicarHoras,
  RegistrarCotizacion,
  registrarCotizacion,
} from './esquemas.js';
import { GruaService } from './grua.service.js';

/** Cuándo se necesita grúa: la regla la edita la administración (REQ-118). */
@Controller('reglas-grua')
@Roles(...ROLES_ADMIN)
export class ReglasGruaController {
  constructor(private readonly grua: GruaService) {}

  @Get()
  @Roles(...ROLES_CON_MONTOS)
  listar() {
    return this.grua.listarReglas();
  }

  @Post()
  crear(
    @Body(new ZodPipe(guardarRegla)) datos: GuardarRegla,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.grua.crearRegla(datos, autor);
  }

  @Patch(':id')
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(guardarRegla)) datos: GuardarRegla,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.grua.editarRegla(id, datos, autor);
  }

  @Post(':id/inactivar')
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) { motivo }: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.grua.cambiarEstadoRegla(id, false, motivo, autor);
  }

  @Post(':id/activar')
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) { motivo }: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.grua.cambiarEstadoRegla(id, true, motivo, autor);
  }
}

/** Grúa de un servicio: marca, horas y cotizaciones. Lleva montos: el SOMA no entra. */
@Controller('servicios/:id/grua')
@Roles(...ROLES_OPERACION)
export class GruaServicioController {
  constructor(private readonly grua: GruaService) {}

  @Get()
  @Roles(...ROLES_CON_MONTOS)
  leer(@Param('id', ParseIntPipe) id: number, @UsuarioActual() usuario: UsuarioSesion) {
    return this.grua.delServicio(id, usuario);
  }

  @Put()
  corregir(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(corregirMarca)) datos: CorregirMarca,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.grua.corregir(id, datos, autor);
  }

  @Put('contratacion')
  @Roles(Rol.GERENCIA, Rol.COORDINACION, Rol.ANALISTA)
  contratar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(contratarGrua)) datos: ContratarGrua,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.grua.contratar(id, datos, autor);
  }

  @Put('horas')
  horas(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(indicarHoras)) datos: IndicarHoras,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.grua.indicarHoras(id, datos, autor);
  }

  @Post('cotizaciones')
  cotizar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(registrarCotizacion)) datos: RegistrarCotizacion,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.grua.registrarCotizacion(id, datos, autor);
  }

  @Post('cotizaciones/:cotizacionId/elegir')
  elegir(
    @Param('id', ParseIntPipe) id: number,
    @Param('cotizacionId', ParseIntPipe) cotizacionId: number,
    @Body(new ZodPipe(cambioEstado)) { motivo }: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.grua.elegir(id, cotizacionId, motivo, autor);
  }

  @Post('cotizaciones/:cotizacionId/anular')
  anular(
    @Param('id', ParseIntPipe) id: number,
    @Param('cotizacionId', ParseIntPipe) cotizacionId: number,
    @Body(new ZodPipe(cambioEstado)) { motivo }: CambioEstado,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.grua.anularCotizacion(id, cotizacionId, motivo, autor);
  }
}

@Module({
  imports: [TipoCambioModule],
  controllers: [ReglasGruaController, GruaServicioController],
  providers: [GruaService],
  exports: [GruaService],
})
export class GruaModule {}
