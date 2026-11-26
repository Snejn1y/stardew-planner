import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // 'prompt': a new service worker waits and takes over on the next launch (never reloads mid-stroke).
      registerType: 'prompt',
      injectRegister: false, // registered in src/pwa/register.ts
      manifest: {
        name: 'Stardew Farm Planner',
        short_name: 'Ферма',
        lang: 'uk',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#2b2119',
        background_color: '#1b1b1b',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell only; the 14 MB of game data is cached at runtime, on use.
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'],
        globIgnores: ['game-data/**'],
        clientsClaim: true,
        skipWaiting: false,
        navigateFallback: 'index.html',
        runtimeCaching: [{
          urlPattern: ({ url }) => url.pathname.includes('/game-data/'),
          handler: 'CacheFirst',
          options: { cacheName: 'game-data', cacheableResponse: { statuses: [200] }, rangeRequests: true },
        }],
      },
    }),
  ],
  server: { port: 5173, host: true },
  preview: { port: 4173 },
});
