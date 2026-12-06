import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icons/*.svg', 'icons/*.png'],
      manifest: {
        name: 'StudyQuest AI',
        short_name: 'StudyQuest',
        description: 'Learn. Play. Compete. Level Up. — interactive learning for Malaysian students.',
        theme_color: '#7C3AED',
        background_color: '#F8FAFC',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // The admin-only PDF reader is large and never needed offline by students.
        globIgnores: ['**/pdf-*.js', '**/pdf.worker*'],
        navigateFallback: '/index.html',
        // Never cache auth or API responses in the service worker: private data
        // lives in IndexedDB under explicit app control instead.
        runtimeCaching: [],
      },
    }),
  ],
  build: { target: 'es2020', chunkSizeWarningLimit: 900 },
});
