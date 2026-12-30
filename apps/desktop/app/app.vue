<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'
import { de } from '@nuxt/ui/locale'

const { server, state, info, start } = useAssistant()
const route = useRoute()

const items = computed<NavigationMenuItem[]>(() => [
  { label: 'Seiten', icon: 'i-lucide-key-round', to: '/', active: route.path === '/' || route.path === '/verbinden' || route.path.startsWith('/seiten/') },
  { label: 'Medien', icon: 'i-lucide-images', to: '/medien' },
  { label: 'Claude verbinden', icon: 'i-lucide-plug', to: '/claude' },
  { label: 'Protokoll', icon: 'i-lucide-scroll-text', to: '/protokoll' },
  { label: 'Einstellungen', icon: 'i-lucide-settings', to: '/einstellungen' }
])

const status = computed(() => {
  switch (server.value.state) {
    case 'running': return state.value && !state.value.service.running ? { text: 'Fenster läuft, Dienst fehlt', dot: 'bg-warning' } : { text: 'Bereit für Claude', dot: 'bg-success' }
    case 'starting': return { text: 'Startet …', dot: 'bg-warning' }
    case 'error': return { text: 'Fehler', dot: 'bg-error' }
    default: return { text: 'Angehalten', dot: 'bg-(--ui-border-accented)' }
  }
})

onMounted(() => {
  start().catch(err => console.error(err))
})
</script>

<template>
  <UApp :locale="de" :toaster="{ position: 'bottom-right' }">
    <div class="flex h-screen overflow-hidden bg-default">
      <aside class="flex w-58 shrink-0 flex-col border-e border-default bg-elevated">
        <div class="flex h-16 items-center gap-2.5 px-4">
          <img src="/icon.svg" alt="" class="size-7 shrink-0">
          <span class="font-display text-xl font-extrabold text-highlighted">WP-Assistent</span>
        </div>

        <nav aria-label="Bereiche">
          <UNavigationMenu :items="items" orientation="vertical" color="neutral" class="px-2" />
        </nav>

        <div class="mt-auto border-t border-default px-4 py-3 text-xs text-muted">
          <p class="flex items-center gap-2">
            <span class="size-2 shrink-0 rounded-full" :class="status.dot" />
            <span role="status">{{ status.text }}</span>
          </p>
          <p v-if="info" class="mt-0.5 ps-4">
            Vorabversion {{ info.version }}
          </p>
        </div>
      </aside>

      <main class="min-w-0 flex-1 overflow-y-auto">
        <NuxtPage />
      </main>
    </div>
  </UApp>
</template>
