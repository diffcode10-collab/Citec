import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { ROLES_OK_INFORME } from '../campo/informe.service.js';
import { INFORME_POR_RESOLVER } from '../campo/por-resolver.js';
import { filtroBase, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { Rol } from '../generated/prisma/enums.js';
import { leerGruasPedidas } from '../grua/pedidas.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DIAS_VIGENTES } from '../programacion/resumen.js';

/** Algo que espera a este usuario. Desaparece solo cuando se resuelve: no se «marca como leído». */
export interface Aviso {
  clave: string;
  tipo: 'GRUA' | 'INFORME_CAMPO';
  titulo: string;
  detalle: string;
  servicioId: number;
}

/** Lo pendiente de cada usuario, para la campana del encabezado (REQ-147, REQ-151). */
@Injectable()
export class AvisosService {
  constructor(private readonly prisma: PrismaService) {}

  async deUsuario(usuario: UsuarioSesion): Promise<Aviso[]> {
    if (usuario.rol === Rol.GERENCIA) return this.gruas();
    return ROLES_OK_INFORME.includes(usuario.rol) ? this.informes(usuario) : [];
  }

  /** Informes que esperan el OK del analista: primero los más antiguos. */
  private async informes(usuario: UsuarioSesion): Promise<Aviso[]> {
    const enviados = await this.prisma.informeCampo.findMany({
      where: { AND: [INFORME_POR_RESOLVER, { servicio: filtroBase(usuario) }] },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        servicioId: true,
        okInternoDe: true,
        dia: { select: { numero: true } },
        servicio: {
          select: {
            _count: { select: { dias: { where: { estado: { in: DIAS_VIGENTES } } } } },
            base: { select: { codigo: true } },
            instalacion: { select: { numero: true, razonSocial: true } },
          },
        },
      },
    });
    return enviados.map(({ id, servicioId, okInternoDe, dia, servicio }) => ({
      clave: `INFORME:${id}`,
      tipo: 'INFORME_CAMPO' as const,
      titulo: okInternoDe
        ? 'Informe validado sin señal: confírmalo'
        : 'Informe de campo por aprobar',
      detalle: [
        servicio._count.dias > 1 ? `Día ${dia.numero} de ${servicio._count.dias}` : null,
        servicio.instalacion.razonSocial,
        servicio.instalacion.numero,
        servicio.base.codigo,
      ]
        .filter(Boolean)
        .join(' · '),
      servicioId,
    }));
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
