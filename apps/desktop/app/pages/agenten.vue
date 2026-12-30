<script setup lang="ts">
/** Connect the agents on this computer. */
const { clients, running, refreshClients } = useAssistant()
const { busy, attempt } = useAttempt()
const changed = ref('')
watch(running, (now) => { if (now) void refreshClients() }, { immediate: true })

const found = computed(() => clients.value?.clients.filter(c => c.installed || c.state !== 'off') ?? [])
const others = computed(() => clients.value?.clients.filter(c => !found.value.includes(c)) ?? [])

const STATES = { connected: 'text-success', error: 'text-error', outdated: 'text-warning', other: 'text-warning', off: 'text-muted' }
function text(c: ClientStatus): string {
  if (c.state === 'error') return c.detail!
  if (c.state === 'connected') return 'Verbunden'
  if (c.state === 'outdated') return `Verbunden mit WP-Assistent an einem anderen Ort: ${c.detail}`
  if (c.state === 'other') return `Unter dem Namen „wp-assistant“ ist schon ein anderes Programm eingetragen: ${c.detail}`
  return 'Nicht verbunden'
}

const change = (c: ClientStatus, connect: boolean) => attempt(c.id, async () => {
  try {
    await ask(connect ? 'client-connect' : 'client-disconnect', { client: c.id })
    changed.value = connect ? c.id : ''
  } finally {
    await refreshClients()
  }
}, connect ? `${c.name} ist verbunden` : `${c.name} ist getrennt`)

const command = computed(() => clients.value?.stdio.map(a => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ') ?? '')
const entry = computed(() => JSON.stringify({ mcpServers: { 'wp-assistant': { command: clients.value?.stdio[0], args: clients.value?.stdio.slice(1) } } }, null, 2))
const FIRST = 'Welche WordPress-Seiten kennst du, und für welche Plugins gibt es dort Updates?'
</script>

<template>
  <AppPage title="Agenten">
    <p class="-mt-2 max-w-[54rem]">
      Verbundene Agenten starten WP-Assistent selbst, wenn sie ihn brauchen. Für alle gelten dieselben Rechte je Seite.
    </p>

    <template v-if="clients">
      <section aria-labelledby="found-title">
        <h2 id="found-title" class="mb-2">
          Auf diesem Rechner gefunden
        </h2>
        <p v-if="!found.length" class="rows py-3 text-muted">
          Keiner der unterstützten Agenten. Installiere einen davon, oder trage WP-Assistent bei deinem Agenten von Hand ein.
        </p>
        <ul v-else class="rows">
          <li v-for="c in found" :key="c.id" class="flex min-h-13 flex-wrap items-center gap-x-4 gap-y-1.5 py-1.75">
            <div class="min-w-0 basis-60">
              <h3 class="font-semibold">
                {{ c.name }}
              </h3>
              <p class="text-xs leading-4.25 text-muted">
                {{ c.uses }}
              </p>
            </div>
            <div class="min-w-0 flex-1 basis-52">
              <p class="flex items-start gap-1.5" :class="STATES[c.state]">
                <UIcon v-if="c.state === 'connected'" name="i-lucide-check" class="mt-0.5 size-4 shrink-0" />
                <span class="selectable [overflow-wrap:anywhere]">{{ text(c) }}</span>
              </p>
              <p v-if="changed === c.id && c.state === 'connected'">
                {{ c.next }}
              </p>
            </div>
            <UButton v-if="c.state === 'connected'" color="neutral" variant="ghost" :loading="busy === c.id" :aria-label="`${c.name} trennen`" @click="change(c, false)">
              Trennen
            </UButton>
            <UButton v-else-if="c.state !== 'error'" :loading="busy === c.id" :aria-label="`${c.name} ${{ off: 'verbinden', outdated: 'erneuern', other: 'ersetzen' }[c.state]}`" @click="change(c, true)">
              {{ { off: 'Verbinden', outdated: 'Erneuern', other: 'Ersetzen' }[c.state] }}
            </UButton>
          </li>
        </ul>
      </section>

      <section aria-labelledby="others-title">
        <h2 id="others-title" class="mb-2">
          Weitere Agenten
        </h2>
        <ul class="rows">
          <li v-if="others.length" class="flex min-h-10.5 flex-wrap items-center gap-x-4 gap-y-1 py-1.75">
            <span class="min-w-0 basis-60 font-semibold text-highlighted">{{ others.map(c => c.name).join(', ') }}</span>
            <span class="min-w-0 flex-1 basis-52 text-muted">Auf diesem Rechner nicht gefunden</span>
          </li>
          <li class="flex min-h-10.5 flex-wrap items-center gap-x-4 gap-y-1.5 py-1.75">
            <span class="min-w-0 basis-60 font-semibold text-highlighted">Anderer Agent mit MCP</span>
            <code class="command min-w-0 flex-1 basis-52 [overflow-wrap:anywhere]">{{ command }}</code>
            <CopyButton :value="entry" label="Eintrag kopieren" />
          </li>
        </ul>
      </section>

      <section v-if="found.some(c => c.state === 'connected')" aria-labelledby="first-title">
        <h2 id="first-title" class="mb-2">
          Zum Testen
        </h2>
        <div class="rows flex items-center gap-4 py-1.75">
          <p class="selectable min-w-0 flex-1">
            „{{ FIRST }}“
          </p>
          <CopyButton :value="FIRST" label="Frage kopieren" />
        </div>
      </section>

      <div class="space-y-2">
        <div v-if="found.some(c => c.id === 'codex')" class="hint">
          <UIcon name="i-lucide-info" class="size-4.25" />
          <p>In ChatGPT funktioniert die Verbindung unter „Work“ und in Codex. Im einfachen Chat zeigt ChatGPT lokale Werkzeuge bisher nicht an.</p>
        </div>
        <div class="hint">
          <UIcon name="i-lucide-shield-alert" class="size-4.25" />
          <p>
            Manche Agenten können selbst Befehle auf diesem Rechner ausführen. Erlaube ihnen <code class="command">wp-assistant</code>
            dort nicht dauerhaft: Damit könnten sie die Rechte einer Seite umgehen.
          </p>
        </div>
      </div>
    </template>
  </AppPage>
</template>
