import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  InternalServerErrorException,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { Roles, ROLES_ADMIN, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { Prisma } from '../generated/prisma/client.js';
import { TipoParametro } from '../generated/prisma/enums.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';

// ───────────────────────────── Parámetros ─────────────────────────────

const NUMERO = /^\d{1,12}(\.\d{1,6})?$/;

/**
 * Valida el valor según el tipo del parámetro y lo devuelve en su forma canónica (texto).
 * Lanza 400 con un mensaje en español si no es válido.
 */
export function normalizarValorParametro(tipo: TipoParametro, entrada: string): string {
  const valor = entrada.trim();
  switch (tipo) {
    case 'NUMERO':
      if (!NUMERO.test(valor)) {
        throw new BadRequestException('El valor debe ser un número mayor o igual a 0');
      }
      return valor;
    case 'PORCENTAJE':
      if (!NUMERO.test(valor) || new Prisma.Decimal(valor).gt(100)) {
        throw new BadRequestException('El porcentaje debe estar entre 0 y 100');
      }
      return valor;
    case 'BOOLEANO':
      if (valor !== 'true' && valor !== 'false') {
        throw new BadRequestException('El valor debe ser true o false');
      }
      return valor;
    case 'LISTA_NUMEROS': {
      const partes = valor.split(',').map((p) => p.trim());
      if (partes.some((p) => !/^[1-9]\d{0,5}$/.test(p))) {
        throw new BadRequestException(
          'La lista debe contener números enteros positivos separados por coma',
        );
      }
      return [...new Set(partes.map(Number))].sort((a, b) => b - a).join(',');
    }
    case 'TEXTO':
      if (valor.length < 1 || valor.length > 200) {
        throw new BadRequestException('El texto debe tener entre 1 y 200 caracteres');
      }
      return valor;
  }
}

const editarParametro = z.object({
  valor: z
    .union([z.string(), z.number(), z.boolean()], 'Indica el valor')
    .transform((v) => String(v)),
  motivo: z.string().trim().max(300).nullish(),
});

@Injectable()
export class ParametrosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  /** Parámetros agrupados por `grupo`, en orden alfabético de grupo y de nombre. */
  async listar() {
    const filas = await this.prisma.parametro.findMany({
      orderBy: [{ grupo: 'asc' }, { nombre: 'asc' }],
    });
    const grupos = new Map<string, typeof filas>();
    for (const fila of filas) {
      grupos.set(fila.grupo, [...(grupos.get(fila.grupo) ?? []), fila]);
    }
    return [...grupos].map(([grupo, parametros]) => ({ grupo, parametros }));
  }

  async actualizar(clave: string, datos: z.infer<typeof editarParametro>, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.parametro.findUnique({ where: { clave } });
      if (!antes) throw new NotFoundException(`No existe el parámetro ${clave}`);
      const valor = normalizarValorParametro(antes.tipo, datos.valor);
      if (valor === antes.valor) return antes;

      const despues = await tx.parametro.update({ where: { clave }, data: { valor } });
      await this.bitacora.registrar(
        {
          entidad: 'Parametro',
          entidadId: clave,
          accion: 'EDITAR',
          antes: { valor: antes.valor },
          despues: { valor: despues.valor },
          motivo: datos.motivo || null,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  // Lectores tipados para otros módulos. Leen siempre de la base (sin caché), de modo que un
  // cambio rige de inmediato. Pasa `tx` para leer dentro de una transacción.

  /** Valor de un parámetro NUMERO o PORCENTAJE. */
  async numero(clave: string, tx?: Tx): Promise<Prisma.Decimal> {
    const valor = await this.leer(clave, ['NUMERO', 'PORCENTAJE'], tx);
    return new Prisma.Decimal(valor);
  }

  async texto(clave: string, tx?: Tx): Promise<string> {
    return this.leer(clave, ['TEXTO'], tx);
  }

  async booleano(clave: string, tx?: Tx): Promise<boolean> {
    return (await this.leer(clave, ['BOOLEANO'], tx)) === 'true';
  }

  /** Lista de enteros, de mayor a menor. */
  async listaNumeros(clave: string, tx?: Tx): Promise<number[]> {
    const valor = await this.leer(clave, ['LISTA_NUMEROS'], tx);
    return valor.split(',').map((p) => Number.parseInt(p, 10));
  }

  private async leer(clave: string, tipos: TipoParametro[], tx?: Tx): Promise<string> {
    const parametro = await (tx ?? this.prisma).parametro.findUnique({ where: { clave } });
    if (!parametro) {
      throw new InternalServerErrorException(
        `Falta el parámetro ${clave}. Cárgalo con los datos iniciales (pnpm db:seed)`,
      );
    }
    if (!tipos.includes(parametro.tipo)) {
      throw new InternalServerErrorException(
        `El parámetro ${clave} es de tipo ${parametro.tipo}, no ${tipos.join(' ni ')}`,
      );
    }
    return parametro.valor;
  }
}

@Controller('parametros')
export class ParametrosController {
  constructor(private readonly parametros: ParametrosService) {}

  @Get()
  listar() {
    return this.parametros.listar();
  }

  @Patch(':clave')
  @Roles(...ROLES_ADMIN)
  actualizar(
    @Param('clave') clave: string,
    @Body(new ZodPipe(editarParametro)) datos: z.infer<typeof editarParametro>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.parametros.actualizar(clave.toUpperCase(), datos, autor);
  }
}

// ───────────────────────────── Condiciones horarias ─────────────────────────────

/** Porcentaje de recargo: texto o número, de 0 a 500, con hasta 4 decimales. */
const recargo = z
  .union([z.string(), z.number()], 'Indica el recargo')
  .transform((v) => String(v).trim())
  .refine((v) => /^\d{1,3}(\.\d{1,4})?$/.test(v), 'El recargo debe ser un número de 0 a 500')
  .refine((v) => new Prisma.Decimal(v).lte(500), 'El recargo debe ser un número de 0 a 500')
  .transform((v) => new Prisma.Decimal(v));

const crearCondicion = z.object({
  codigo: z
    .string()
    .trim()
    .min(1, 'Indica el código')
    .max(30)
    .regex(/^[a-z0-9_-]+$/i, 'Solo letras sin tilde, números, guion y guion bajo')
    .transform((v) => v.toUpperCase()),
  nombre: z.string().trim().min(1, 'Indica el nombre').max(80),
  recargoPorcentaje: recargo,
});

const editarCondicion = crearCondicion.omit({ codigo: true }).partial();

const consultaCondiciones = z.object({
  activo: z
    .enum(['true', 'false'], 'Usa true o false')
    .transform((v) => v === 'true')
    .optional(),
});

const cambioEstado = z.object({ motivo: z.string().trim().min(3, 'Indica el motivo').max(300) });

@Injectable()
export class CondicionesHorariasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  listar(activo?: boolean) {
    return this.prisma.condicionHoraria.findMany({
      where: { activo },
      orderBy: [{ recargoPorcentaje: 'asc' }, { nombre: 'asc' }],
    });
  }

  async crear(datos: z.infer<typeof crearCondicion>, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const existe = await tx.condicionHoraria.findUnique({ where: { codigo: datos.codigo } });
      if (existe) {
        throw new ConflictException(
          `Ya existe una condición horaria con el código ${datos.codigo}`,
        );
      }
      const creada = await tx.condicionHoraria.create({ data: datos });
      await this.bitacora.registrar(
        {
          entidad: 'CondicionHoraria',
          entidadId: creada.id,
          accion: 'CREAR',
          despues: creada,
          usuarioId: autor.id,
        },
        tx,
      );
      return creada;
    });
  }

  async editar(id: number, datos: z.infer<typeof editarCondicion>, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.condicionHoraria.findUnique({ where: { id } });
      if (!antes) throw new NotFoundException('No se encontró la condición horaria');
      const despues = await tx.condicionHoraria.update({ where: { id }, data: datos });
      await this.bitacora.registrar(
        {
          entidad: 'CondicionHoraria',
          entidadId: id,
          accion: 'EDITAR',
          antes,
          despues,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }

  async cambiarEstado(id: number, activo: boolean, motivo: string, autor: UsuarioSesion) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.condicionHoraria.findUnique({ where: { id } });
      if (!antes) throw new NotFoundException('No se encontró la condición horaria');
      const despues = await tx.condicionHoraria.update({ where: { id }, data: { activo } });
      await this.bitacora.registrar(
        {
          entidad: 'CondicionHoraria',
          entidadId: id,
          accion: activo ? 'ACTIVAR' : 'INACTIVAR',
          antes: { activo: antes.activo },
          despues: { activo },
          motivo,
          usuarioId: autor.id,
        },
        tx,
      );
      return despues;
    });
  }
}

@Controller('condiciones-horarias')
export class CondicionesHorariasController {
  constructor(private readonly condiciones: CondicionesHorariasService) {}

  @Get()
  listar(@Query(new ZodPipe(consultaCondiciones)) consulta: z.infer<typeof consultaCondiciones>) {
    return this.condiciones.listar(consulta.activo);
  }

  @Post()
  @Roles(...ROLES_ADMIN)
  crear(
    @Body(new ZodPipe(crearCondicion)) datos: z.infer<typeof crearCondicion>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.condiciones.crear(datos, autor);
  }

  @Patch(':id')
  @Roles(...ROLES_ADMIN)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(editarCondicion)) datos: z.infer<typeof editarCondicion>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.condiciones.editar(id, datos, autor);
  }

  @Post(':id/inactivar')
  @Roles(...ROLES_ADMIN)
  inactivar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: z.infer<typeof cambioEstado>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.condiciones.cambiarEstado(id, false, datos.motivo, autor);
  }

  @Post(':id/activar')
  @Roles(...ROLES_ADMIN)
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(cambioEstado)) datos: z.infer<typeof cambioEstado>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.condiciones.cambiarEstado(id, true, datos.motivo, autor);
  }
}

@Module({
  controllers: [ParametrosController, CondicionesHorariasController],
  providers: [ParametrosService, CondicionesHorariasService],
  exports: [ParametrosService],
})
export class ParametrosModule {}
