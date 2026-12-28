import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AVISOS_CORREO, separarCorreos } from '@citec/shared';
import { z } from 'zod';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import type { UsuarioSesion } from '../comun/sesion.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { cifrar, descifrar } from './cifrado.js';
import { ConfiguracionServidorCorreo } from './transporte-correo.js';

/** Puertos de envío de correo: no se admite otro para que la pantalla no sirva para sondear la red. */
export const PUERTOS_CORREO = [25, 465, 587, 2525] as const;

const sinSaltos = (texto: string) => !/[\r\n]/.test(texto);

export const guardarServidor = z
  .object({
    activo: z.boolean(),
    host: z
      .string()
      .trim()
      .min(1, 'Indica el servidor')
      .max(200)
      .regex(
        /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i,
        'Escribe solo el nombre, por ejemplo smtp.ejemplo.pe',
      )
      .transform((v) => v.toLowerCase()),
    puerto: z
      .number()
      .refine(
        (p) => (PUERTOS_CORREO as readonly number[]).includes(p),
        `Usa uno de estos puertos: ${PUERTOS_CORREO.join(', ')}`,
      ),
    usuario: z
      .string()
      .trim()
      .max(160)
      .nullish()
      .transform((v) => v || null),
    /** Sin valor: se conserva la guardada. */
    clave: z.string().max(300).optional(),
    remitenteNombre: z
      .string()
      .trim()
      .min(1, 'Indica el nombre del remitente')
      .max(120)
      .refine(sinSaltos, 'El nombre va en una sola línea'),
    remitenteCorreo: z.email('Indica un correo válido').max(160),
  })
  .refine((d) => d.usuario !== null || !d.clave, {
    path: ['usuario'],
    message: 'Indica el usuario de esa contraseña',
  });
export type GuardarServidor = z.infer<typeof guardarServidor>;

export const editarAviso = z.object({
  activo: z.boolean().optional(),
  correosAdicionales: z.string().max(2000, 'Son demasiados correos').optional(),
});
export type EditarAviso = z.infer<typeof editarAviso>;

export const editarSupervisor = z.object({
  correo: z
    .union([z.literal(''), z.email('Indica un correo válido').max(160)])
    .nullable()
    .transform((v) => v || null),
});
export type EditarSupervisor = z.infer<typeof editarSupervisor>;

/** Configuración del correo y de cada aviso (REQ-110). */
@Injectable()
export class ConfiguracionCorreoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly servidor: ConfiguracionServidorCorreo,
  ) {}

  /** Servidor guardado y el que rige hoy. Nunca incluye la contraseña. */
  async leer() {
    const guardada = await this.prisma.configuracionCorreo.findUnique({
      where: { id: 1 },
      include: { actualizadoPor: { select: { nombre: true } } },
    });
    const vigente = await this.servidor.vigente();
    return {
      origen: vigente?.origen ?? 'NINGUNO',
      puertos: PUERTOS_CORREO,
      servidor: guardada && {
        activo: guardada.activo,
        host: guardada.host,
        puerto: guardada.puerto,
        usuario: guardada.usuario,
        remitenteNombre: guardada.remitenteNombre,
        remitenteCorreo: guardada.remitenteCorreo,
        tieneClave: guardada.claveCifrada !== null,
        /** `false` si el secreto del servidor cambió: hay que volver a escribirla. */
        claveLegible:
          guardada.claveCifrada === null ||
          descifrar(guardada.claveCifrada, this.servidor.secreto) !== null,
        actualizadoEn: guardada.actualizadoEn,
        actualizadoPor: guardada.actualizadoPor?.nombre ?? null,
      },
    };
  }

  async guardar(datos: GuardarServidor, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      const antes = await tx.configuracionCorreo.findUnique({ where: { id: 1 } });
      const { clave, ...resto } = datos;
      const mismaCuenta =
        antes !== null && antes.host === datos.host && antes.usuario === datos.usuario;
      let claveCifrada: string | null = null;
      if (datos.usuario) {
        if (clave) claveCifrada = cifrar(clave, this.servidor.secreto);
        else if (mismaCuenta) claveCifrada = antes.claveCifrada;
        // La contraseña guardada no se manda a otro servidor ni se usa con otra cuenta.
        if (!claveCifrada) {
          throw new BadRequestException(
            antes?.claveCifrada
              ? 'Cambiaste el servidor o el usuario: vuelve a escribir la contraseña'
              : 'Indica la contraseña del correo',
          );
        }
      }
      const data = { ...resto, claveCifrada, actualizadoPorId: autor.id };
      await tx.configuracionCorreo.upsert({
        where: { id: 1 },
        create: { id: 1, ...data },
        update: data,
      });
      const visible = (c: typeof resto) => ({
        activo: c.activo,
        host: c.host,
        puerto: c.puerto,
        usuario: c.usuario,
        remitenteNombre: c.remitenteNombre,
        remitenteCorreo: c.remitenteCorreo,
      });
      await this.bitacora.registrar(
        {
          entidad: 'ConfiguracionCorreo',
          entidadId: 1,
          accion: antes ? 'EDITAR' : 'CREAR',
          antes: antes ? visible(antes) : undefined,
          despues: { ...visible(resto), cambioDeClave: Boolean(clave) },
          usuarioId: autor.id,
        },
        tx,
      );
    });
    return this.leer();
  }

  /** Avisos del catálogo con sus ajustes, y el supervisor de Solgas de cada base. */
  async avisos() {
    const [ajustes, bases] = await Promise.all([
      this.prisma.avisoCorreo.findMany(),
      this.prisma.base.findMany({
        where: { activo: true },
        orderBy: { id: 'asc' },
        select: { id: true, codigo: true, nombre: true, correoSupervisorSolgas: true },
      }),
    ]);
    const porTipo = new Map(ajustes.map((a) => [a.tipo, a]));
    return {
      avisos: AVISOS_CORREO.map((aviso) => {
        const ajuste = porTipo.get(aviso.tipo);
        return {
          tipo: aviso.tipo,
          nombre: aviso.nombre,
          descripcion: aviso.descripcion,
          activo: ajuste?.activo ?? aviso.activoPorDefecto,
          correosAdicionales: ajuste?.correosAdicionales ?? '',
        };
      }),
      bases,
    };
  }

  /** Ajustes que rigen para un tipo de aviso. Un tipo fuera del catálogo (la prueba) siempre sale. */
  async deAviso(tipo: string): Promise<{ activo: boolean; adicionales: string[] }> {
    const definicion = AVISOS_CORREO.find((a) => a.tipo === tipo);
    if (!definicion) return { activo: true, adicionales: [] };
    const ajuste = await this.prisma.avisoCorreo.findUnique({ where: { tipo } });
    return {
      activo: ajuste?.activo ?? definicion.activoPorDefecto,
      adicionales: separarCorreos(ajuste?.correosAdicionales ?? '').correos,
    };
  }

  async editarAviso(tipo: string, datos: EditarAviso, autor: UsuarioSesion) {
    const definicion = AVISOS_CORREO.find((a) => a.tipo === tipo);
    if (!definicion) throw new NotFoundException('No existe ese aviso');
    let correosAdicionales: string | undefined;
    if (datos.correosAdicionales !== undefined) {
      const { correos, noValidos } = separarCorreos(datos.correosAdicionales);
      if (noValidos.length > 0) {
        throw new BadRequestException(
          `Revisa estos correos: ${noValidos.join(', ').slice(0, 200)}`,
        );
      }
      correosAdicionales = correos.join(', ');
    }
    await this.prisma.$transaction(async (tx) => {
      const previo = await tx.avisoCorreo.findUnique({ where: { tipo } });
      const antes = {
        activo: previo?.activo ?? definicion.activoPorDefecto,
        correosAdicionales: previo?.correosAdicionales ?? '',
      };
      const despues = {
        activo: datos.activo ?? antes.activo,
        correosAdicionales: correosAdicionales ?? antes.correosAdicionales,
      };
      if (
        antes.activo === despues.activo &&
        antes.correosAdicionales === despues.correosAdicionales
      ) {
        return;
      }
      await tx.avisoCorreo.upsert({
        where: { tipo },
        create: { tipo, ...despues },
        update: despues,
      });
      await this.bitacora.registrar(
        {
          entidad: 'AvisoCorreo',
          entidadId: tipo,
          accion: 'EDITAR',
          antes,
          despues,
          usuarioId: autor.id,
        },
        tx,
      );
    });
    return this.avisos();
  }

  async editarSupervisor(baseId: number, datos: EditarSupervisor, autor: UsuarioSesion) {
    await this.prisma.$transaction(async (tx) => {
      const base = await tx.base.findUnique({ where: { id: baseId } });
      if (!base) throw new NotFoundException('No existe la base');
      if (base.correoSupervisorSolgas === datos.correo) return;
      await tx.base.update({
        where: { id: baseId },
        data: { correoSupervisorSolgas: datos.correo },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Base',
          entidadId: baseId,
          accion: 'EDITAR',
          antes: { correoSupervisorSolgas: base.correoSupervisorSolgas },
          despues: { correoSupervisorSolgas: datos.correo },
          usuarioId: autor.id,
        },
        tx,
      );
    });
    return this.avisos();
  }
}
