import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { fotosMinimasDelModo, type ModoItemInforme } from '@citec/shared';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { GuardarPlantilla } from './esquemas.js';

const seleccion = {
  id: true,
  nombre: true,
  titulo: true,
  formato: true,
  conclusiones: true,
  activo: true,
  actividades: { orderBy: { orden: 'asc' }, select: { id: true, nombre: true } },
  items: {
    where: { retiradoEn: null },
    orderBy: [{ orden: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      descripcion: true,
      modo: true,
      fotosMinimas: true,
      porTanque: true,
      obligatorio: true,
      seccion: true,
    },
  },
} as const satisfies Prisma.PlantillaInformeSelect;

type Registro = Prisma.PlantillaInformeGetPayload<{ select: typeof seleccion }>;
type Tx = Prisma.TransactionClient;

/**
 * Maestro de plantillas de informe técnico (REQ-100): título, checklist de fotos y conclusiones
 * por actividad. Cambiar una plantilla no toca los expedientes que ya la aplicaron.
 */
@Injectable()
export class PlantillasInformeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  async listar() {
    const [plantillas, actividades] = await Promise.all([
      this.prisma.plantillaInforme.findMany({
        orderBy: [{ activo: 'desc' }, { nombre: 'asc' }],
        select: seleccion,
      }),
      this.prisma.actividadPrincipal.findMany({
        where: { activo: true },
        orderBy: [{ orden: 'asc' }, { id: 'asc' }],
        select: { id: true, nombre: true, plantillaInformeId: true },
      }),
    ]);
    return { plantillas: plantillas.map(presentar), actividades };
  }

  async crear(datos: GuardarPlantilla, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      await this.exigirNombreLibre(tx, datos.nombre, null);
      const creada = await tx.plantillaInforme.create({
        data: {
          nombre: datos.nombre,
          titulo: datos.titulo,
          formato: datos.formato,
          conclusiones: datos.conclusiones,
          activo: datos.activo,
        },
        select: { id: true },
      });
      await this.guardarItems(tx, creada.id, datos.items);
      await this.asignar(tx, creada.id, datos.actividadIds);
      const despues = await this.leer(tx, creada.id);
      await this.bitacora.registrar(
        {
          entidad: 'PlantillaInforme',
          entidadId: creada.id,
          accion: 'CREAR',
          despues: resumen(despues),
          usuarioId: autor.id,
        },
        tx,
      );
      return presentar(despues);
    });
  }

  async editar(id: number, datos: GuardarPlantilla, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await this.leer(tx, id);
      await this.exigirNombreLibre(tx, datos.nombre, id);
      await tx.plantillaInforme.update({
        where: { id },
        data: {
          nombre: datos.nombre,
          titulo: datos.titulo,
          formato: datos.formato,
          conclusiones: datos.conclusiones,
          activo: datos.activo,
        },
      });
      await this.guardarItems(tx, id, datos.items);
      await this.asignar(tx, id, datos.actividadIds);
      const despues = await this.leer(tx, id);
      await this.bitacora.registrar(
        {
          entidad: 'PlantillaInforme',
          entidadId: id,
          accion: 'EDITAR',
          antes: resumen(antes),
          despues: resumen(despues),
          usuarioId: autor.id,
        },
        tx,
      );
      return presentar(despues);
    });
  }

  private async leer(tx: Tx, id: number): Promise<Registro> {
    const plantilla = await tx.plantillaInforme.findUnique({ where: { id }, select: seleccion });
    if (!plantilla) throw new NotFoundException('No se encontró la plantilla de informe');
    return plantilla;
  }

  private async exigirNombreLibre(tx: Tx, nombre: string, propia: number | null) {
    const otra = await tx.plantillaInforme.findFirst({
      where: { nombre: { equals: nombre, mode: 'insensitive' }, NOT: { id: propia ?? 0 } },
      select: { id: true },
    });
    if (otra) throw new ConflictException(`Ya hay una plantilla llamada «${nombre}»`);
  }

  /**
   * Deja los ítems como llegan y en ese orden: los que traen `id` se actualizan, los nuevos se
   * crean y los que ya no vienen se retiran (nada se borra: los casilleros ya creados los citan).
   */
  private async guardarItems(tx: Tx, plantillaId: number, items: GuardarPlantilla['items']) {
    const vigentes = await tx.plantillaInformeItem.findMany({
      where: { plantillaId, retiradoEn: null },
      select: { id: true },
    });
    const propios = new Set(vigentes.map((i) => i.id));
    const conservados = new Set<number>();
    for (const [posicion, item] of items.entries()) {
      const data = {
        orden: posicion + 1,
        descripcion: item.descripcion,
        modo: item.modo,
        fotosMinimas: fotosMinimasDelModo(item.modo as ModoItemInforme, item.fotosMinimas),
        porTanque: item.porTanque,
        obligatorio: item.obligatorio,
        seccion: item.seccion,
      };
      if (item.id !== undefined) {
        if (!propios.has(item.id) || conservados.has(item.id)) {
          throw new ConflictException('Un ítem no pertenece a esta plantilla; vuelve a cargarla');
        }
        conservados.add(item.id);
        await tx.plantillaInformeItem.update({ where: { id: item.id }, data });
      } else {
        await tx.plantillaInformeItem.create({ data: { plantillaId, ...data } });
      }
    }
    const retirados = [...propios].filter((id) => !conservados.has(id));
    if (retirados.length > 0) {
      await tx.plantillaInformeItem.updateMany({
        where: { id: { in: retirados } },
        data: { retiradoEn: new Date() },
      });
    }
  }

  /** Una actividad tiene una sola plantilla: asignarla aquí la quita de la que tuviera. */
  private async asignar(tx: Tx, plantillaId: number, actividadIds: number[]) {
    const existentes = await tx.actividadPrincipal.count({ where: { id: { in: actividadIds } } });
    if (existentes !== new Set(actividadIds).size) {
      throw new ConflictException(
        'Una de las actividades ya no existe; vuelve a cargar la pantalla',
      );
    }
    await tx.actividadPrincipal.updateMany({
      where: { plantillaInformeId: plantillaId, id: { notIn: actividadIds } },
      data: { plantillaInformeId: null },
    });
    await tx.actividadPrincipal.updateMany({
      where: { id: { in: actividadIds } },
      data: { plantillaInformeId: plantillaId },
    });
  }
}

function conclusionesDe(valor: Prisma.JsonValue): string[] {
  return Array.isArray(valor) ? valor.filter((v): v is string => typeof v === 'string') : [];
}

function presentar(plantilla: Registro) {
  return { ...plantilla, conclusiones: conclusionesDe(plantilla.conclusiones) };
}

function resumen(plantilla: Registro) {
  return {
    nombre: plantilla.nombre,
    titulo: plantilla.titulo,
    formato: plantilla.formato,
    activo: plantilla.activo,
    items: plantilla.items.length,
    conclusiones: conclusionesDe(plantilla.conclusiones).length,
    actividades: plantilla.actividades.map((a) => a.nombre),
  };
}
