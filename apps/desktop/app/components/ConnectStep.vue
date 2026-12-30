<script setup lang="ts">
/** One step of connecting a site: its form when it is its turn, one line when it is done. */
defineProps<{ number: number, title: string, state: 'later' | 'now' | 'done', last?: boolean }>()
</script>

<template>
  <li class="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-4" :aria-current="state === 'now' ? 'step' : undefined">
    <div class="flex flex-col items-center" aria-hidden="true">
      <span
        class="grid size-7 place-items-center rounded-full text-xs font-semibold tabular-nums"
        :class="{ now: 'bg-(--button) text-white', done: 'bg-(--chosen) text-(--link)', later: 'text-muted ring ring-inset ring-accented' }[state]"
      >
        <UIcon v-if="state === 'done'" name="i-lucide-check" class="size-4" />
        <template v-else>{{ number }}</template>
      </span>
      <span v-if="!last" class="my-1.5 w-px flex-1 bg-(--ui-border-accented)" />
    </div>
    <div class="pb-7">
      <h2 class="text-[0.9375rem] leading-7" :class="state === 'later' && 'font-medium text-muted'">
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
