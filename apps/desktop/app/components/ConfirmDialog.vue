<script setup lang="ts">
/** Asks before something that cannot be taken back. Stays open while it works, and on failure. */
const props = defineProps<{ title: string, description: string, confirm: string, danger?: boolean, action: () => Promise<boolean> }>()
const open = defineModel<boolean>('open', { default: false })
const working = ref(false)

async function run() {
  working.value = true
  if (await props.action()) open.value = false
  working.value = false
}
</script>

<template>
  <UModal v-model:open="open" :title="title" :description="description" :dismissible="!working" :close="!working" :ui="{ title: '[overflow-wrap:anywhere]', description: '[overflow-wrap:anywhere]' }">
    <slot />
    <template v-if="$slots.body" #body>
      <slot name="body" />
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :disabled="working" @click="open = false">
          Abbrechen
        </UButton>
        <UButton :color="danger ? 'error' : 'primary'" :loading="working" @click="run">
          {{ confirm }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>
