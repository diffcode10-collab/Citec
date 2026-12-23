import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { Prisma } from '../generated/prisma/client.js';

/** Traduce los errores conocidos de Prisma a respuestas HTTP con mensaje en español. */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaErrorFilter implements ExceptionFilter {
  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const respuesta = host.switchToHttp().getResponse<Response>();

    const [estado, mensaje] = (() => {
      switch (error.code) {
        case 'P2002':
          return [HttpStatus.CONFLICT, 'Ya existe un registro con esos datos'] as const;
        case 'P2003':
          return [
            HttpStatus.CONFLICT,
            'El registro está relacionado con otros datos; inactívalo en lugar de eliminarlo',
          ] as const;
        case 'P2025':
          return [HttpStatus.NOT_FOUND, 'No se encontró el registro'] as const;
        default:
          return [HttpStatus.INTERNAL_SERVER_ERROR, 'Error al acceder a los datos'] as const;
      }
    })();

    respuesta.status(estado).json({ statusCode: estado, message: mensaje });
  }
}
