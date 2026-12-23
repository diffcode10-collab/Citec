import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { z } from 'zod';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { Roles, ROLES_ADMIN, UsuarioActual, UsuarioSesion } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { Prisma } from '../generated/prisma/client.js';
import { FuenteTipoCambio } from '../generated/prisma/enums.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import { BcrpError, BcrpService } from './bcrp.service.js';

// Las fechas del tipo de cambio son días calendario de Lima. En la API viajan como `AAAA-MM-DD`
// y en la base (columna `date`) como medianoche UTC de ese día.

const DIA_MS = 86_400_000;

/** `AAAA-MM-DD` → Date a medianoche UTC. */
export const aFecha = (texto: string) => new Date(`${texto}T00:00:00.000Z`);
/** Date (medianoche UTC) → `AAAA-MM-DD`. */
export const aTexto = (fecha: Date) => fecha.toISOString().slice(0, 10);
/** Día de hoy en Lima, como `AAAA-MM-DD`. */
export const hoyEnLima = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
const sumarDias = (texto: string, dias: number) =>
  aTexto(new Date(aFecha(texto).getTime() + dias * DIA_MS));

const fecha = z
  .string('Indica la fecha')
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato AAAA-MM-DD')
  .refine((v) => {
    const d = aFecha(v);
    return !Number.isNaN(d.getTime()) && aTexto(d) === v;
  }, 'La fecha no existe');

/** Monto del tipo de cambio: texto o número, mayor que 0, con hasta 4 decimales. */
const monto = (campo: string) =>
  z
    .union([z.string(), z.number()], `Indica el tipo de cambio de ${campo}`)
    .transform((v) => String(v).trim())
    .refine(
      (v) => /^\d{1,6}(\.\d{1,4})?$/.test(v),
      `El tipo de cambio de ${campo} debe ser un número con hasta 4 decimales`,
    )
    .transform((v) => new Prisma.Decimal(v))
    .refine((v) => v.gt(0), `El tipo de cambio de ${campo} debe ser mayor que 0`);

const registrarManual = z
  .object({ compra: monto('compra'), venta: monto('venta') })
  .refine((v) => v.venta.gte(v.compra), {
    path: ['venta'],
    message: 'La venta no puede ser menor que la compra',
  });

const consultaLista = z.object({ desde: fecha.optional(), hasta: fecha.optional() });
const consultaVigente = z.object({ fecha: fecha.optional() });
const rangoSincronizacion = z.object({ desde: fecha.optional(), hasta: fecha.optional() });

const seleccion = {
  fecha: true,
  compra: true,
  venta: true,
  fuente: true,
  actualizadoEn: true,
  usuario: { select: { id: true, nombre: true } },
} as const;

/** Tipo de cambio que rige para una fecha (el de ese día o el más reciente anterior). */
export interface TipoCambioVigente {
  /** Fecha consultada (`AAAA-MM-DD`). */
  fecha: string;
  /** Fecha del registro que se usó. */
  fechaUsada: string;
  /** `true` si existe registro para la fecha consultada. */
  exacto: boolean;
  compra: Prisma.Decimal;
  venta: Prisma.Decimal;
  fuente: FuenteTipoCambio;
}

export interface ResultadoSincronizacion {
  desde: string;
  hasta: string;
  /** Días creados o actualizados con el dato del BCRP. */
  guardados: number;
  /** Días con registro manual, que no se tocan. */
  omitidosManuales: number;
  /** Días que ya tenían el mismo valor. */
  sinCambios: number;
}

@Injectable()
export class TipoCambioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
    private readonly bcrp: BcrpService,
  ) {}

  /** Registros entre dos fechas, del más reciente al más antiguo. Por defecto, los últimos 30 días. */
  async listar(consulta: { desde?: string; hasta?: string }) {
    const hasta = consulta.hasta ?? hoyEnLima();
    const desde = consulta.desde ?? sumarDias(hasta, -30);
    if (desde > hasta) throw new BadRequestException('«desde» no puede ser posterior a «hasta»');
    const filas = await this.prisma.tipoCambio.findMany({
      where: { fecha: { gte: aFecha(desde), lte: aFecha(hasta) } },
      select: seleccion,
      orderBy: { fecha: 'desc' },
    });
    return filas.map((fila) => ({ ...fila, fecha: aTexto(fila.fecha) }));
  }

  /**
   * Tipo de cambio para una fecha: el de ese día o, si no hay, el más reciente anterior.
   * Lanza 404 si no existe ninguno. La valorización lo llama con su `tx` para congelarlo.
   * @param fecha `AAAA-MM-DD` o un Date a medianoche UTC del día (como las columnas `date`).
   */
  async vigente(fecha: string | Date, tx?: Tx): Promise<TipoCambioVigente> {
    const dia = typeof fecha === 'string' ? fecha : aTexto(fecha);
    const registro = await (tx ?? this.prisma).tipoCambio.findFirst({
      where: { fecha: { lte: aFecha(dia) } },
      orderBy: { fecha: 'desc' },
    });
    if (!registro) {
      throw new NotFoundException(
        `No hay tipo de cambio registrado para el ${dia} ni para fechas anteriores. Regístralo a mano o sincroniza con el BCRP`,
      );
    }
    const fechaUsada = aTexto(registro.fecha);
    return {
      fecha: dia,
      fechaUsada,
      exacto: fechaUsada === dia,
      compra: registro.compra,
      venta: registro.venta,
      fuente: registro.fuente,
    };
  }

  /** Registra o corrige a mano el tipo de cambio de un día. Queda con fuente MANUAL. */
  async registrarManual(dia: string, datos: z.infer<typeof registrarManual>, autor: UsuarioSesion) {
    if (dia > hoyEnLima()) {
      throw new BadRequestException('No se puede registrar el tipo de cambio de una fecha futura');
    }
    const fecha = aFecha(dia);
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.tipoCambio.findUnique({ where: { fecha }, select: seleccion });
      const valores = {
        compra: datos.compra,
        venta: datos.venta,
        fuente: FuenteTipoCambio.MANUAL,
        usuarioId: autor.id,
      };
      const despues = await tx.tipoCambio.upsert({
        where: { fecha },
        create: { fecha, ...valores },
        update: valores,
        select: seleccion,
      });
      await this.bitacora.registrar(
        {
          entidad: 'TipoCambio',
          entidadId: dia,
          accion: antes ? 'EDITAR' : 'CREAR',
          antes: antes && { compra: antes.compra, venta: antes.venta, fuente: antes.fuente },
          despues: { compra: despues.compra, venta: despues.venta, fuente: despues.fuente },
          usuarioId: autor.id,
        },
        tx,
      );
      return { ...despues, fecha: dia };
    });
  }

  /**
   * Trae del BCRP el tipo de cambio del rango (por defecto, los últimos 7 días) y lo guarda,
   * sin tocar los días registrados a mano. Lanza `BcrpError` si el BCRP no responde.
   */
  async sincronizar(
    rango: { desde?: string; hasta?: string } = {},
    autor?: UsuarioSesion,
  ): Promise<ResultadoSincronizacion> {
    const hoy = hoyEnLima();
    const hasta = rango.hasta ?? hoy;
    const desde = rango.desde ?? sumarDias(hasta, -6);
    if (desde > hasta) throw new BadRequestException('«desde» no puede ser posterior a «hasta»');
    if (hasta > hoy) throw new BadRequestException('No se pueden sincronizar fechas futuras');
    if (aFecha(hasta).getTime() - aFecha(desde).getTime() > 366 * DIA_MS) {
      throw new BadRequestException('Sincroniza como máximo un año por vez');
    }

    const cotizaciones = await this.bcrp.obtener(desde, hasta);
    const resultado = { desde, hasta, guardados: 0, omitidosManuales: 0, sinCambios: 0 };

    for (const cotizacion of cotizaciones) {
      // El doble de pruebas o un cambio del BCRP podrían traer días fuera del rango pedido.
      if (cotizacion.fecha < desde || cotizacion.fecha > hasta) continue;
      const fecha = aFecha(cotizacion.fecha);
      const compra = new Prisma.Decimal(cotizacion.compra);
      const venta = new Prisma.Decimal(cotizacion.venta);

      await this.prisma.$transaction(async (tx) => {
        const antes = await tx.tipoCambio.findUnique({ where: { fecha } });
        if (antes?.fuente === FuenteTipoCambio.MANUAL) {
          resultado.omitidosManuales++;
          return;
        }
        if (
          antes &&
          antes.fuente === FuenteTipoCambio.BCRP &&
          antes.compra.eq(compra) &&
          antes.venta.eq(venta)
        ) {
          resultado.sinCambios++;
          return;
        }
        const valores = { compra, venta, fuente: FuenteTipoCambio.BCRP, usuarioId: null };
        await tx.tipoCambio.upsert({
          where: { fecha },
          create: { fecha, ...valores },
          update: valores,
        });
        await this.bitacora.registrar(
          {
            entidad: 'TipoCambio',
            entidadId: cotizacion.fecha,
            accion: antes ? 'EDITAR' : 'CREAR',
            antes: antes && { compra: antes.compra, venta: antes.venta, fuente: antes.fuente },
            despues: { compra, venta, fuente: FuenteTipoCambio.BCRP },
            motivo: 'Sincronización con el BCRP',
            usuarioId: autor?.id ?? null,
          },
          tx,
        );
        resultado.guardados++;
      });
    }
    return resultado;
  }
}

const EN_PRUEBAS = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

/** Trae el tipo de cambio del BCRP los días hábiles. Requiere `ScheduleModule.forRoot()`. */
@Injectable()
export class TipoCambioCron {
  private readonly logger = new Logger(TipoCambioCron.name);

  constructor(private readonly tipoCambio: TipoCambioService) {}

  /** Lunes a viernes a las 10:30 y reintento a las 16:30 (hora de Lima). Nunca lanza. */
  @Cron('0 30 10,16 * * 1-5', {
    name: 'tipo-cambio-bcrp',
    timeZone: 'America/Lima',
    disabled: EN_PRUEBAS,
  })
  async ejecutar(): Promise<void> {
    if (EN_PRUEBAS) return;
    try {
      const r = await this.tipoCambio.sincronizar();
      this.logger.log(
        `Tipo de cambio BCRP ${r.desde} a ${r.hasta}: ${r.guardados} guardados, ` +
          `${r.sinCambios} sin cambios, ${r.omitidosManuales} manuales sin tocar`,
      );
    } catch (error) {
      this.logger.error(
        `No se pudo sincronizar el tipo de cambio: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

@Controller('tipo-cambio')
export class TipoCambioController {
  constructor(private readonly tipoCambio: TipoCambioService) {}

  @Get()
  listar(@Query(new ZodPipe(consultaLista)) consulta: z.infer<typeof consultaLista>) {
    return this.tipoCambio.listar(consulta);
  }

  @Get('vigente')
  vigente(@Query(new ZodPipe(consultaVigente)) consulta: z.infer<typeof consultaVigente>) {
    return this.tipoCambio.vigente(consulta.fecha ?? hoyEnLima());
  }

  @Post('sincronizar')
  @HttpCode(200)
  @Roles(...ROLES_ADMIN)
  async sincronizar(
    @Body(new ZodPipe(rangoSincronizacion)) rango: z.infer<typeof rangoSincronizacion>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    try {
      return await this.tipoCambio.sincronizar(rango, autor);
    } catch (error) {
      if (error instanceof BcrpError) {
        throw new ServiceUnavailableException(
          `${error.message}. Intenta más tarde o registra el tipo de cambio a mano`,
        );
      }
      throw error;
    }
  }

  @Put(':fecha')
  @Roles(...ROLES_ADMIN)
  registrarManual(
    @Param('fecha', new ZodPipe(fecha)) dia: string,
    @Body(new ZodPipe(registrarManual)) datos: z.infer<typeof registrarManual>,
    @UsuarioActual() autor: UsuarioSesion,
  ) {
    return this.tipoCambio.registrarManual(dia, datos, autor);
  }
}

@Module({
  controllers: [TipoCambioController],
  providers: [TipoCambioService, BcrpService, TipoCambioCron],
  exports: [TipoCambioService],
})
export class TipoCambioModule {}
