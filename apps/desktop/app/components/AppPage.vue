<script setup lang="ts">
/**
 * Frame of every page: title with an action and, for pages that need the service, its start and error states.
 * fill: the content uses the whole width and height and has its own margins.
 */
const props = withDefaults(defineProps<{ title: string, back?: boolean, needsService?: boolean, fill?: boolean }>(), { needsService: true })
const { server, state, stateError, running } = useAssistant()
const ready = computed(() => !props.needsService || (running.value && !!state.value))
</script>

<template>
  <div :class="fill ? 'flex min-h-full flex-col' : 'max-w-6xl pb-10'">
    <NuxtLink v-if="back" to="/" class="link ms-5 mt-4 inline-flex items-center gap-1 pe-1">
      <UIcon name="i-lucide-chevron-left" class="size-4" />Seiten
    </NuxtLink>
    <header class="flex min-h-8 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 pb-3.5" :class="back ? 'pt-2' : 'pt-4.5'">
      <div class="flex min-w-0 flex-wrap items-baseline gap-x-3.5">
        <h1 class="min-w-0 [overflow-wrap:anywhere]">
          {{ title }}
        </h1>
        <slot v-if="ready" name="beside" />
      </div>
      <slot v-if="ready" name="actions" />
    </header>

    <slot v-if="ready && fill" />
    <div v-else class="space-y-7 px-6">
      <slot v-if="ready" />
      <ServiceProblem v-else-if="server.state === 'error' || server.state === 'stopped'" />
      <UAlert v-else-if="running && stateError" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Die Einstellungen konnten nicht geladen werden" :description="stateError" />
      <p v-else class="flex items-center gap-2.5 py-8 text-muted">
        <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
        WP-Assistent startet …
      </p>
    </div>
  </div>
</template>
