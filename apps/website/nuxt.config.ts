// Project website for GitHub Pages: one German page, prerendered.
// The Pages workflow sets NUXT_APP_BASE_URL=/<repository>/.
export default defineNuxtConfig({
  modules: ['@nuxt/ui'],
  css: ['~/assets/css/main.css'],
  compatibilityDate: '2026-11-01',
  devtools: { enabled: false },
  telemetry: false,

  app: {
    head: {
      htmlAttrs: { lang: 'de' }
    }
  },

  nitro: {
    prerender: { crawlLinks: true, routes: ['/'] }
  },

  // The fonts come from npm packages (main.css), nothing is downloaded from a font service.
  ui: { fonts: false },

  // Icons are bundled at build time. "none": the page never asks the Iconify API.
  icon: {
    provider: 'none',
    serverBundle: { collections: ['lucide'] },
    clientBundle: { scan: true }
  }
})
