<script setup lang="ts">
// Shell commands with a copy button.
const props = defineProps<{ code: string }>()
const copied = ref(false)

async function copy() {
  try {
    await navigator.clipboard.writeText(props.code)
    copied.value = true
    setTimeout(() => (copied.value = false), 2000)
  } catch {
    // No access to the clipboard: the text can still be selected.
  }
}
</script>

<template>
  <div class="band flex items-start rounded-lg">
    <!-- Long commands wrap, indented from their second line on; the original text is copied. -->
    <pre class="min-w-0 grow space-y-1.5 whitespace-pre-wrap py-4 pl-5 text-[0.8438rem] leading-relaxed"><code v-for="line in code.split('\n')" :key="line" class="block pl-6 -indent-6"><CommandText :text="line" /></code></pre>
    <button
      type="button"
      class="m-1.5 grid size-11 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-white/10 focus-visible:-outline-offset-3"
      :aria-label="copied ? 'Kopiert' : 'Befehle kopieren'"
      @click="copy"
    >
      <UIcon :name="copied ? 'i-lucide-check' : 'i-lucide-copy'" class="size-4.5" />
    </button>
  </div>
</template>
