/**
 * REQ-057 · Migración a la programación por días.
 *
 * Aplica las migraciones anteriores en una base temporal, carga servicios en distintos estados y
 * comprueba que `20261205090000_programacion_por_dias` crea el día n.º 1 de cada servicio con
 * fecha programada (horas, ejecución real y estado) y deja el resumen en el servicio.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const MIGRACION = '20261205090000_programacion_por_dias';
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

describe('Migración a la programación por días (REQ-057)', () => {
  let admin: pg.Client;
  let cliente: pg.Client;
  let nombreBase: string;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    nombreBase = `${url.pathname.slice(1)}_mig057`.slice(0, 63);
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

  it('crea el día n.º 1 de cada servicio programado con su horario, ejecución y estado', async () => {
    const base = await cliente.query(
      `INSERT INTO "base" ("codigo", "nombre") VALUES ('CTL', 'Lima') RETURNING "id"`,
    );
    const baseId = base.rows[0].id as number;
    const usuario = await cliente.query(
      `INSERT INTO "usuario" ("usuario", "nombre", "claveHash", "rol", "actualizadoEn")
       VALUES ('analista.ficticio', 'Analista Ficticio', 'x', 'ANALISTA', now()) RETURNING "id"`,
    );
    const usuarioId = usuario.rows[0].id as number;
    const instalacion = await cliente.query(
      `INSERT INTO "instalacion" ("numero", "razonSocial", "baseId", "actualizadoEn")
       VALUES ('60000001', 'Cliente ficticio S.A.C.', $1, now()) RETURNING "id"`,
      [baseId],
    );
    const actividad = await cliente.query(
      `INSERT INTO "actividad_principal" ("codigo", "nombre") VALUES ('MPV', 'Preventivo') RETURNING "id"`,
    );
    // acta, estado, fecha programada, hora, duración, inicio real, culminación, anulado
    const casos: [
      string,
      string,
      string | null,
      string | null,
      number | null,
      string | null,
      string | null,
      boolean,
    ][] = [
      ['ACTA-PROG', 'PROGRAMADO', '2026-12-02', '09:30', 4, null, null, false],
      ['ACTA-SIN-HORA', 'REPROGRAMADO', '2026-12-03', null, null, null, null, false],
      ['ACTA-NOCHE', 'PROGRAMADO', '2026-12-04', '22:00', 3, null, null, false],
      ['ACTA-CURSO', 'PROGRAMADO', '2026-12-05', '08:00', 2.5, '2026-12-05 13:10:00', null, false],
      [
        'ACTA-EJEC',
        'EJECUTADO',
        '2026-11-20',
        '08:00',
        6,
        '2026-11-20 13:00:00',
        '2026-11-20 19:00:00',
        false,
      ],
      ['ACTA-CANC', 'CANCELADO', '2026-12-06', '10:00', null, null, null, false],
      ['ACTA-ANUL', 'PROGRAMADO', '2026-12-07', '10:00', null, null, null, true],
      ['ACTA-PEND', 'PENDIENTE', null, null, null, null, null, false],
    ];
    for (const [acta, estado, fecha, hora, duracion, inicio, fin, anulado] of casos) {
      await cliente.query(
        `INSERT INTO "servicio" ("instalacionId", "baseId", "actividadId", "codigoActa",
           "fechaAsignacion", "estado", "fechaProgramada", "horaProgramada", "duracionHoras",
           "inicioReal", "culminadoEn", "culminadoPorId", "anuladoEn", "motivoAnulacion",
           "actualizadoEn")
         VALUES ($1, $2, $3, $4, '2026-11-01', $5, $6, $7, $8, $9, $10, $11, $12, $13, now())`,
        [
          instalacion.rows[0].id,
          baseId,
          actividad.rows[0].id,
          acta,
          estado,
          fecha,
          hora,
          duracion,
          inicio,
          fin,
          fin ? usuarioId : null,
          anulado ? '2026-11-28 10:00:00' : null,
          anulado ? 'Registrado por error' : null,
        ],
      );
    }

    await aplicar(cliente, MIGRACION);

    const dias = await cliente.query(
      `SELECT s."codigoActa" AS acta, d."numero", to_char(d."fecha", 'YYYY-MM-DD') AS fecha,
              d."horaInicio", d."horaFin", d."horasEstimadas"::text AS horas, d."estado"::text,
              to_char(d."inicioReal", 'YYYY-MM-DD HH24:MI:SS') AS "inicioReal",
              to_char(d."finReal", 'YYYY-MM-DD HH24:MI:SS') AS "finReal", d."cerradoPorId",
              to_char(d."anuladoEn", 'YYYY-MM-DD HH24:MI:SS') AS "anuladoEn", d."motivoAnulacion"
         FROM "servicio_dia" d JOIN "servicio" s ON s."id" = d."servicioId"
        ORDER BY s."id"`,
    );
    const porActa = Object.fromEntries(dias.rows.map((d) => [d.acta, d]));
    expect(Object.keys(porActa)).toEqual([
      'ACTA-PROG',
      'ACTA-SIN-HORA',
      'ACTA-NOCHE',
      'ACTA-CURSO',
      'ACTA-EJEC',
      'ACTA-CANC',
      'ACTA-ANUL',
    ]);
    expect(porActa['ACTA-PROG']).toMatchObject({
      numero: 1,
      fecha: '2026-12-02',
      horaInicio: '09:30',
      horaFin: '13:30',
      horas: '4.00',
      estado: 'PROGRAMADO',
    });
    expect(porActa['ACTA-SIN-HORA']).toMatchObject({
      horaInicio: null,
      horaFin: null,
      horas: null,
      estado: 'PROGRAMADO',
    });
    // 22:00 + 3 h pasa la medianoche: el fin queda vacío (no se inventa).
    expect(porActa['ACTA-NOCHE']).toMatchObject({
      horaInicio: '22:00',
      horaFin: null,
      horas: '3.00',
    });
    expect(porActa['ACTA-CURSO']).toMatchObject({ horaFin: '10:30', estado: 'EN_CURSO' });
    expect(porActa['ACTA-CURSO'].inicioReal).toBe('2026-12-05 13:10:00');
    expect(porActa['ACTA-EJEC']).toMatchObject({ estado: 'EJECUTADO', cerradoPorId: usuarioId });
    expect(porActa['ACTA-EJEC'].finReal).toBe('2026-11-20 19:00:00');
    expect(porActa['ACTA-CANC']).toMatchObject({ estado: 'ANULADO' });
    expect(porActa['ACTA-CANC'].motivoAnulacion).toMatch(/cancelado/);
    expect(porActa['ACTA-CANC'].anuladoEn).not.toBeNull();
    expect(porActa['ACTA-ANUL']).toMatchObject({ estado: 'ANULADO' });
    expect(porActa['ACTA-ANUL'].anuladoEn).toBe('2026-11-28 10:00:00');

    const servicios = await cliente.query(
      `SELECT "codigoActa" AS acta, "diasRequeridos",
              to_char("fechaFinProgramada", 'YYYY-MM-DD') AS fin
         FROM "servicio" ORDER BY "id"`,
    );
    const resumen = Object.fromEntries(
      servicios.rows.map((s) => [s.acta, [s.diasRequeridos, s.fin]]),
    );
    expect(resumen['ACTA-PROG']).toEqual([1, '2026-12-02']);
    expect(resumen['ACTA-EJEC']).toEqual([1, '2026-11-20']);
    expect(resumen['ACTA-PEND']).toEqual([null, null]);
  });
});
