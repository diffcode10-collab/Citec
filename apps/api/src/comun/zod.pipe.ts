import { BadRequestException, PipeTransform } from '@nestjs/common';
import { ZodType } from 'zod';

/**
 * Valida y transforma el cuerpo o la consulta con un esquema Zod.
 * Uso: `@Body(new ZodPipe(esquema)) datos: z.infer<typeof esquema>`.
 */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly esquema: ZodType<T>) {}

  transform(valor: unknown): T {
    const resultado = this.esquema.safeParse(valor);
    if (resultado.success) return resultado.data;

    const errores = resultado.error.issues.map((issue) => ({
      campo: issue.path.join('.'),
      mensaje: issue.message,
    }));
    throw new BadRequestException({
      statusCode: 400,
      message: errores[0]
        ? `${errores[0].campo ? errores[0].campo + ': ' : ''}${errores[0].mensaje}`
        : 'Datos inválidos',
      errores,
    });
  }
}
