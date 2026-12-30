<script setup lang="ts">
/** What Claude may do on this site: two key tags, the chosen one is off its hook. */
const props = defineProps<{ site: Site, busy?: boolean }>()
const emit = defineEmits<{ choose: [access: Site['access']] }>()

const options = computed(() => (['read', 'write'] as const).map(access => ({ access, title: access === 'read' ? 'Nur lesen' : 'Änderungen erlaubt', ...tagOf({ kind: props.site.kind, access }) })))
const meaning = computed(() => {
  if (props.site.access === 'read') return 'Claude kann sich die Seite ansehen. Jede Änderung lehnt WP-Assistent ab.'
  if (props.site.kind === 'live') return 'Claude kann die Seite ändern. Vor jeder Änderung wird die Datenbank auf deinem Rechner gesichert.'
  return 'Claude kann die Seite ändern. Weil es eine Testseite ist, gibt es davor keine Sicherung.'
})

/** The radio button only moves when the change has really been made. */
function choose(event: Event, access: Site['access']) {
  event.preventDefault()
  if (access !== props.site.access && !props.busy) emit('choose', access)
}
</script>

<template>
  <section class="cabinet flex flex-wrap items-center gap-x-6 p-4 pb-3" aria-labelledby="access-title">
    <h2 id="access-title" class="mb-3 w-full text-xl leading-tight">
      Was darf Claude hier?
    </h2>
    <div role="radiogroup" aria-labelledby="access-title" class="grid min-w-0 flex-[3_1_24rem] grid-cols-2">
      <label v-for="o in options" :key="o.access" class="hook-cell cursor-pointer" :style="{ '--tag': o.color }">
        <input type="radio" name="access" class="sr-only" :value="o.access" :checked="site.access === o.access" @click="choose($event, o.access)">
        <span class="tag">
          <span class="tag-paper flex items-center gap-2 font-display text-lg font-semibold leading-tight">
            <UIcon :name="o.icon" class="size-4 shrink-0" />{{ o.title }}
          </span>
        </span>
      </label>
    </div>
    <p class="min-w-0 flex-[2_1_14rem] pb-3 text-highlighted" role="status">
      {{ meaning }}
    </p>
  </section>
</template>

<style scoped>
.hook-cell {
  padding-bottom: 1.75rem;
}

.tag {
  transition: translate 0.2s ease-out;
}

.hook-cell:has(:checked) .tag {
  translate: 0 1.125rem;
}

.hook-cell:not(:has(:checked)) .tag-paper {
  color: #4b5557;
}

.hook-cell:not(:has(:checked)):hover .tag-paper {
  color: #1b2022;
  text-decoration: underline;
  text-underline-offset: 0.2em;
}

@media (prefers-reduced-motion: reduce) {
  .tag {
    transition: none;
  }
}
</style>
