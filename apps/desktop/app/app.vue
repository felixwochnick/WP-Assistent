<script setup lang="ts">
import { de } from '@nuxt/ui/locale'

const { server, state, clients, connectedAgents, outdatedAgents, agentSeen, start } = useAssistant()
const route = useRoute()

const areas = computed(() => [
  { label: 'Seiten', icon: 'i-lucide-panels-top-left', to: '/', active: route.path === '/' || route.path === '/verbinden' || route.path.startsWith('/seiten/') },
  { label: 'Medien', icon: 'i-lucide-images', to: '/medien', active: route.path === '/medien' },
  { label: 'Agenten', icon: 'i-lucide-plug', to: '/agenten', active: route.path === '/agenten' },
  { label: 'Protokoll', icon: 'i-lucide-scroll-text', to: '/protokoll', active: route.path === '/protokoll' },
  { label: 'Einstellungen', icon: 'i-lucide-settings', to: '/einstellungen', active: route.path === '/einstellungen' }
])

const status = computed(() => {
  switch (server.value.state) {
    case 'running': return state.value && !state.value.service.running ? { text: 'Fenster läuft, Dienst fehlt', dot: 'bg-warning' } : { text: 'Bereit', dot: 'bg-success' }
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
      <aside class="flex w-52 shrink-0 flex-col border-e border-default bg-muted px-2.5 pb-3 pt-4">
        <div class="flex items-center gap-2.5 px-2 pb-4.5">
          <img src="/icon.svg" alt="" class="size-6 shrink-0">
          <span class="text-[0.9375rem] font-[650] text-highlighted">WP-Assistent</span>
        </div>

        <nav aria-label="Bereiche">
          <ul>
            <li v-for="a in areas" :key="a.to">
              <NuxtLink
                :to="a.to"
                :aria-current="a.active ? 'page' : undefined"
                class="flex h-8.5 items-center gap-2.5 rounded-md px-2.5"
                :class="a.active ? 'bg-default font-semibold text-highlighted ring ring-default dark:bg-elevated' : 'font-medium text-muted hover:text-highlighted'"
              >
                <UIcon :name="a.icon" class="size-4.25 shrink-0" :class="a.active && 'text-primary'" />{{ a.label }}
              </NuxtLink>
            </li>
          </ul>
        </nav>

        <div class="mt-auto border-t border-default px-2.5 pt-3 text-xs text-muted">
          <p class="flex items-center gap-2 font-semibold text-default">
            <span class="size-1.75 shrink-0 rounded-full" :class="status.dot" />
            <span role="status">{{ status.text }}</span>
          </p>
          <p v-if="server.state === 'running' && clients && (connectedAgents || outdatedAgents.length || !agentSeen)">
            {{ connectedAgents ? `${count(connectedAgents, 'Agent', 'Agenten')} verbunden` : outdatedAgents.length ? 'Verbindung erneuern' : 'Kein Agent verbunden' }}
          </p>
        </div>
      </aside>

      <main class="@container min-w-0 flex-1 overflow-y-auto">
        <NuxtPage />
      </main>
    </div>
  </UApp>
</template>
