<script setup lang="ts">
/** What agents may do on a site. Only a live site that may be changed stands out. */
defineProps<{ site: Pick<Site, 'kind' | 'access'> }>()
</script>

<template>
  <span class="inline-flex items-center gap-1.75 whitespace-nowrap align-middle" :class="site.access === 'write' && site.kind === 'live' && '-ms-2 rounded-[0.3125rem] bg-(--open-soft) px-2 py-0.5 font-semibold text-(--open)'">
    <UIcon :name="site.access === 'read' ? 'i-lucide-lock' : 'i-lucide-pencil'" class="size-3.5 shrink-0" />{{ site.access === 'read' ? 'Nur lesen' : 'Änderungen erlaubt' }}
  </span>
</template>
