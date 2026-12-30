<script setup lang="ts">
// A section of the page: the heading on the left on wide screens, the content beside it.
defineProps<{ id: string, title: string, text?: string, paper?: boolean }>()
</script>

<template>
  <section :id="id" :aria-labelledby="`${id}-title`" class="py-14 lg:py-24" :class="paper && 'bg-(--paper)'">
    <UContainer class="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div class="self-start lg:sticky lg:top-[calc(var(--ui-header-height)+2rem)]">
        <h2 :id="`${id}-title`" class="text-4xl leading-[1.05] lg:text-5xl">
          {{ title }}
        </h2>
        <p v-if="text" class="mt-4 max-w-[60ch] text-muted">
          <RichText :text="text" />
        </p>
      </div>
      <div class="min-w-0">
        <slot />
      </div>
      <!-- Below both columns -->
      <div v-if="$slots.wide" class="min-w-0 lg:col-span-2">
        <slot name="wide" />
      </div>
    </UContainer>
  </section>
</template>
