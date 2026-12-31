<script setup lang="ts">
import { de } from '@nuxt/ui/locale'
import sans from '@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2?url'

const base = useRuntimeConfig().app.baseURL
const title = 'WP-Assistent: WordPress mit Claude, Codex oder Cursor pflegen'
const description = 'Dein KI-Agent kommt per SSH und WP-CLI auf deine WordPress-Seiten. Live-Seiten kann er zuerst nur lesen, vor jeder Änderung wird die Datenbank gesichert. Vorabversion für macOS, Windows und Linux, quelloffen.'

useHead({
  link: [
    { rel: 'icon', type: 'image/svg+xml', href: `${base}icon.svg` },
    { rel: 'preload', as: 'font', type: 'font/woff2', href: sans, crossorigin: 'anonymous' }
  ],
  meta: [
    { name: 'theme-color', content: '#ffffff', media: '(prefers-color-scheme: light)' },
    { name: 'theme-color', content: '#10181b', media: '(prefers-color-scheme: dark)' }
  ]
})
useSeoMeta({ title, description, ogTitle: title, ogDescription: description, ogType: 'website', ogLocale: 'de_DE' })

const menuOpen = ref(false)
</script>

<template>
  <UApp :locale="de">
    <a href="#inhalt" class="button sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-100 focus:inline-flex focus:px-4">Zum Inhalt springen</a>

    <UHeader
      v-model:open="menuOpen"
      to="/"
      title="WP-Assistent"
      :ui="{ root: 'bg-default backdrop-blur-none', left: 'lg:flex-none', center: 'hidden lg:flex lg:ml-11 lg:flex-1', right: 'gap-2 lg:flex-none' }"
    >
      <template #title>
        <span class="flex items-center gap-2.5 text-[1.0625rem] font-[650] tracking-[-0.01em]">
          <img :src="`${base}icon.svg`" alt="" width="28" height="28">
          WP-Assistent
        </span>
      </template>

      <nav aria-label="Abschnitte">
        <ul class="flex gap-7.5 text-[0.9375rem]">
          <li v-for="section in SECTIONS" :key="section.id">
            <a :href="`#${section.id}`" class="nav-link py-2.5">{{ section.label }}</a>
          </li>
        </ul>
      </nav>

      <template #right>
        <a :href="REPO" class="nav-link mr-2 hidden items-center gap-2 py-2.5 text-[0.9375rem] sm:flex">
          <UIcon name="i-lucide-code-xml" class="size-4.5" />Quelltext
        </a>
        <UColorModeButton size="lg" class="lg:-mr-2" />
      </template>

      <template #body>
        <nav aria-label="Abschnitte">
          <ul class="divide-y divide-default border-y border-default text-lg">
            <li v-for="section in SECTIONS" :key="section.id">
              <a :href="`#${section.id}`" class="nav-link block py-3.5" @click="menuOpen = false">{{ section.label }}</a>
            </li>
            <li>
              <a :href="REPO" class="nav-link flex items-center gap-2.5 py-3.5"><UIcon name="i-lucide-code-xml" class="size-5" />Quelltext</a>
            </li>
          </ul>
        </nav>
      </template>
    </UHeader>

    <UMain id="inhalt" tabindex="-1" class="outline-none">
      <NuxtPage />
    </UMain>

    <footer class="border-t border-default bg-muted py-12 text-[0.9375rem]">
      <UContainer class="grid gap-y-8 lg:grid-cols-[13fr_7fr]">
        <div class="max-w-[72ch] space-y-3 text-muted">
          <p>
            WP-Assistent ist ein unabhängiges Projekt. Es gehört nicht zur WordPress Foundation, zu Automattic, Anthropic,
            OpenAI, Google, GitHub, Microsoft, Cursor oder einem der anderen genannten Unternehmen und wird von ihnen nicht
            unterstützt.
          </p>
          <p>
            Ihre Namen stehen hier nur, um zu beschreiben, womit WP-Assistent zusammenarbeitet. Alle Marken gehören ihren
            Inhabern. WordPress ist eine Marke der WordPress Foundation.
          </p>
        </div>
        <ul class="space-y-1.5">
          <li><a :href="REPO" class="link inline-block py-0.5">Quelltext auf GitHub</a></li>
          <li><a :href="`${REPO}/blob/main/CHANGELOG.md`" class="link inline-block py-0.5">Änderungen</a></li>
          <li><a :href="`${REPO}/blob/main/LICENSE`" class="link inline-block py-0.5">MIT-Lizenz</a></li>
        </ul>
      </UContainer>
    </footer>
  </UApp>
</template>
