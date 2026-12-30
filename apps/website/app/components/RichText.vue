<script setup lang="ts">
// Renders `code` in a text as an element, never as HTML, and keeps names with a hyphen on one line.
const props = defineProps<{ text: string }>()
const parts = computed(() => props.text.split(/(`[^`]+`|WP-Assistent|WP-CLI|Test-Seiten?|Live-Seiten?)/).filter(Boolean).map((text, i) => ({
  id: i,
  text: text.replaceAll('`', ''),
  code: text.startsWith('`'),
  name: /^(WP|Test|Live)-\w+$/.test(text)
})))
</script>

<template>
  <span><template v-for="part in parts" :key="part.id"><code v-if="part.code" class="text-[0.875em] text-highlighted"><CommandText :text="part.text" /></code><span v-else-if="part.name" class="whitespace-nowrap">{{ part.text }}</span><template v-else>{{ part.text }}</template></template></span>
</template>
