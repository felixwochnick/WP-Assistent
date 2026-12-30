<script setup lang="ts">
/** Connect Claude Desktop and Claude Code. */
const { clients, running, claudeConnected, refreshClients } = useAssistant()
const { busy, attempt } = useAttempt()
const changed = ref('')
watch(running, (now) => { if (now) void refreshClients() }, { immediate: true })

const NEXT: Record<ClientStatus['id'], string> = {
  'claude-desktop': 'Beende Claude Desktop ganz und starte es neu. Danach kennt es deine Seiten.',
  'claude-code': 'Gilt ab der nächsten Sitzung von Claude Code.'
}

function text(c: ClientStatus): string {
  if (c.state === 'error') return c.detail!
  if (!c.installed && c.state === 'off') return 'Auf diesem Computer nicht gefunden'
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

const config = computed(() => JSON.stringify({ mcpServers: { 'wp-assistant': { command: clients.value?.stdio[0], args: clients.value?.stdio.slice(1) } } }, null, 2))
</script>

<template>
  <AppPage title="Claude verbinden">
    <p class="max-w-[65ch]">
      Claude startet WP-Assistent danach selbst, wenn es ihn braucht. Dieses Fenster muss dafür nicht offen sein.
    </p>

    <template v-if="clients">
      <ul class="divide-y divide-default border-y border-default">
        <li v-for="c in clients.clients" :key="c.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
          <UIcon :name="c.id === 'claude-code' ? 'i-lucide-square-terminal' : 'i-lucide-message-circle'" class="size-6 shrink-0" />
          <div class="min-w-0 flex-1 basis-72">
            <h2 class="text-xl leading-tight">
              {{ c.name }}
            </h2>
            <p class="flex items-start gap-1.5" :class="{ connected: 'text-success', error: 'text-error', outdated: 'text-warning', other: 'text-warning', off: 'text-muted' }[c.state]">
              <UIcon v-if="c.state === 'connected'" name="i-lucide-check" class="mt-1 size-4 shrink-0" />
              <span class="selectable [overflow-wrap:anywhere]">{{ text(c) }}</span>
            </p>
            <p v-if="changed === c.id" class="mt-1">
              {{ NEXT[c.id] }}
            </p>
          </div>
          <UButton v-if="c.state === 'connected'" color="neutral" variant="ghost" :loading="busy === c.id" @click="change(c, false)">
            Trennen
          </UButton>
          <UButton v-else-if="c.installed && c.state !== 'error'" icon="i-lucide-plug" :loading="busy === c.id" @click="change(c, true)">
            {{ { off: 'Verbinden', outdated: 'Erneuern', other: 'Ersetzen' }[c.state] }}
          </UButton>
        </li>
      </ul>

      <section v-if="claudeConnected" class="max-w-[65ch] space-y-3">
        <h2 class="text-xl">
          Zum Ausprobieren
        </h2>
        <CopyField prose value="Welche WordPress-Seiten kennst du? Sieh nach, welche Plugins dort Updates haben." />
        <CopyField prose value="Leg auf der Testseite eine Seite ‚Über uns‘ an und nimm das Teamfoto als Beitragsbild." />
      </section>

      <section class="max-w-[65ch] space-y-3">
        <h2 class="text-xl">
          Wenn du Claude Code benutzt
        </h2>
        <p>
          Claude Code kann je nach deinen Einstellungen selbst Befehle auf diesem Rechner ausführen, also auch die von
          WP-Assistent. Erlaube ihm Befehle mit <code class="text-[0.9em]">wp-assistant</code> nicht dauerhaft, sonst kann es
          eine echte Seite selbst freigeben.
        </p>
      </section>

      <UCollapsible class="max-w-[65ch]">
        <UButton color="neutral" variant="link" class="px-0" trailing-icon="i-lucide-chevron-down">
          Von Hand eintragen
        </UButton>
        <template #content>
          <p class="mb-3 mt-1">
            Dieser Eintrag gehört in <code class="text-[0.9em]">claude_desktop_config.json</code>:
          </p>
          <CopyField :value="config" />
        </template>
      </UCollapsible>
    </template>
  </AppPage>
</template>
