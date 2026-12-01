import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  // El .env vive en la raíz del monorepo.
  const env = loadEnv(mode, '../..', '');
  const puertoWeb = Number(env.WEB_PORT ?? 5310);
  const puertoApi = Number(env.API_PORT ?? 3310);

  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      port: puertoWeb,
      strictPort: true,
      proxy: { '/api': `http://localhost:${puertoApi}` },
    },
    preview: { port: puertoWeb, strictPort: true },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      setupFiles: ['./src/test/setup.ts'],
      css: false,
      // Los formularios largos con user-event superan los 5 s por defecto en máquinas cargadas.
      testTimeout: 15_000,
    },
  };
});
