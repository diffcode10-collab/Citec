import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
  },
  // SWC emite los metadatos de decoradores que Nest necesita para la inyección.
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
