<script setup lang="ts">
/** What agents may do on this site, and what that means. */
const props = defineProps<{ site: Site, busy?: boolean }>()
const emit = defineEmits<{ choose: [access: Site['access']] }>()

const OPTIONS = [{ access: 'read', icon: 'i-lucide-lock', label: 'Nur lesen' }, { access: 'write', icon: 'i-lucide-pencil', label: 'Änderungen erlaubt' }] as const
const open = computed(() => props.site.access === 'write' && props.site.kind === 'live')
const meaning = computed(() => {
  if (props.site.access === 'read') return 'Agenten dürfen diese Seite ansehen. Jede Änderung lehnt WP-Assistent ab.'
  if (open.value) return 'Agenten dürfen diese Live-Seite ändern. Vor jeder Änderung wird die Datenbank gesichert.'
  return 'Agenten dürfen diese Testseite ändern. Eine Sicherung gibt es davor nicht.'
})

/** The radio button only moves when the change has really been made. */
function choose(event: Event, access: Site['access']) {
  event.preventDefault()
  if (access !== props.site.access && !props.busy) emit('choose', access)
}
</script>

<template>
  <section class="flex flex-wrap items-center gap-x-5 gap-y-2.5 rounded-lg px-3.5 py-3" :class="open ? 'bg-(--open-soft)' : 'bg-muted'" aria-labelledby="access-title">
    <h2 id="access-title" class="sr-only">
      Zugriff für Agenten
    </h2>
    <div role="radiogroup" aria-labelledby="access-title" class="flex shrink-0 gap-0.5 rounded-md bg-default p-0.75 ring" :class="open ? 'ring-(--open-line)' : 'ring-accented'">
      <label
        v-for="o in OPTIONS"
        :key="o.access"
        class="flex h-7.5 items-center gap-1.75 rounded-[0.25rem] px-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary"
        :class="site.access !== o.access ? 'font-medium text-muted hover:text-highlighted' : ['font-semibold', open ? 'bg-(--open) text-(--open-soft)' : 'bg-(--button) text-white']"
      >
        <input type="radio" name="access" class="sr-only" :value="o.access" :checked="site.access === o.access" @click="choose($event, o.access)">
        <UIcon :name="o.icon" class="size-3.5 shrink-0" />{{ o.label }}
      </label>
    </div>
    <p class="min-w-0 flex-1 basis-72" :class="open && 'text-highlighted'" role="status">
      {{ meaning }}
    </p>
  </section>
</template>
