import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  build: {
    outDir: '/tmp/pocket-preview-build',
    emptyOutDir: true,
    rollupOptions: { input: { sites: 'test/preview-sites.html', search: 'test/preview-search.html' } },
  },
});
