<script setup lang="ts">
/** Frame of every page: title with an action and, for pages that need the service, its start and error states. */
const props = withDefaults(defineProps<{ title: string, back?: boolean, needsService?: boolean }>(), { needsService: true })
const { server, state, stateError, running } = useAssistant()
const ready = computed(() => !props.needsService || (running.value && !!state.value))
</script>

<template>
  <div class="max-w-4xl px-8 pb-12 pt-6">
    <UButton v-if="back" to="/" color="neutral" variant="link" icon="i-lucide-arrow-left" class="mb-1 px-0">
      Alle Seiten
    </UButton>
    <header class="flex min-h-10 flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <h1 class="min-w-0 text-3xl leading-tight [overflow-wrap:anywhere]">
        {{ title }}
      </h1>
      <slot v-if="ready" name="actions" />
    </header>

    <div class="mt-5 space-y-8">
      <slot v-if="ready" />
      <ServiceProblem v-else-if="server.state === 'error' || server.state === 'stopped'" />
      <UAlert v-else-if="running && stateError" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Die Einstellungen konnten nicht geladen werden" :description="stateError" />
      <p v-else class="flex items-center gap-3 py-10 text-muted">
        <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin" />
        WP-Assistent startet …
      </p>
    </div>
  </div>
</template>
