import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import { feedbackPlugin } from './src/feedback/vitePlugin.ts';
import { wallpaperPlugin } from './src/map/dev/wallpaperPlugin.ts';
import { seoPlugin } from './src/seo/vitePlugin.ts';
import { supportersPlugin } from './src/supporters/vitePlugin.ts';

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
    // In-game bug reports (B) are saved to feedback/ through the dev server.
    feedbackPlugin(),
    // The free camera's saved views and flights (`) are kept in wallpapers/ by the dev server, which also draws them.
    // Dev server only.
    wallpaperPlugin(),
    // Search and share tags for the world map (SITE_URL in .env: the site's address).
    seoPlugin(loadEnv(mode, import.meta.dirname, '').SITE_URL),
    // The arcade's supporters for the About page: read at build into supporters.json (the dev server answers it live).
    supportersPlugin(),
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: {
        // (the world map is the entry page, at /; the character viewer is /viewer.html)
        // game.html, studio.html and sacred.html are not in the build: the dev server still serves them,
        // and the checks (shots, playtest, kitcheck) use them there.
        map: resolve(import.meta.dirname, 'index.html'),
        viewer: resolve(import.meta.dirname, 'viewer.html'),
      },
    },
  },
  server: { host: true },
}));
