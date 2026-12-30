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
  <div class="flex items-start rounded-md bg-(--log) text-steel-100">
    <!-- Long commands wrap; the original text is copied. -->
    <pre class="min-w-0 grow whitespace-pre-wrap py-3.5 pl-4 text-[0.9375rem] leading-relaxed"><code><CommandText :text="code" /></code></pre>
    <button
      type="button"
      class="m-1 grid size-11 shrink-0 cursor-pointer place-items-center rounded-sm text-steel-300 hover:bg-white/10 hover:text-white focus-visible:-outline-offset-3 focus-visible:outline-signal-400"
      :aria-label="copied ? 'Kopiert' : 'Befehl kopieren'"
      @click="copy"
    >
      <UIcon :name="copied ? 'i-lucide-check' : 'i-lucide-copy'" class="size-4.5" />
    </button>
  </div>
</template>
