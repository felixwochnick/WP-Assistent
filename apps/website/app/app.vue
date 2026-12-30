<script setup lang="ts">
import { de } from '@nuxt/ui/locale'

const base = useRuntimeConfig().app.baseURL
const title = 'WP-Assistent: WordPress-Seiten im Gespräch mit Claude pflegen'
const description = 'WP-Assistent verbindet Claude auf deinem Rechner per SSH mit deinen WordPress-Seiten. Vorabversion für Linux, quelloffen.'

useHead({
  link: [{ rel: 'icon', type: 'image/svg+xml', href: `${base}icon.svg` }],
  meta: [
    { name: 'theme-color', content: '#e9eceb', media: '(prefers-color-scheme: light)' },
    { name: 'theme-color', content: '#23292c', media: '(prefers-color-scheme: dark)' }
  ]
})
useSeoMeta({ title, description, ogTitle: title, ogDescription: description, ogType: 'website', ogLocale: 'de_DE' })

const menuOpen = ref(false)
</script>

<template>
  <UApp :locale="de">
    <a href="#inhalt" class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-100 focus:rounded-sm focus:bg-signal-400 focus:px-4 focus:py-2 focus:font-semibold focus:text-[#1b2022]">Zum Inhalt springen</a>

    <UHeader v-model:open="menuOpen" to="/" title="WP-Assistent" :ui="{ center: 'hidden lg:flex' }">
      <template #title>
        <span class="flex items-center gap-2.5 font-display text-2xl font-extrabold">
          <img :src="`${base}icon.svg`" alt="" width="30" height="30">
          WP-Assistent
        </span>
      </template>

      <nav aria-label="Abschnitte">
        <ul class="flex gap-7">
          <li v-for="section in SECTIONS" :key="section.id">
            <a :href="`#${section.id}`" class="nav-link py-2 text-base font-medium">{{ section.label }}</a>
          </li>
        </ul>
      </nav>

      <template #right>
        <a :href="REPO" class="nav-link mr-2 hidden py-2 text-base font-medium sm:block">GitHub</a>
        <UColorModeButton size="lg" />
      </template>

      <template #body>
        <nav aria-label="Abschnitte">
          <ul class="text-xl font-semibold">
            <li v-for="section in SECTIONS" :key="section.id">
              <a :href="`#${section.id}`" class="nav-link block py-3" @click="menuOpen = false">{{ section.label }}</a>
            </li>
            <li>
              <a :href="REPO" class="nav-link block py-3">GitHub</a>
            </li>
          </ul>
        </nav>
      </template>
    </UHeader>

    <UMain id="inhalt" tabindex="-1" class="outline-none">
      <NuxtPage />
    </UMain>

    <footer class="bg-elevated py-12 text-base">
      <UContainer class="flex flex-col gap-8 md:flex-row md:justify-between md:gap-14">
        <div class="max-w-[64ch] space-y-3">
          <p class="text-highlighted">
            WP-Assistent ist ein unabhängiges Projekt. Es gehört nicht zur WordPress Foundation, zu Automattic oder zu
            Anthropic und wird von ihnen nicht unterstützt.
          </p>
          <p class="text-muted">
            WordPress ist eine Marke der WordPress Foundation. Claude ist eine Marke von Anthropic. Andere Namen gehören
            ihren Inhabern.
          </p>
        </div>
        <ul class="shrink-0 space-y-1">
          <li><a :href="REPO" class="link inline-block py-0.5">Quelltext auf GitHub</a></li>
          <li><a :href="`${REPO}/blob/main/CHANGELOG.md`" class="link inline-block py-0.5">Änderungen</a></li>
          <li><a :href="`${REPO}/blob/main/LICENSE`" class="link inline-block py-0.5">MIT-Lizenz</a></li>
        </ul>
      </UContainer>
    </footer>
  </UApp>
</template>
