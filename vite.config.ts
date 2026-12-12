import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: {
    port: 5173,
    open: true,
    watch: {
      ignored: ['**/src-tauri/target/**'],
    },
  },
  build: {
    target: 'es2022',
  },
  test: {
    exclude: ['work/**', 'outputs/**', 'node_modules/**', 'dist/**'],
  },
});