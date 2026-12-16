import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
// `npm run build`        -> web/dist (beberapa fail; untuk GitHub Pages / hos biasa)
// `npm run build:single` -> web/dist-single/index.html (SATU fail; boleh diseret terus ke Netlify Drop)
export default defineConfig(({ mode }) => ({
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
  base: './',
  build: { target: 'es2019', chunkSizeWarningLimit: 800, ...(mode === 'single' ? { outDir: 'dist-single' } : {}) },
}));
