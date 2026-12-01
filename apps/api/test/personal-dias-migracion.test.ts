/**
 * REQ-059 · Migración al personal por día.
 *
 * Aplica las migraciones anteriores en una base temporal, carga servicios con cuadrilla y días en
 * distintos estados y comprueba que `20261206090000_personal_por_dia` asigna a cada día vigente
 * el líder y los integrantes de la cuadrilla del servicio (sin repetir al líder), con la base de
 * la persona, y deja sin personal los días reprogramados o anulados y los servicios sin cuadrilla.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const MIGRACION = '20261206090000_personal_por_dia';
const CARPETA = join(import.meta.dirname, '..', 'prisma', 'migrations');

/** Ejecuta un archivo de migración sentencia por sentencia (como Prisma), respetando `$$`. */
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

describe('Migración al personal por día (REQ-059)', () => {
  let admin: pg.Client;
  let cliente: pg.Client;
  let nombreBase: string;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    nombreBase = `${url.pathname.slice(1)}_mig059`.slice(0, 63);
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

  it('asigna a cada día vigente el líder y los integrantes de la cuadrilla del servicio', async () => {
    const id = async (sql: string, valores: unknown[] = []) =>
      (await cliente.query(sql, valores)).rows[0].id as number;
    const lima = await id(
      `INSERT INTO "base" ("codigo", "nombre") VALUES ('CTL', 'Lima') RETURNING "id"`,
    );
    const norte = await id(
      `INSERT INTO "base" ("codigo", "nombre") VALUES ('CTN', 'Norte') RETURNING "id"`,
    );
    const persona = (nombre: string, baseId: number) =>
      id(
        `INSERT INTO "persona" ("nombres", "apellidos", "baseId", "actualizadoEn")
         VALUES ($1, 'Ficticio', $2, now()) RETURNING "id"`,
        [nombre, baseId],
      );
    const lider = await persona('Líder', lima);
    const tecnico = await persona('Técnico', lima);
    const apoyo = await persona('Apoyo', norte);
    const cuadrilla = await id(
      `INSERT INTO "cuadrilla" ("codigo", "baseId", "liderId", "actualizadoEn")
       VALUES ('CU-01', $1, $2, now()) RETURNING "id"`,
      [lima, lider],
    );
    // El líder también figura como integrante: no se repite.
    for (const personaId of [lider, tecnico, apoyo]) {
      await cliente.query(
        `INSERT INTO "cuadrilla_integrante" ("cuadrillaId", "personaId") VALUES ($1, $2)`,
        [cuadrilla, personaId],
      );
    }
    const sinLider = await id(
      `INSERT INTO "cuadrilla" ("codigo", "baseId", "actualizadoEn")
       VALUES ('CU-02', $1, now()) RETURNING "id"`,
      [lima],
    );
    await cliente.query(
      `INSERT INTO "cuadrilla_integrante" ("cuadrillaId", "personaId") VALUES ($1, $2)`,
      [sinLider, tecnico],
    );
    const instalacion = await id(
      `INSERT INTO "instalacion" ("numero", "razonSocial", "baseId", "actualizadoEn")
       VALUES ('60000001', 'Cliente ficticio S.A.C.', $1, now()) RETURNING "id"`,
      [lima],
    );
    const actividad = await id(
      `INSERT INTO "actividad_principal" ("codigo", "nombre") VALUES ('MPV', 'Preventivo') RETURNING "id"`,
    );
    const servicio = (acta: string, cuadrillaId: number | null) =>
      id(
        `INSERT INTO "servicio" ("instalacionId", "baseId", "actividadId", "codigoActa",
           "fechaAsignacion", "cuadrillaId", "actualizadoEn")
         VALUES ($1, $2, $3, $4, '2026-12-01', $5, now()) RETURNING "id"`,
        [instalacion, lima, actividad, acta, cuadrillaId],
      );
    const dia = (servicioId: number, fecha: string, estado: string) =>
      id(
        `INSERT INTO "servicio_dia" ("servicioId", "numero", "fecha", "horaInicio", "horaFin", "estado")
         VALUES ($1, 1, $2, '08:00', '12:00', $3::"EstadoDia") RETURNING "id"`,
        [servicioId, fecha, estado],
      );
    const conCuadrilla = await servicio('ACTA-1', cuadrilla);
    const programado = await dia(conCuadrilla, '2026-12-02', 'PROGRAMADO');
    const ejecutado = await dia(conCuadrilla, '2026-11-28', 'EJECUTADO');
    const reprogramado = await dia(conCuadrilla, '2026-11-30', 'REPROGRAMADO');
    const anulado = await dia(conCuadrilla, '2026-12-01', 'ANULADO');
    const sinCuadrilla = await dia(await servicio('ACTA-2', null), '2026-12-02', 'PROGRAMADO');
    const deSinLider = await dia(await servicio('ACTA-3', sinLider), '2026-12-03', 'EN_CURSO');

    await aplicar(cliente, MIGRACION);

    const filas = await cliente.query(
      `SELECT "servicioDiaId" AS dia, "personaId" AS persona, "esLider",
              to_char("fecha", 'YYYY-MM-DD') AS fecha, "baseOrigenId" AS base,
              "anuladoEn", "creadoPorId"
         FROM "asignacion_personal" ORDER BY "id"`,
    );
    const porDia = (diaId: number) =>
      filas.rows.filter((f) => f.dia === diaId).map((f) => [f.persona, f.esLider, f.fecha, f.base]);
    expect(porDia(programado)).toEqual([
      [lider, true, '2026-12-02', lima],
      [tecnico, false, '2026-12-02', lima],
      [apoyo, false, '2026-12-02', norte],
    ]);
    expect(porDia(ejecutado).map((f) => f[0])).toEqual([lider, tecnico, apoyo]);
    expect(porDia(reprogramado)).toEqual([]);
    expect(porDia(anulado)).toEqual([]);
    expect(porDia(sinCuadrilla)).toEqual([]);
    // Cuadrilla sin líder: solo integrantes.
    expect(porDia(deSinLider)).toEqual([[tecnico, false, '2026-12-03', lima]]);
    expect(filas.rows.every((f) => f.anuladoEn === null && f.creadoPorId === null)).toBe(true);
  });
});
