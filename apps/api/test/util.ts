import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { Rol, TipoCatalogo } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

export const CLAVE_PRUEBA = 'clave-de-prueba-123';

let secuencia = 0;

/** Código único por ejecución (la BD de pruebas se comparte entre archivos y corridas). */
export function unico(prefijo: string): string {
  return `${prefijo}-${Date.now().toString(36)}-${secuencia++}`;
}

/** Crea un valor de catálogo y devuelve su id. */
export async function crearItemCatalogo(
  prisma: PrismaService,
  tipo: TipoCatalogo,
  nombre: string,
  codigo = unico('cat'),
): Promise<number> {
  const item = await prisma.catalogoItem.create({ data: { tipo, codigo, nombre } });
  return item.id;
}

/** Arma un .xlsx en memoria (cabecera + filas) para probar las importaciones. */
export async function construirXlsx(
  columnas: readonly string[],
  filas: (string | number | null)[][],
): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet('Datos');
  hoja.addRow([...columnas]);
  for (const fila of filas) hoja.addRow(fila.map((valor) => valor ?? ''));
  return Buffer.from((await libro.xlsx.writeBuffer()) as unknown as ArrayBuffer);
}

/** Levanta la aplicación completa igual que en `main.ts`, con el prefijo `/api`. */
export async function crearApp(): Promise<{ app: INestApplication; prisma: PrismaService }> {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = modulo.createNestApplication();
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

/** Garantiza que existan las tres bases y devuelve sus ids por código. */
export async function asegurarBases(prisma: PrismaService) {
  const ids: Record<string, number> = {};
  for (const [codigo, nombre] of [
    ['CTN', 'Norte'],
    ['CTL', 'Lima'],
    ['CTS', 'Sur'],
  ] as const) {
    const base = await prisma.base.upsert({
      where: { codigo },
      update: {},
      create: { codigo, nombre },
    });
    ids[codigo] = base.id;
  }
  return ids as Record<'CTN' | 'CTL' | 'CTS', number>;
}

let contador = 0;

/** Crea un usuario único para la prueba y devuelve su token de acceso. */
export async function crearUsuarioConToken(
  app: INestApplication,
  prisma: PrismaService,
  rol: Rol,
  baseIds: number[] = [],
) {
  const usuario = `prueba.${rol.toLowerCase()}.${Date.now()}.${contador++}`;
  const registro = await prisma.usuario.create({
    data: {
      usuario,
      nombre: `Prueba ${rol}`,
      rol,
      claveHash: await argon2.hash(CLAVE_PRUEBA),
      bases: { create: baseIds.map((baseId) => ({ baseId })) },
    },
  });
  const respuesta = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ usuario, clave: CLAVE_PRUEBA })
    .expect(200);
  return {
    id: registro.id,
    usuario,
    token: respuesta.body.accessToken as string,
    auth: { Authorization: `Bearer ${respuesta.body.accessToken}` },
  };
}
