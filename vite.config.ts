import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig(({ mode }) => {
  // `--mode artifact` builds one self-contained HTML file (see scripts/build-artifact.mjs):
  // every picture inlined, no service worker, relative paths.
  const artifact = mode === 'artifact'

  return {
    base: artifact ? './' : '/',
    build: artifact
      ? { outDir: 'dist-artifact', assetsInlineLimit: 100_000_000, cssCodeSplit: false, modulePreload: false }
      : {},
    plugins: [
      react(),
      !artifact &&
        VitePWA({
          registerType: 'autoUpdate',
          includeAssets: ['icon.svg', 'apple-touch-icon.png'],
          manifest: {
            name: 'Training Tracker',
            short_name: 'Training',
            description: 'Follow and log a 3-day gym plan. All data stays on this device.',
            theme_color: '#12203A',
            background_color: '#12203A',
            display: 'standalone',
            orientation: 'portrait',
            start_url: '.',
            icons: [
              { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
              { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
              { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            ],
          },
          workbox: {
            // Cache the app shell and every pose picture so the app works offline.
            globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'],
          },
        }),
    ],
  }
})
