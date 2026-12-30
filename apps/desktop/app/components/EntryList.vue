<script setup lang="ts">
/**
 * What was run, by day, newest first.
 * nameOf: with it every entry says on which site. canRestore: offers the state before a change.
 */
const props = defineProps<{ entries: JournalEntry[], nameOf?: (site: string) => string, canRestore?: (entry: JournalEntry) => boolean }>()
defineEmits<{ restore: [entry: JournalEntry] }>()

/** The key belongs to the entry, not to its place: new ones come in above while a button further down has the focus. */
const days = computed(() => {
  const groups = new Map<string, { key: string, e: JournalEntry }[]>()
  const keys = new Map<string, number>()
  for (const e of props.entries) {
    const what = [e.time, e.site, e.action, ...e.args].join(' ')
    const same = keys.get(what) ?? 0
    keys.set(what, same + 1)
    const day = formatDay(e.time)
    groups.set(day, [...(groups.get(day) ?? []), { key: `${what} ${same}`, e }])
  }
  return [...groups]
})
</script>

<template>
  <div class="space-y-5">
    <section v-for="[day, list] in days" :key="day">
      <h2 class="mb-1 text-xs text-muted">
        {{ day }}
      </h2>
      <ol class="rows">
        <li v-for="{ key, e } in list" :key="key" class="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-3 py-2.25">
          <time :datetime="e.time" class="tabular-nums text-muted">{{ formatTime(e.time) }}</time>
          <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            <div class="min-w-0 flex-1 basis-64">
              <p class="[overflow-wrap:anywhere]">
                <span class="font-semibold text-highlighted">{{ titleOf(e) }}</span><span v-if="nameOf" class="ms-3">{{ nameOf(e.site) }}</span><span v-if="e.agent" class="ms-3 text-muted">{{ e.agent }}</span>
              </p>
              <code class="command mt-0.5 block text-muted"><CommandText :text="commandOf(e)" /></code>
              <p v-if="e.error" class="selectable mt-0.5 [overflow-wrap:anywhere]" :class="e.ok ? '' : 'text-error'">
                {{ e.error }}
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span class="inline-flex items-center gap-1.5" :class="resultOf(e).class"><UIcon :name="resultOf(e).icon" class="size-3.75 shrink-0" />{{ resultOf(e).text }}</span>
              <slot name="action" :entry="e" />
              <UButton v-if="canRestore?.(e)" color="neutral" variant="outline" icon="i-lucide-history" :aria-label="`Stand davor: ${titleOf(e)}, ${formatDateTime(e.time)}`" @click="$emit('restore', e)">
                Stand davor
              </UButton>
            </div>
          </div>
        </li>
      </ol>
    </section>
  </div>
</template>
