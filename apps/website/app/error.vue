<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()
const missing = computed(() => props.error.statusCode === 404)
useHead({ title: () => (missing.value ? 'Seite nicht gefunden' : 'Fehler') })
</script>

<template>
  <UApp>
    <UContainer as="main" class="py-24">
      <h1 class="text-5xl leading-none">
        {{ missing ? 'Diese Adresse gibt es hier nicht' : 'Die Seite lässt sich nicht anzeigen' }}
      </h1>
      <p class="mt-6">
        <NuxtLink to="/" class="link" @click="clearError()">Zur Startseite von WP-Assistent</NuxtLink>
      </p>
    </UContainer>
  </UApp>
</template>
