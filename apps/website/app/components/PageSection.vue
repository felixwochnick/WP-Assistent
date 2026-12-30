<script setup lang="ts">
/**
 * A section of the page. All sections share one grid with lines at 35 % and 65 % of the width: the introduction begins at
 * the second line like the text at the top of the page.
 */
defineProps<{ id: string, title: string, text: string, ground?: 'muted' | 'band' }>()
</script>

<template>
  <section :id="id" :aria-labelledby="`${id}-title`" class="py-16 lg:py-24" :class="{ 'bg-muted': ground === 'muted', 'band': ground === 'band' }">
    <UContainer>
      <div class="grid items-baseline gap-y-4 lg:grid-cols-[13fr_7fr]">
        <h2 :id="`${id}-title`" class="lg:pr-15">
          {{ title }}
        </h2>
        <p class="max-w-[60ch]">
          <RichText :text="text" />
        </p>
      </div>
      <slot />
    </UContainer>
  </section>
</template>
