<script setup lang="ts">
/** Text to copy: a command or, with `prose`, a sentence. */
const props = defineProps<{ value: string, prose?: boolean }>()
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
  <div class="flex items-start gap-2 rounded-md bg-elevated p-2 ps-3">
    <pre class="min-w-0 flex-1 whitespace-pre-wrap py-1 [overflow-wrap:anywhere]" :class="prose ? 'font-sans text-base' : 'text-sm'">{{ value }}</pre>
    <UButton color="neutral" variant="ghost" size="sm" :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'" :aria-label="copied ? 'Kopiert' : 'Kopieren'" @click="copy" />
  </div>
</template>
