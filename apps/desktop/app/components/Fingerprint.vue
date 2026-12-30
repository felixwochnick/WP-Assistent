<script setup lang="ts">
/** The fingerprint of a server in groups of four, which are easier to compare. */
const props = defineProps<{ value: { fingerprint: string, type: string } }>()
const parts = computed(() => {
  const [method, code = ''] = props.value.fingerprint.split(':', 2)
  return { method, groups: code.match(/.{1,4}/g) ?? [] }
})
</script>

<template>
  <div class="rounded-lg bg-muted px-4 py-3">
    <p class="text-sm text-muted">
      {{ value.type }}, {{ parts.method }}
    </p>
    <code class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[0.9375rem] leading-6 text-highlighted" :aria-label="value.fingerprint">
      <span v-for="(group, i) in parts.groups" :key="i">{{ group }}</span>
    </code>
  </div>
</template>
