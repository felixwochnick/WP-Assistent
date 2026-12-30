<script setup lang="ts">
/** Start with the computer, backups, where things are stored, quit. Works while the service is down, too. */
const { server, state, running, info, refresh } = useAssistant()
const { busy, attempt } = useAttempt()

const setAutostart = (enabled: boolean) => attempt('autostart', async () => {
  await ask('autostart', { enabled })
  await refresh()
})
const keep = ref<number | null>(null)
watch(() => state.value?.keepBackups, (n) => { if (n && busy.value !== 'keep') keep.value = n }, { immediate: true })
const saveKeep = (n: number | null) => {
  if (!n || n === state.value?.keepBackups) return
  void attempt('keep', async () => {
    await ask('keep-backups', { count: n })
    await refresh()
  })
}
const places = computed(() => [
  { name: 'Einstellungen', path: state.value?.folders.config },
  { name: 'Sicherungen', path: state.value?.folders.backups },
  { name: 'Technisches Protokoll', path: info.value?.log_dir }
].filter((p): p is { name: string, path: string } => !!p.path))
</script>

<template>
  <AppPage title="Einstellungen" :needs-service="false">
    <template v-if="running && state">
      <section class="space-y-3">
        <h2>
          Start
        </h2>
        <USwitch
          v-if="state.autostart !== null"
          :model-value="state.autostart"
          :loading="busy === 'autostart'"
          label="Beim Anmelden am Computer starten"
          description="WP-Assistent startet dann ohne Fenster. Nötig ist das nicht: Agenten starten ihn auch selbst."
          @update:model-value="setAutostart"
        />
        <p v-if="state.service.background" class="max-w-[65ch] text-muted">
          Ein Agent hat WP-Assistent vor diesem Fenster gestartet. Beides arbeitet zusammen.
        </p>
      </section>

      <section class="space-y-3">
        <h2>
          Sicherungen
        </h2>
        <UFormField label="So viele Sicherungen pro Seite aufheben" description="Kommt eine neue dazu, wird die älteste gelöscht. Die Datenbank liegt komplett darin.">
          <UInputNumber v-model="keep" :min="1" :max="100" class="mt-1 w-36" @update:model-value="saveKeep" />
        </UFormField>
      </section>
    </template>
    <ServiceProblem v-else-if="server.state === 'error' || server.state === 'stopped'" />

    <section>
      <h2>
        Auf diesem Rechner
      </h2>
      <dl class="rows mt-2">
        <div v-for="p in places" :key="p.name" class="flex flex-wrap items-center gap-x-4 py-1.5">
          <dt class="w-44 text-muted">
            {{ p.name }}
          </dt>
          <dd class="flex min-w-0 flex-1 basis-72 items-center justify-between gap-2">
            <code class="command [overflow-wrap:anywhere]">{{ p.path }}</code>
            <UButton color="neutral" variant="ghost" icon="i-lucide-folder-open" :aria-label="`Ordner „${p.name}“ öffnen`" @click="attempt('open', () => call('open_folder', { path: p.path }))" />
          </dd>
        </div>
        <div v-if="info" class="flex flex-wrap items-center gap-x-4 py-2.5">
          <dt class="w-44 text-muted">
            Version
          </dt>
          <dd class="selectable">
            {{ info.version }}, Vorabversion
          </dd>
        </div>
      </dl>
      <p class="mt-3 max-w-[65ch] text-muted">
        Passwörter liegen im Schlüsselbund deines Systems, nicht in diesen Ordnern.
      </p>
    </section>

    <section class="space-y-3">
      <h2>
        Beenden
      </h2>
      <p class="max-w-[65ch]">
        {{ info?.tray === false
          ? 'Dein Desktop zeigt keine Symbole in der Leiste. Das Fenster wird deshalb beim Schließen nur verkleinert.'
          : 'Schließt du das Fenster, läuft WP-Assistent in der Leiste weiter.' }}
        Wenn du es beendest, startet ein Agent den Dienst bei Bedarf selbst. Eine laufende Änderung wird noch fertig.
      </p>
      <UButton color="neutral" variant="outline" icon="i-lucide-power" @click="attempt('quit', () => call('quit_app'))">
        WP-Assistent beenden
      </UButton>
    </section>
  </AppPage>
</template>
