<script setup lang="ts">
/** Every command on every site, newest first. */
const { sites } = useAssistant()
const { load } = useAttempt()
const LIMIT = 200
const site = ref('all')
const changesOnly = ref(false)
const filtered = computed(() => site.value !== 'all' || changesOnly.value)
const { value: entries, again } = useLive(() => ask('journal', { limit: LIMIT, changes: changesOnly.value, ...(site.value === 'all' ? {} : { site: site.value }) }))
watch([site, changesOnly], () => void load(again))

const nameOf = (id: string) => sites.value.find(s => s.id === id)?.name ?? id
/** Sites that are not connected any more have entries as well. */
const seen = ref(new Set<string>())
watch(entries, list => list?.forEach(e => seen.value.add(e.site)))
const choices = computed(() => [
  { value: 'all', label: 'Alle Seiten' },
  ...[...new Set([...sites.value.map(s => s.id), ...seen.value])].map(id => ({ value: id, label: nameOf(id) })).sort((a, b) => a.label.localeCompare(b.label, 'de', { numeric: true }))
])
</script>

<template>
  <AppPage title="Protokoll">
    <template #actions>
      <div v-if="entries?.length || filtered" class="flex flex-wrap items-center gap-x-5 gap-y-2">
        <UCheckbox v-model="changesOnly" label="Nur Änderungen" />
        <USelect v-model="site" :items="choices" class="w-52" aria-label="Seite" />
      </div>
    </template>

    <p v-if="entries && !entries.length && !filtered" class="max-w-[65ch]">
      Hier steht später jeder Befehl, den ein Agent auf deinen Seiten ausgeführt hat, auch jeder abgelehnte.
    </p>
    <p v-else-if="entries && !entries.length">
      Dazu gibt es keine Einträge.
    </p>
    <EntryList v-else-if="entries" :entries="entries" :name-of="nameOf">
      <template #action="{ entry }">
        <NuxtLink v-if="entry.backup" :to="`/seiten/${entry.site}?bereich=sicherungen`" class="link">
          Sicherungen
        </NuxtLink>
      </template>
    </EntryList>
    <p v-if="entries?.length === LIMIT" class="text-muted">
      Das sind die letzten {{ LIMIT }} {{ changesOnly ? 'Änderungen' : 'Einträge' }}.
    </p>
  </AppPage>
</template>
