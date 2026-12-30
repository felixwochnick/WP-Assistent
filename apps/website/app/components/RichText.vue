<script setup lang="ts">
// Renders `code` in a text as an element, never as HTML.
const props = defineProps<{ text: string }>()
const parts = computed(() => props.text.split(/(`[^`]+`)/).filter(Boolean))
</script>

<template>
  <span><template v-for="(part, i) in parts" :key="i"><code v-if="part.startsWith('`')" class="rounded-sm bg-elevated px-1 py-0.5 text-[0.88em] [overflow-wrap:anywhere]">{{ part.slice(1, -1) }}</code><template v-else>{{ part }}</template></template></span>
</template>
