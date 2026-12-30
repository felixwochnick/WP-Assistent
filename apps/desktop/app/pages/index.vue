<script setup lang="ts">
/** All sites, what is still missing before an agent can work, and what was run last. */
const { sites, state, overview, clients, connections, connectedAgents, outdatedAgents, agentSeen, checkSites } = useAssistant()
watch(() => sites.value.length, checkSites, { immediate: true })

const FILTERS = [
  { id: 'all', label: 'Alle', has: () => true },
  { id: 'live', label: 'Live', has: (s: Site) => s.kind === 'live' },
  { id: 'test', label: 'Test', has: (s: Site) => s.kind === 'test' },
  { id: 'updates', label: 'Mit Updates', has: (s: Site) => !!connections.value[s.id]?.check && updatesOf(connections.value[s.id]!.check!) > 0 },
  { id: 'write', label: 'Änderungen erlaubt', has: (s: Site) => s.access === 'write' }
]
const filter = ref('all')
const search = ref('')
const shown = computed(() => {
  const words = search.value.toLocaleLowerCase('de').split(/\s+/).filter(Boolean)
  const { has } = FILTERS.find(f => f.id === filter.value)!
  return sites.value
    .filter(s => has(s) && words.every(w => `${s.name} ${addressOf(s, connections.value[s.id])} ${s.ssh.host}`.toLocaleLowerCase('de').includes(w)))
    .sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }))
})
const noAgent = computed(() => !connectedAgents.value && !outdatedAgents.value.length && !agentSeen.value)
const nameOf = (id: string) => sites.value.find(s => s.id === id)?.name ?? id
</script>

<template>
  <AppPage title="Seiten" fill>
    <template #actions>
      <UButton v-if="sites.length" to="/verbinden" icon="i-lucide-plus">
        Seite verbinden
      </UButton>
    </template>

    <div v-if="!sites.length" class="mx-6 mt-2 max-w-2xl rounded-lg border border-default bg-muted p-6">
      <h2 class="text-base">
        Noch ist keine Seite verbunden
      </h2>
      <p class="mb-5 mt-1.5 max-w-[60ch]">
        Du brauchst den SSH-Zugang der Seite. Fang mit einer Testseite an, auf der nichts verloren gehen kann. Live-Seiten
        sind nach dem Verbinden nur lesbar, bis du Änderungen erlaubst.
      </p>
      <UButton to="/verbinden" icon="i-lucide-plus">
        Seite verbinden
      </UButton>
    </div>

    <template v-else>
      <div v-if="sites.length > 1" class="flex flex-wrap items-center gap-x-2.5 gap-y-2 px-6 pb-3">
        <UInput v-model="search" type="search" icon="i-lucide-search" placeholder="Seiten durchsuchen" aria-label="Seiten durchsuchen" class="w-66" />
        <div role="group" aria-label="Filter" class="flex flex-wrap gap-0.5">
          <button
            v-for="f in FILTERS"
            :key="f.id"
            type="button"
            :aria-pressed="filter === f.id"
            class="flex h-8 items-center gap-1.5 rounded-md px-2.5"
            :class="filter === f.id ? 'bg-(--chosen) font-semibold text-(--link)' : 'font-medium text-muted hover:text-highlighted'"
            @click="filter = f.id"
          >
            {{ f.label }} <span class="tabular-nums">{{ sites.filter(f.has).length }}</span>
          </button>
        </div>
      </div>

      <SiteTable v-if="shown.length" :sites="shown" :overview="overview" />
      <p v-else class="flex flex-wrap items-center gap-x-3 border-y border-default px-6 py-5">
        Keine Seite passt dazu.
        <button type="button" class="link" @click="filter = 'all'; search = ''">
          Alle anzeigen
        </button>
      </p>

      <div class="flex-1 space-y-6 bg-muted px-6 pb-6 pt-3.5">
        <section v-if="clients && overview && (noAgent || outdatedAgents.length || !state!.mediaFolders.length)" aria-labelledby="next-title">
          <h2 id="next-title" class="mb-1.5">
            Noch zu tun
          </h2>
          <ul class="rows">
            <li v-if="outdatedAgents.length" class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2.5">
              <span class="min-w-0 flex-1 basis-80">{{ outdatedAgents.map(c => c.name).join(', ') }}: Der Eintrag führt zu WP-Assistent an einem anderen Ort.</span>
              <UButton to="/agenten" color="neutral" variant="outline" icon="i-lucide-plug">
                Verbindung erneuern
              </UButton>
            </li>
            <li v-if="noAgent" class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2.5">
              <span class="min-w-0 flex-1 basis-80">Noch kennt kein Agent deine Seiten.</span>
              <UButton to="/agenten" color="neutral" variant="outline" icon="i-lucide-plug">
                Agent verbinden
              </UButton>
            </li>
            <li v-if="!state!.mediaFolders.length" class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2.5">
              <span class="min-w-0 flex-1 basis-80">Damit Agenten Bilder von diesem Rechner hochladen können, gib einen Ordner frei.</span>
              <UButton to="/medien" color="neutral" variant="outline" icon="i-lucide-folder-plus">
                Ordner freigeben
              </UButton>
            </li>
          </ul>
        </section>

        <section v-if="overview?.recent.length" aria-labelledby="recent-title">
          <div class="mb-1 flex items-baseline justify-between gap-4">
            <h2 id="recent-title">
              Zuletzt ausgeführt
            </h2>
            <NuxtLink to="/protokoll" class="link">
              Protokoll öffnen
            </NuxtLink>
          </div>
          <ol class="tabular-nums">
            <li v-for="(e, i) in overview.recent" :key="i" class="grid min-h-6.75 grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-3 @2xl:grid-cols-[2.75rem_7rem_9rem_minmax(0,1fr)_auto]">
              <time :datetime="e.time" :title="formatDateTime(e.time)">{{ formatStamp(e.time) }}</time>
              <span class="hidden truncate @2xl:block">{{ e.agent }}</span>
              <span class="hidden truncate @2xl:block">{{ nameOf(e.site) }}</span>
              <code class="command truncate text-highlighted">{{ commandOf(e, true) }}</code>
              <span class="inline-flex items-center gap-1.5" :class="resultOf(e).class"><UIcon :name="resultOf(e).icon" class="size-3.75 shrink-0" />{{ resultOf(e).text }}</span>
            </li>
          </ol>
        </section>
      </div>
    </template>
  </AppPage>
</template>
