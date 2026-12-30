<script setup lang="ts">
/** All sites, and what is still missing before Claude can work. */
const { sites, state, clients, claudeConnected, checkNewSites } = useAssistant()
watch(() => sites.value.length, () => void checkNewSites(), { immediate: true })
</script>

<template>
  <AppPage title="Seiten">
    <template #actions>
      <UButton v-if="sites.length" to="/verbinden" icon="i-lucide-plus">
        Seite verbinden
      </UButton>
    </template>

    <p v-if="!sites.length" class="max-w-[65ch]">
      Hier hängen später deine WordPress-Seiten. Fang mit einer Testseite an, auf der nichts verloren gehen kann. Du
      brauchst ihren SSH-Zugang.
    </p>

    <SiteCabinet />

    <section v-if="sites.length && clients && (!claudeConnected || !state!.mediaFolders.length)" aria-labelledby="next-title">
      <h2 id="next-title" class="text-xl">
        Noch zu tun
      </h2>
      <ul class="mt-2 divide-y divide-default border-y border-default">
        <li v-if="!claudeConnected" class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
          <span class="min-w-0 flex-1 basis-80">Claude kennt deine Seiten noch nicht.</span>
          <UButton to="/claude" color="neutral" variant="outline" icon="i-lucide-plug">
            Claude verbinden
          </UButton>
        </li>
        <li v-if="!state!.mediaFolders.length" class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
          <span class="min-w-0 flex-1 basis-80">Damit Claude Bilder von deinem Rechner hochladen kann, gib einen Ordner frei.</span>
          <UButton to="/medien" color="neutral" variant="outline" icon="i-lucide-folder-plus">
            Ordner freigeben
          </UButton>
        </li>
      </ul>
    </section>
  </AppPage>
</template>
