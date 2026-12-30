<script setup lang="ts">
/**
 * A picture of the window, in the colours of the page. Made by apps/desktop/test/shots.mjs: 1280 × 800 at scale 2.
 * A whole window is too small to read on most screens. So only `whole` shows it completely, and only on wide screens;
 * otherwise the menu on its left (208 of 1280) is cut off, and on phones also the right part.
 * `height`: how much of the window is shown, from the top.
 */
withDefaults(defineProps<{ name: string, alt: string, whole?: boolean, height?: number }>(), { height: 800 })
const base = useRuntimeConfig().app.baseURL
</script>

<template>
  <div class="shot" :class="whole && 'whole'" :style="{ '--height': height }">
    <img
      v-for="mode in ['light', 'dark']"
      :key="mode"
      :src="`${base}fenster/${name}-${mode}.webp`"
      :alt="alt"
      width="2560"
      height="1600"
      loading="lazy"
      :class="mode === 'light' ? 'dark:hidden' : 'hidden dark:block'"
    >
  </div>
</template>

<style scoped>
.shot {
  --menu: 208;
  --width: 1072;
  overflow: hidden;
  aspect-ratio: var(--width) / var(--height);
  border-radius: 0.5625rem;
  background: var(--ui-bg);
  box-shadow: 0 0 0 1px var(--ui-border-accented);
}

.shot img {
  width: calc(100% * 1280 / var(--width));
  max-width: none;
  height: auto;
  margin-left: calc(-100% * var(--menu) / var(--width));
}

@media (max-width: 39.99rem) {
  .shot {
    --width: 460;
    aspect-ratio: 460 / 560;
  }
}

@media (min-width: 64rem) {
  .whole {
    --menu: 0;
    --width: 1280;
  }
}

/* No line around it on the deep ground */
.band .shot {
  box-shadow: none;
}
</style>
