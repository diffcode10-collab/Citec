import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import pg from 'pg';

/**
 * Las pruebas de la API corren contra una base de datos aparte (`<nombre>_test`) en el mismo
 * PostgreSQL, para no tocar los datos de desarrollo. Se crea si no existe y se migra.
 */
export default async function setup() {
  if (!process.env.DATABASE_URL && existsSync('../../.env')) process.loadEnvFile('../../.env');
  if (!process.env.DATABASE_URL) {
    throw new Error('Falta DATABASE_URL. Copia .env.example a .env y ejecuta `pnpm db:up`');
  }

  const url = new URL(process.env.DATABASE_URL);
  const nombre = url.pathname.slice(1);
  // TEST_DB_SUFIJO permite que varias ejecuciones en paralelo usen bases distintas.
  const base = nombre.endsWith('_test') ? nombre : `${nombre}_test`;
  const sufijo = process.env.TEST_DB_SUFIJO?.replace(/[^a-z0-9_]/gi, '').toLowerCase();
  const nombreTest = sufijo ? `${base}_${sufijo}` : base;

  const admin = new URL(url);
  admin.pathname = '/postgres';
  admin.search = '';
  const cliente = new pg.Client({ connectionString: admin.toString() });
  await cliente.connect();
  const existe = await cliente.query('SELECT 1 FROM pg_database WHERE datname = $1', [nombreTest]);
  if (existe.rowCount === 0) await cliente.query(`CREATE DATABASE "${nombreTest}"`);
  await cliente.end();

  url.pathname = `/${nombreTest}`;
  process.env.DATABASE_URL = url.toString();
  process.env.JWT_SECRET ??= 'secreto-solo-para-pruebas';

  execSync('pnpm exec prisma migrate deploy', { stdio: 'pipe', env: process.env });
}
