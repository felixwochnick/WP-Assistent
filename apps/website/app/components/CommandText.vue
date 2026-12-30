<script setup lang="ts">
// A command that wraps only between its words: "--live" never becomes "-" and "-live". A path that is too long for one
// line breaks after a slash.
const props = defineProps<{ text: string }>()
const words = computed(() => props.text.split(' ').map((word) => word.split(/(?<=\/)/)))
</script>

<template>
  <template v-for="(word, i) in words" :key="i">{{ i ? ' ' : '' }}<span class="inline-block max-w-full indent-0 [overflow-wrap:anywhere]"><template v-for="(part, p) in word" :key="p"><wbr v-if="p">{{ part }}</template></span></template>
</template>
