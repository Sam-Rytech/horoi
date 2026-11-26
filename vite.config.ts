import { defineConfig } from 'vite';

// Glasses app lives in app/. Built output is served by the Horoi server at "/".
export default defineConfig({
  root: 'app',
  build: { outDir: '../dist/app', emptyOutDir: true, target: 'es2020' },
  server: {
    host: true,
    port: 5173,
    proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } },
  },
});
