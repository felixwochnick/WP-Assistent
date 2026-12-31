import fs from 'node:fs'
import { resolve } from 'node:path'

// The window of the desktop app: a static single-page app inside Tauri (no server, no network).
// `nuxt generate` writes it to .output/public, which Tauri embeds (src-tauri/tauri.conf.json → frontendDist).
export default defineNuxtConfig({
  modules: ['@nuxt/ui'],
  ssr: false,
  css: ['~/assets/css/main.css'],
  compatibilityDate: '2026-11-01',
  devtools: { enabled: false },
  telemetry: false,

  app: {
    head: {
      title: 'WP-Assistent',
      htmlAttrs: { lang: 'de' },
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/icon.svg' }]
    }
  },

  // Tauri serves the files itself: hash routes need no server-side fallback.
  router: { options: { hashMode: true } },

  // Fonts come from npm packages (main.css), icons are bundled at build time: the window never uses the network.
  ui: { fonts: false },
  icon: {
    provider: 'none',
    clientBundle: { scan: { globInclude: ['app/**/*.{vue,ts}'], globExclude: ['node_modules'] } }
  },

  devServer: { port: 3010 },
  vite: {
    clearScreen: false,
    envPrefix: ['VITE_', 'TAURI_'],
    plugins: [{
      // For the licenses in the packages, see scripts/build-desktop.mjs
      name: 'files-in-the-window',
      apply: 'build',
      writeBundle(_, bundle) {
        if (this.environment.name !== 'client') return
        const files = Object.values(bundle).flatMap(f => f.type === 'chunk' ? f.moduleIds : f.originalFileNames.map(name => resolve(this.environment.config.root, name)))
        fs.writeFileSync(new URL('.nuxt/window-files.json', import.meta.url), JSON.stringify(files))
      }
    }],
    server: { strictPort: true, watch: { ignored: ['**/src-tauri/**'] } }
  },
  ignore: ['src-tauri/**']
})
