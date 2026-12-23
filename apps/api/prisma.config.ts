import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// El .env vive en la raíz del monorepo. En CI y en producción la variable ya viene del entorno.
if (!process.env.DATABASE_URL && existsSync('../../.env')) process.loadEnvFile('../../.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
