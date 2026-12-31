import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { Rol } from '../generated/prisma/enums.js';
import { leerGruasPedidas } from '../grua/pedidas.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Algo que espera a este usuario. Desaparece solo cuando se resuelve: no se «marca como leído». */
export interface Aviso {
  clave: string;
  tipo: 'GRUA';
  titulo: string;
  detalle: string;
  servicioId: number;
}

/** Lo pendiente de cada usuario, para la campana del encabezado (REQ-147). */
@Injectable()
export class AvisosService {
  constructor(private readonly prisma: PrismaService) {}

  async deUsuario(usuario: UsuarioSesion): Promise<Aviso[]> {
    return usuario.rol === Rol.GERENCIA ? this.gruas() : [];
  }

  /** Gerencia negocia la grúa con el proveedor: ve las que piden las fichas y nadie contrató. */
  private async gruas(): Promise<Aviso[]> {
    const pedidas = await leerGruasPedidas(this.prisma, {});
    return pedidas
      .filter((g) => g.contratadaEn === null)
      .map((g) => ({
        clave: `GRUA:${g.servicioId}`,
        tipo: 'GRUA' as const,
        titulo: 'Grúa por contratar',
        detalle: `${g.instalacion.razonSocial} · ${g.instalacion.numero} · ${g.base.codigo}`,
        servicioId: g.servicioId,
      }));
  }
}

@Controller('avisos')
export class AvisosController {
  constructor(private readonly avisos: AvisosService) {}

  @Get()
  listar(@UsuarioActual() usuario: UsuarioSesion) {
    return this.avisos.deUsuario(usuario);
  }
}

@Module({ controllers: [AvisosController], providers: [AvisosService] })
export class AvisosModule {}
