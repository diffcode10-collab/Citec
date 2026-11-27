import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['test/setup-global.ts'],
    // Las pruebas comparten una base de datos: se ejecutan archivo por archivo.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
  // SWC emite los metadatos de decoradores que Nest necesita para la inyección.
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
