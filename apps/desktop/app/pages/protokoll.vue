<script setup lang="ts">
/** Every command, newest first. */
const { running, sites } = useAssistant()
const { attempt } = useAttempt()
const LIMIT = 200
const entries = ref<JournalEntry[] | null>(null)
const site = ref('all')
const changesOnly = ref(false)

const load = async () => {
  entries.value = await ask('journal', { limit: LIMIT })
}
watch(running, (now) => { if (now) void attempt('load', load) }, { immediate: true })
const timer = setInterval(() => {
  if (running.value && document.visibilityState === 'visible') load().catch(() => {})
}, 5000)
onBeforeUnmount(() => clearInterval(timer))

const name = (id: string) => sites.value.find(s => s.id === id)?.name ?? id
const choices = computed(() => [{ value: 'all', label: 'Alle Seiten' }, ...[...new Set(entries.value?.map(e => e.site))].map(id => ({ value: id, label: name(id) }))])
const days = computed(() => {
  const groups = new Map<string, JournalEntry[]>()
  for (const e of entries.value ?? []) {
    if ((site.value !== 'all' && e.site !== site.value) || (changesOnly.value && e.action === 'wp_read')) continue
    const day = formatDay(e.time)
    groups.set(day, [...(groups.get(day) ?? []), e])
  }
  return [...groups]
})

const ACTIONS: Record<string, { icon: string, text: string }> = {
  wp_read: { icon: 'i-lucide-eye', text: 'Gelesen' },
  wp_write: { icon: 'i-lucide-pencil', text: 'Geändert' },
  upload_media: { icon: 'i-lucide-image-up', text: 'Hochgeladen' },
  restore: { icon: 'i-lucide-history', text: 'Zurückgespielt' }
}
const command = (e: JournalEntry) => [...(e.action.startsWith('wp_') ? ['wp'] : []), ...e.args.map(a => (/[\s"']/.test(a) ? JSON.stringify(a) : a))].join(' ')
</script>

<template>
  <AppPage title="Protokoll">
    <template #actions>
      <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
        <UCheckbox v-model="changesOnly" label="Nur Änderungen" />
        <USelect v-model="site" :items="choices" class="w-52" aria-label="Seite" />
      </div>
    </template>

    <p v-if="entries && !entries.length" class="max-w-[65ch]">
      Hier steht später jeder Befehl, den Claude auf deinen Seiten ausgeführt hat.
    </p>
    <p v-else-if="entries && !days.length">
      Dazu gibt es keine Einträge.
    </p>

    <section v-for="[day, list] in days" :key="day">
      <h2 class="text-xl">
        {{ day }}
      </h2>
      <ol class="mt-1 divide-y divide-default border-y border-default">
        <li v-for="(e, i) in list" :key="i" class="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3 py-2.5">
          <time :datetime="e.time" class="tabular-nums text-muted">{{ formatTime(e.time) }}</time>
          <div>
            <p class="flex flex-wrap items-center gap-x-1.5">
              <UIcon :name="e.ok ? ACTIONS[e.action]?.icon ?? 'i-lucide-circle' : 'i-lucide-ban'" class="size-4 shrink-0" :class="e.ok ? '' : 'text-error'" />
              <span class="font-semibold text-highlighted">{{ e.ok ? ACTIONS[e.action]?.text ?? e.action : 'Nicht ausgeführt' }}</span>
              <span>auf {{ name(e.site) }}</span>
            </p>
            <code class="mt-0.5 block text-sm text-muted"><CommandText :text="command(e)" /></code>
            <p v-if="e.error" class="selectable text-error [overflow-wrap:anywhere]">
              {{ e.error }}
            </p>
            <p v-if="e.backup" class="text-sm">
              <NuxtLink :to="`/seiten/${e.site}?bereich=sicherungen`" class="underline underline-offset-3">Sicherung vorher</NuxtLink>
            </p>
          </div>
        </li>
      </ol>
    </section>
    <p v-if="entries?.length === LIMIT" class="text-muted">
      Das sind die letzten {{ LIMIT }} Einträge.
    </p>
  </AppPage>
</template>
