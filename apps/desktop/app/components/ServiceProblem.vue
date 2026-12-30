<script setup lang="ts">
/** The local service could not start or has stopped: what happened and what to do. */
const { server, info } = useAssistant()
const { busy, attempt } = useAttempt()
const hint = computed(() => server.value.code === 'missing'
  ? 'Die Installation ist unvollständig. Installiere WP-Assistent neu.'
  : 'Starte ihn neu. Wenn der Fehler bleibt, hilft das technische Protokoll bei der Suche nach der Ursache.')
</script>

<template>
  <div class="space-y-4">
    <UAlert color="error" variant="subtle" icon="i-lucide-circle-alert" title="Der lokale Dienst läuft nicht" :description="server.message || 'Er wurde beendet.'" />
    <p>{{ hint }}</p>
    <div class="flex flex-wrap gap-2">
      <UButton icon="i-lucide-rotate-cw" :loading="busy === 'restart'" @click="attempt('restart', () => call('restart_server'))">
        Neu starten
      </UButton>
      <UButton v-if="info?.log_dir" color="neutral" variant="outline" icon="i-lucide-folder-open" @click="attempt('log', () => call('open_folder', { path: info!.log_dir! }))">
        Technisches Protokoll öffnen
      </UButton>
    </div>
  </div>
</template>
