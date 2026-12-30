import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService, Tx } from '../prisma/prisma.service.js';

interface ConCoordenadas {
  numero: string;
  latitud: Prisma.Decimal | null;
  longitud: Prisma.Decimal | null;
}

const completas = (i: Omit<ConCoordenadas, 'numero'>) => i.latitud !== null && i.longitud !== null;

/**
 * Las mismas instalaciones con su ubicación: la del maestro de CITEC o, si le falta, la de la base
 * de Solgas (REQ-124). El par sale entero de una sola fuente; el maestro no cambia.
 */
export async function conCoordenadas<T extends ConCoordenadas>(
  db: PrismaService | Tx,
  instalaciones: readonly T[],
): Promise<T[]> {
  const numeros = [...new Set(instalaciones.filter((i) => !completas(i)).map((i) => i.numero))];
  if (numeros.length === 0) return [...instalaciones];
  const solgas = new Map(
    (
      await db.instalacionSolgas.findMany({
        where: { numero: { in: numeros }, latitud: { not: null }, longitud: { not: null } },
        select: { numero: true, latitud: true, longitud: true },
      })
    ).map((s) => [s.numero, s]),
  );
  return instalaciones.map((instalacion) => {
    const { latitud, longitud } = solgas.get(instalacion.numero) ?? {
      latitud: null,
      longitud: null,
    };
    return completas(instalacion) ? instalacion : { ...instalacion, latitud, longitud };
  });
}
