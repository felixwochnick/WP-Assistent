<script setup lang="ts">
/** Statements with their explanation, one per row: the statement up to the first line of the grid, the text behind it. */
defineProps<{ rows: { title: string, text: string }[] }>()
</script>

<template>
  <dl class="border-t border-accented">
    <div v-for="row in rows" :key="row.title" class="grid gap-y-1.5 border-b border-default py-5 lg:grid-cols-[7fr_13fr]">
      <dt class="text-[1.0625rem] font-semibold text-highlighted lg:pr-15">
        {{ row.title }}
      </dt>
      <dd class="max-w-[72ch]">
        <RichText :text="row.text" />
      </dd>
    </div>
  </dl>
</template>
