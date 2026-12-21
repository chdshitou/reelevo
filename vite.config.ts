import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    modulePreload: {
      polyfill: false,
    },
    rollupOptions: {
      input: {
        popup: 'popup.html',
        fullscreen: 'fullscreen.html',
        window: 'window.html',
        iosEngine: 'ios-engine.html',
        content: 'src/content/pt-push.ts',
        visit: 'src/content/visit-track.ts',
        background: 'src/background.ts',
      },
      output: {
        // content/background 由 manifest 直接引用，需稳定名；HTML 入口加 hash，迫使 Safari 重载（否则按同名路径命中旧缓存）
        entryFileNames: (chunk) => (['content', 'visit', 'background'].includes(chunk.name)
          ? 'assets/[name].js'
          : 'assets/[name]-[hash].js'),
      },
    },
  },
  test: {
    environment: 'jsdom',
  },
});
