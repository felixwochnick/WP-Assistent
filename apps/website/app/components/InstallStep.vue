<script setup lang="ts">
defineProps<{ number: number, title: string }>()
</script>

<template>
  <li class="gap-6 sm:flex">
    <span class="number-tag" aria-hidden="true">{{ number }}</span>
    <div class="min-w-0 grow space-y-4 max-sm:mt-3">
      <h3 class="text-2xl font-bold leading-tight sm:pt-2.5">
        {{ title }}
      </h3>
      <slot />
    </div>
  </li>
</template>
