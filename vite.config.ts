import { defineConfig } from 'vite';

// Relative base so the build works from any folder on qdynamics.in.
export default defineConfig({
  base: './',
  build: {
    target: 'es2020', assetsInlineLimit: 0, chunkSizeWarningLimit: 400,
    rollupOptions: { input: { main: 'index.html', privacy: 'privacy.html' } },
  },
});
