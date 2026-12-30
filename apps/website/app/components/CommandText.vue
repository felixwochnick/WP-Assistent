<script setup lang="ts">
// A command that wraps only between its words: "--live" never becomes "-" and "-live". Longer words break where they must.
const props = defineProps<{ text: string }>()
const lines = computed(() => props.text.split('\n').map((line) => line.split(' ')))
</script>

<template>
  <template v-for="(words, l) in lines" :key="l">{{ l ? '\n' : '' }}<template v-for="(word, w) in words" :key="w">{{ w ? ' ' : '' }}<span class="inline-block max-w-full [overflow-wrap:anywhere]">{{ word }}</span></template></template>
</template>
