<script setup lang="ts">
/** Copies a text. With `label` a button with words, otherwise only its picture. */
const props = defineProps<{ value: string, label?: string }>()
const copied = ref(false)

async function copy() {
  try {
    await navigator.clipboard.writeText(props.value)
  } catch {
    // Webviews without the Clipboard API: copy through a selected text field.
    const area = document.createElement('textarea')
    area.value = props.value
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    area.remove()
  }
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}
</script>

<template>
  <UButton
    color="neutral"
    :variant="label ? 'outline' : 'ghost'"
    :size="label ? 'md' : 'sm'"
    :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
    :aria-label="label ? undefined : copied ? 'Kopiert' : 'Kopieren'"
    @click="copy"
  >
    <template v-if="label" #default>
      {{ copied ? 'Kopiert' : label }}
    </template>
  </UButton>
</template>
