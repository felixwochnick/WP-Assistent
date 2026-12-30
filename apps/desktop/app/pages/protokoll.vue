<script setup lang="ts">
/** Every command on every site, newest first. */
const { sites } = useAssistant()
const LIMIT = 200
const { value: entries } = useLive(() => ask('journal', { limit: LIMIT }))
const site = ref('all')
const changesOnly = ref(false)

const nameOf = (id: string) => sites.value.find(s => s.id === id)?.name ?? id
const choices = computed(() => [{ value: 'all', label: 'Alle Seiten' }, ...[...new Set(entries.value?.map(e => e.site))].map(id => ({ value: id, label: nameOf(id) })).sort((a, b) => a.label.localeCompare(b.label, 'de', { numeric: true }))])
const shown = computed(() => (entries.value ?? []).filter(e => (site.value === 'all' || e.site === site.value) && (!changesOnly.value || e.action !== 'wp_read')))
</script>

<template>
  <AppPage title="Protokoll">
    <template #actions>
      <div v-if="entries?.length" class="flex flex-wrap items-center gap-x-5 gap-y-2">
        <UCheckbox v-model="changesOnly" label="Nur Änderungen" />
        <USelect v-model="site" :items="choices" class="w-52" aria-label="Seite" />
      </div>
    </template>

    <p v-if="entries && !entries.length" class="max-w-[65ch]">
      Hier steht später jeder Befehl, den ein Agent auf deinen Seiten ausgeführt hat, auch jeder abgelehnte.
    </p>
    <p v-else-if="entries && !shown.length">
      Dazu gibt es keine Einträge.
    </p>
    <EntryList v-else :entries="shown" :name-of="nameOf">
      <template #action="{ entry }">
        <NuxtLink v-if="entry.backup" :to="`/seiten/${entry.site}?bereich=sicherungen`" class="link">
          Sicherungen
        </NuxtLink>
      </template>
    </EntryList>
    <p v-if="entries?.length === LIMIT" class="text-muted">
      Das sind die letzten {{ LIMIT }} Einträge.
    </p>
  </AppPage>
</template>
