/**
 * REQ-056 · Migración de los estados de homologación.
 *
 * Aplica las migraciones anteriores en una base temporal, carga servicios con los estados
 * antiguos y comprueba que `20261204100000_homologacion` los convierte:
 * PENDIENTE → ELABORADO, EN_TRAMITE → PENDIENTE_HOMOLOGACION, APROBADA → CONCLUIDO.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const MIGRACION = '20261204100000_homologacion';
const CARPETA = join(import.meta.dirname, '..', 'prisma', 'migrations');

/**
 * Ejecuta un archivo de migración sentencia por sentencia (como Prisma): un valor nuevo de un
 * enum no se puede usar en la misma transacción en que se agrega. Respeta los bloques `$$`.
 */
async function aplicar(cliente: pg.Client, nombre: string) {
  const sql = readFileSync(join(CARPETA, nombre, 'migration.sql'), 'utf8');
  let actual: string[] = [];
  let enBloque = false;
  for (const linea of sql.split(/\r?\n/)) {
    actual.push(linea);
    if ((linea.match(/\$\$/g)?.length ?? 0) % 2 === 1) enBloque = !enBloque;
    if (!enBloque && /;\s*$/.test(linea)) {
      await cliente.query(actual.join('\n'));
      actual = [];
    }
  }
}

describe('Migración de estados de homologación (REQ-056)', () => {
  let admin: pg.Client;
  let cliente: pg.Client;
  let nombreBase: string;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    nombreBase = `${url.pathname.slice(1)}_mig`.slice(0, 63);
    const urlAdmin = new URL(url);
    urlAdmin.pathname = '/postgres';
    urlAdmin.search = '';
    admin = new pg.Client({ connectionString: urlAdmin.toString() });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS "${nombreBase}"`);
    await admin.query(`CREATE DATABASE "${nombreBase}"`);
    url.pathname = `/${nombreBase}`;
    url.search = '';
    cliente = new pg.Client({ connectionString: url.toString() });
    await cliente.connect();

    const anteriores = readdirSync(CARPETA, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name < MIGRACION)
      .map((d) => d.name)
      .sort();
    for (const nombre of anteriores) await aplicar(cliente, nombre);
  });

  afterAll(async () => {
    await cliente?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${nombreBase}"`);
    await admin?.end();
  });

  it('convierte los estados antiguos y deja coherente la marca', async () => {
    const base = await cliente.query(
      `INSERT INTO "base" ("codigo", "nombre") VALUES ('CTL', 'Lima') RETURNING "id"`,
    );
    const baseId = base.rows[0].id as number;
    const instalacion = await cliente.query(
      `INSERT INTO "instalacion" ("numero", "razonSocial", "baseId", "actualizadoEn")
       VALUES ('60000001', 'Cliente ficticio S.A.C.', $1, now()) RETURNING "id"`,
      [baseId],
    );
    const actividad = await cliente.query(
      `INSERT INTO "actividad_principal" ("codigo", "nombre") VALUES ('MPV', 'Preventivo') RETURNING "id"`,
    );
    const casos: [string, boolean, string | null][] = [
      ['ACTA-PEN', true, 'PENDIENTE'],
      ['ACTA-TRA', true, 'EN_TRAMITE'],
      ['ACTA-APR', true, 'APROBADA'],
      ['ACTA-SIN-ESTADO', true, null],
      ['ACTA-NO-REQUIERE', false, 'APROBADA'],
      ['ACTA-NADA', false, null],
    ];
    for (const [acta, requiere, estado] of casos) {
      await cliente.query(
        `INSERT INTO "servicio" ("instalacionId", "baseId", "actividadId", "codigoActa",
           "fechaAsignacion", "requiereHomologacion", "estadoHomologacion", "actualizadoEn")
         VALUES ($1, $2, $3, $4, '2026-11-01', $5, $6, now())`,
        [instalacion.rows[0].id, baseId, actividad.rows[0].id, acta, requiere, estado],
      );
    }

    await aplicar(cliente, MIGRACION);

    const filas = await cliente.query(
      `SELECT "codigoActa", "estadoHomologacion"::text AS estado FROM "servicio" ORDER BY "id"`,
    );
    expect(Object.fromEntries(filas.rows.map((f) => [f.codigoActa, f.estado]))).toEqual({
      'ACTA-PEN': 'ELABORADO',
      'ACTA-TRA': 'PENDIENTE_HOMOLOGACION',
      'ACTA-APR': 'CONCLUIDO',
      'ACTA-SIN-ESTADO': 'ELABORADO',
      'ACTA-NO-REQUIERE': null,
      'ACTA-NADA': null,
    });

    const roles = await cliente.query(`SELECT unnest(enum_range(NULL::"Rol"))::text AS rol`);
    expect(roles.rows.map((r) => r.rol)).toContain('SOMA');
    const tabla = await cliente.query(`SELECT to_regclass('requisito_homologacion') AS tabla`);
    expect(tabla.rows[0].tabla).toBe('requisito_homologacion');
  });
});
