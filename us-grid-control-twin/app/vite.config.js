import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // MapLibre loads its tile-parsing web worker by URL. Vite's dependency pre-bundler
  // rewrites that URL and the worker 404s in dev, so the map stays blank with only a
  // console warning. Excluding it keeps the worker resolvable.
  optimizeDeps: { exclude: ['maplibre-gl'] },
  worker: { format: 'es' },
  base: './',
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1200
  }
});
