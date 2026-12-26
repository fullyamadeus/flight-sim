import { defineConfig } from 'vitest/config';

export default defineConfig({
  assetsInclude: ['**/*.glb'],
  server: { host: '127.0.0.1', port: 5173 },
  build: { target: 'es2022', sourcemap: true },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], setupFiles: ['tests/realHeights.ts'] },
});
