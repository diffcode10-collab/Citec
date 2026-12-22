import { Injectable } from '@nestjs/common';
import { leerCoordenadas, leerTanquesSap, TanqueSap } from '@citec/shared';
import { BitacoraService, EntradaBitacora } from '../bitacora/bitacora.service.js';
import {
  ArchivoSubido,
  crearPlantilla,
  leerExcel,
  marcarRepetidos,
  ResultadoImportacion,
} from '../comun/excel.js';
import { UsuarioSesion } from '../comun/sesion.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const COLUMNAS_DATOS_SOLGAS = [
  'Instalación',
  'Nombre de la instalación',
  'Canal',
  'Ficha según SAP',
  'Dirección Osinergmin',
  'Distrito Osinergmin',
  'Provincia Osinergmin',
  'Departamento Osinergmin',
  'Latitud y longitud',
  'Tanques según SAP',
] as const;

export interface ResultadoImportacionDatosSolgas extends ResultadoImportacion {
  actualizadas: number;
  sinCambios: number;
}

const seleccion = {
  numero: true,
  nombreInstalacion: true,
  canal: true,
  fichaSap: true,
  direccionOsinergmin: true,
  distritoOsinergmin: true,
  provinciaOsinergmin: true,
  departamentoOsinergmin: true,
  latitud: true,
  longitud: true,
  tanquesSap: true,
  actualizadoEn: true,
} satisfies Prisma.InstalacionSolgasSelect;

type Registro = Prisma.InstalacionSolgasGetPayload<{ select: typeof seleccion }>;

/** Lo que se compara y se guarda en la bitácora (sin fechas). */
function presentar(registro: Omit<Registro, 'actualizadoEn'>) {
  return {
    numero: registro.numero,
    nombreInstalacion: registro.nombreInstalacion,
    canal: registro.canal,
    fichaSap: registro.fichaSap,
    direccionOsinergmin: registro.direccionOsinergmin,
    distritoOsinergmin: registro.distritoOsinergmin,
    provinciaOsinergmin: registro.provinciaOsinergmin,
    departamentoOsinergmin: registro.departamentoOsinergmin,
    latitud: registro.latitud === null ? null : new Prisma.Decimal(registro.latitud).toFixed(7),
    longitud: registro.longitud === null ? null : new Prisma.Decimal(registro.longitud).toFixed(7),
    tanquesSap: registro.tanquesSap as unknown as TanqueSap[],
  };
}

/**
 * Datos de referencia de Solgas por instalación (base B2B, REQ-073): nombre de la instalación,
 * canal, ficha según SAP, dirección de Osinergmin, coordenadas y tanques según SAP. Se cargan
 * desde Excel y se muestran en el resumen del servicio; no cambian el maestro de instalaciones.
 */
@Injectable()
export class DatosSolgasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bitacora: BitacoraService,
  ) {}

  /** Datos de Solgas de una instalación por su número, o `null` si la base no la tiene. */
  async porNumero(numero: string) {
    const registro = await this.prisma.instalacionSolgas.findUnique({
      where: { numero },
      select: seleccion,
    });
    return registro && { ...presentar(registro), actualizadoEn: registro.actualizadoEn };
  }

  plantilla(): Promise<Buffer> {
    // Fila de ejemplo con datos ficticios.
    return crearPlantilla('Datos de Solgas', COLUMNAS_DATOS_SOLGAS, [
      '60000001',
      'CONT-CLIENTE FICTICIO',
      'DC',
      '00000-400-2020',
      'AV. FICTICIA 123',
      'MIRAFLORES',
      'LIMA',
      'LIMA',
      '-12.1200000,-77.0300000',
      'TQ-0001:1000; S/S:500',
    ]);
  }

  /**
   * Una fila por instalación. Si la instalación ya tiene datos, se reemplazan por los del archivo
   * (el cambio queda en la bitácora); si la fila es igual, no se toca. Todo o nada.
   */
  async importar(
    archivo: ArchivoSubido | undefined,
    simular: boolean,
    autor: UsuarioSesion,
  ): Promise<ResultadoImportacionDatosSolgas> {
    const opcionales = COLUMNAS_DATOS_SOLGAS.slice(1);
    const { filas, errores } = await leerExcel(archivo, COLUMNAS_DATOS_SOLGAS, { opcionales });

    const leidas = filas.map((fila) => {
      const numero = fila.texto('Instalación', 20);
      const coordenadasTexto = fila.texto('Latitud y longitud', 60, false);
      const coordenadas = coordenadasTexto ? leerCoordenadas(coordenadasTexto) : null;
      if (coordenadasTexto && !coordenadas) {
        fila.error('Latitud y longitud', 'Usa «latitud,longitud» en grados decimales');
      }
      const tanquesTexto = fila.texto('Tanques según SAP', 4000, false);
      const tanques = tanquesTexto ? leerTanquesSap(tanquesTexto) : [];
      if (tanques === null) {
        fila.error(
          'Tanques según SAP',
          'Usa «SERIE:CAPACIDAD» separados por «;» (sin serie: «S/S»)',
        );
      }
      return {
        fila,
        datos: {
          numero: numero ?? '',
          nombreInstalacion: fila.texto('Nombre de la instalación', 160, false) ?? null,
          canal: fila.texto('Canal', 20, false)?.toUpperCase() ?? null,
          fichaSap: fila.texto('Ficha según SAP', 60, false) ?? null,
          direccionOsinergmin: fila.texto('Dirección Osinergmin', 300, false) ?? null,
          distritoOsinergmin: fila.texto('Distrito Osinergmin', 80, false) ?? null,
          provinciaOsinergmin: fila.texto('Provincia Osinergmin', 80, false) ?? null,
          departamentoOsinergmin: fila.texto('Departamento Osinergmin', 80, false) ?? null,
          latitud: coordenadas ? new Prisma.Decimal(coordenadas.latitud) : null,
          longitud: coordenadas ? new Prisma.Decimal(coordenadas.longitud) : null,
          tanquesSap: (tanques ?? []) as unknown as Prisma.JsonArray,
        },
      };
    });
    marcarRepetidos(
      leidas.map((l) => ({ fila: l.fila, codigo: l.datos.numero || undefined })),
      'Instalación',
      'Instalación repetida en el archivo',
    );

    const actuales = new Map(
      (
        await this.prisma.instalacionSolgas.findMany({
          where: { numero: { in: leidas.map((l) => l.datos.numero).filter(Boolean) } },
          select: seleccion,
        })
      ).map((r) => [r.numero, presentar(r)]),
    );
    const validas = leidas.filter((l) => l.datos.numero);
    const nuevas = validas.filter((l) => !actuales.has(l.datos.numero));
    const cambiadas = validas.filter((l) => {
      const actual = actuales.get(l.datos.numero);
      return actual && JSON.stringify(actual) !== JSON.stringify(presentar(l.datos));
    });
    const existentes = validas.length - nuevas.length;
    const resultado: ResultadoImportacionDatosSolgas = {
      filas: filas.length,
      nuevas: nuevas.length,
      existentes,
      actualizadas: cambiadas.length,
      sinCambios: existentes - cambiadas.length,
      errores: errores.sort((a, b) => a.fila - b.fila),
      simulado: simular,
      cargado: false,
    };
    if (simular || errores.length > 0) return resultado;

    const origen = `Importación desde Excel: ${archivo!.originalname}`.slice(0, 200);
    await this.prisma.$transaction(
      async (tx) => {
        if (nuevas.length > 0) {
          await tx.instalacionSolgas.createMany({ data: nuevas.map((l) => l.datos) });
        }
        const entradas: EntradaBitacora[] = [];
        for (const { datos } of cambiadas) {
          await tx.instalacionSolgas.update({ where: { numero: datos.numero }, data: datos });
          entradas.push({
            entidad: 'InstalacionSolgas',
            entidadId: datos.numero,
            accion: 'EDITAR',
            antes: actuales.get(datos.numero),
            despues: presentar(datos),
            motivo: origen,
            usuarioId: autor.id,
          });
        }
        // Las altas van en una sola entrada: una base completa trae miles de instalaciones.
        entradas.push({
          entidad: 'InstalacionSolgas',
          entidadId: 'importacion',
          accion: 'IMPORTAR',
          despues: {
            filas: filas.length,
            nuevas: nuevas.length,
            actualizadas: cambiadas.length,
            sinCambios: resultado.sinCambios,
          },
          motivo: origen,
          usuarioId: autor.id,
        });
        await this.bitacora.registrarVarios(entradas, tx);
      },
      { timeout: 60_000 },
    );
    return { ...resultado, cargado: true };
  }
}
