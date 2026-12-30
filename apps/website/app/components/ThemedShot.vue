<script setup lang="ts">
/** A picture of the window, in the colours of the page. Made by apps/desktop/test/shots.mjs. */
defineProps<{ name: string, alt: string }>()
const base = useRuntimeConfig().app.baseURL
</script>

<template>
  <figure>
    <img
      v-for="mode in ['light', 'dark']"
      :key="mode"
      :src="`${base}fenster/${name}-${mode}.webp`"
      :alt="alt"
      width="1040"
      height="640"
      loading="lazy"
      class="w-full rounded-lg border border-default"
      :class="mode === 'light' ? 'dark:hidden' : 'hidden dark:block'"
    >
  </figure>
</template>
