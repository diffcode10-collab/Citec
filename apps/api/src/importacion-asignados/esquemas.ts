import { z } from 'zod';

export const consultaImportarAsignados = z.object({
  /** Por seguridad, si no se indica, solo se simula (vista previa). */
  simular: z
    .enum(['true', 'false'], 'Usa true o false')
    .default('true')
    .transform((v) => v === 'true'),
});
export type ConsultaImportarAsignados = z.infer<typeof consultaImportarAsignados>;

export const filtroLotes = z.object({
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(100).default(20),
});
export type FiltroLotes = z.infer<typeof filtroLotes>;
