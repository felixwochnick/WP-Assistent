<script setup lang="ts">
/** One step of connecting a site: its form when it is its turn, one line when it is done. */
defineProps<{ number: number, title: string, state: 'later' | 'now' | 'done', last?: boolean }>()
</script>

<template>
  <li class="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-4" :aria-current="state === 'now' ? 'step' : undefined">
    <div class="flex flex-col items-center" aria-hidden="true">
      <span class="grid size-9 place-items-center rounded-lg font-display text-xl font-extrabold" :class="state === 'later' ? 'bg-elevated text-muted' : 'bg-signal-400 text-[#1b2022]'">
        <UIcon v-if="state === 'done'" name="i-lucide-check" class="size-5" />
        <template v-else>{{ number }}</template>
      </span>
      <span v-if="!last" class="w-0.5 flex-1 bg-(--ui-border)" />
    </div>
    <div class="pb-8">
      <h2 class="text-2xl leading-9" :class="state === 'later' && 'text-muted'">
        {{ title }}
      </h2>
      <p v-if="state === 'done'" class="[overflow-wrap:anywhere]">
        <slot name="summary" />
      </p>
      <div v-else-if="state === 'now'" class="mt-3">
        <slot />
      </div>
    </div>
  </li>
</template>
