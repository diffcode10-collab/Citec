import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { Roles, ROLES_ADMIN } from '../comun/sesion.js';
import { ZodPipe } from '../comun/zod.pipe.js';
import { BitacoraService } from './bitacora.service.js';

const consultaBitacora = z.object({
  entidad: z.string().max(60).optional(),
  entidadId: z.string().max(60).optional(),
  usuarioId: z.coerce.number().int().positive().optional(),
  desde: z.coerce.date().optional(),
  hasta: z.coerce.date().optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(50),
});

@Controller('bitacora')
@Roles(...ROLES_ADMIN)
export class BitacoraController {
  constructor(private readonly bitacora: BitacoraService) {}

  @Get()
  listar(@Query(new ZodPipe(consultaBitacora)) consulta: z.infer<typeof consultaBitacora>) {
    return this.bitacora.listar(consulta);
  }
}
