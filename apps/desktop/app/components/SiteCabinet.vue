<script setup lang="ts">
/** All sites as key tags on their hooks; the next free hook takes a new site. */
const { sites, connections } = useAssistant()
// Free hooks that complete the last row, for three and for two columns.
const free = computed(() => ({ three: (3 - (sites.value.length + 1) % 3) % 3, two: (sites.value.length + 1) % 2 }))

function line(id: string) {
  const c = connections.value[id]
  if (!c || (c.loading && !c.check)) return { icon: 'i-lucide-loader-circle', class: 'animate-spin', text: 'Wird geprüft …' }
  if (c.error) return { icon: 'i-lucide-unplug', class: 'text-[#b32d1f]', text: PROBLEMS[c.problem ?? 'lost'] }
  const updates = updatesText(c.check!)
  return updates ? { icon: 'i-lucide-arrow-up-circle', class: '', text: updates } : { icon: 'i-lucide-check', class: 'text-[#1d7648]', text: `WordPress ${c.check!.version}, aktuell` }
}
const PROBLEMS: Record<SshProblem, string> = {
  'host-unknown': 'Server nicht bestätigt', 'host-changed': 'Server hat sich geändert', 'login': 'Anmeldung abgelehnt', 'unreachable': 'Nicht erreichbar', 'lost': 'Prüfung fehlgeschlagen'
}
</script>

<template>
  <div class="cabinet @container p-4 pb-2">
    <ul class="grid grid-cols-2 @2xl:grid-cols-3">
      <li v-for="site in sites" :key="site.id" class="hook-cell">
        <NuxtLink :to="`/seiten/${site.id}`" class="tag group" :style="{ '--tag': tagOf(site).color }">
          <span class="tag-paper flex min-h-28 flex-col">
            <strong class="font-display text-xl leading-tight underline-offset-3 [overflow-wrap:anywhere] group-hover:underline">{{ site.name }}</strong>
            <span class="mt-0.5 flex items-start gap-1.5 text-sm">
              <UIcon :name="tagOf(site).icon" class="mt-0.75 size-3.5 shrink-0" />{{ tagOf(site).label }}
            </span>
            <span class="mt-auto flex items-center gap-1.5 pt-2 text-sm text-[#3f494c]">
              <UIcon :name="line(site.id).icon" class="size-3.5 shrink-0" :class="line(site.id).class" />{{ line(site.id).text }}
            </span>
          </span>
        </NuxtLink>
      </li>
      <li class="hook-cell">
        <NuxtLink to="/verbinden" class="free-hook">
          <UIcon name="i-lucide-plus" class="size-5" />
          Seite verbinden
        </NuxtLink>
      </li>
      <li v-for="i in 2" :key="i" class="hook-cell" :class="[i <= free.two ? '' : 'hidden', i <= free.three ? '@2xl:flex' : '@2xl:hidden']" aria-hidden="true" />
    </ul>
  </div>
</template>

<style scoped>
.free-hook {
  display: grid;
  place-content: center;
  place-items: center;
  gap: 0.25rem;
  width: 100%;
  min-height: 7.875rem;
  margin-top: 1.25rem;
  border: 2px dashed var(--ui-border-accented);
  border-radius: 0.875rem;
  color: var(--ui-text-highlighted);
  font-weight: 600;
}

.free-hook:hover {
  border-style: solid;
  border-color: var(--ui-text-highlighted);
}
</style>
