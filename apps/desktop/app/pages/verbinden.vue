<script setup lang="ts">
/** Connect a site in three steps: access, confirm the server, WordPress. */
import type { ActionOutput } from '../../../server/src/api'

const { connections, refresh } = useAssistant()
const { busy, attempt } = useAttempt()
const toast = useToast()
const step = ref<'access' | 'server' | 'wordpress'>('access')
const error = ref('')

/** Like attempt(), but the message stays on the page next to the form. */
async function run(name: string, action: () => Promise<unknown>): Promise<boolean> {
  error.value = ''
  return attempt(name, async () => {
    try {
      await action()
    } catch (err) {
      error.value = errorText(err)
    }
  }).then(() => !error.value)
}

// ------------------------------------------------------------------------------------------------- 1. access
const form = reactive({ name: '', host: '', user: '', port: '', auth: 'password' as Site['ssh']['auth'], password: '', identityFile: '' })
const AUTH = [{ value: 'password', label: 'Passwort' }, { value: 'key', label: 'SSH-Schlüssel' }]
const scan = ref<ActionOutput<'connect-scan'> | null>(null)
const address = computed(() => `${form.user ? `${form.user}@` : ''}${form.host}${form.port ? `, Port ${form.port}` : ''}`)

const look = () => run('scan', async () => {
  const port = form.port.trim()
  const ssh = {
    host: form.host.trim(), auth: form.auth,
    ...(form.user.trim() ? { user: form.user.trim() } : {}),
    ...(port ? { port: Number(port) } : {}),
    ...(form.auth === 'key' && form.identityFile.trim() ? { identityFile: form.identityFile.trim() } : {})
  }
  scan.value = await ask('connect-scan', { name: form.name, ssh })
  step.value = 'server'
})
const pickKey = () => attempt('key', async () => {
  form.identityFile = await call('pick_key', { title: 'Privaten SSH-Schlüssel wählen' }) ?? form.identityFile
})

/** Back to the start: the password is forgotten until the next try. */
async function again() {
  const id = scan.value?.id
  scan.value = null
  found.value = null
  step.value = 'access'
  if (id) await ask('connect-abort', { id }).catch(() => {})
}

// ------------------------------------------------------------------------------------------------- 2. server
const found = ref<ActionOutput<'connect-login'> | null>(null)
async function login() {
  const { id, fingerprint } = scan.value!
  const ok = await run('login', async () => {
    found.value = await ask('connect-login', { id, fingerprint, ...(form.auth === 'password' ? { password: form.password } : {}) })
    // Containers are there as well: chosen for the person only when WordPress was found directly on the server
    place.picked = place.where = found.value.installations.length || !found.value.containers.length ? HOST : undefined
    take(found.value)
    step.value = 'wordpress'
  })
  if (!ok) {
    scan.value = null
    step.value = 'access'
  }
}

// ---------------------------------------------------------------------------------------------- 3. WordPress
const OTHER = 'other'
/** Not in a container; no container can have this name. */
const HOST = '/'
/** `where` is `picked` as soon as it was looked into. */
const place = reactive({ picked: undefined as string | undefined, where: undefined as string | undefined, folders: [] as string[], folder: undefined as string | undefined, other: '', command: '', noCommand: false })
const kind = ref<Site['kind']>()

function take(from: Pick<ActionOutput<'connect-look'>, 'installations' | 'wp'>) {
  place.folders = from.installations.map(i => i.path)
  place.folder = place.folders.length === 1 ? place.folders[0] : place.folders.length ? undefined : OTHER
  place.command = from.wp[0] ?? ''
  place.noCommand = !place.command
}
const docker = computed(() => (place.where && place.where !== HOST ? { command: found.value!.docker[0]!, container: place.where } : undefined))
const lookIn = (where: string) => run('look', async () => {
  place.picked = where
  place.where = undefined
  try {
    take(where === HOST ? found.value! : await ask('connect-look', { id: scan.value!.id, docker: { command: found.value!.docker[0]!, container: where } }))
    place.where = where
  } catch (err) {
    place.picked = undefined // so that it can be chosen again
    throw err
  }
})
const folder = computed(() => (place.folder === OTHER ? place.other.trim() : place.folder ?? ''))
const KINDS = [
  { value: 'test', label: 'Testseite', description: 'Es kann nichts verloren gehen. Claude darf sofort alles ändern, ohne Sicherung.' },
  { value: 'live', label: 'Echte Seite', description: 'Zuerst nur lesen. Erlaubst du Änderungen, wird vor jeder die Datenbank gesichert.' }
]

let connected = false
const finish = () => run('finish', async () => {
  const { site, check } = await ask('connect-finish', { id: scan.value!.id, kind: kind.value!, path: folder.value, command: place.command, ...(docker.value ? { docker: docker.value } : {}) })
  connected = true
  connections.value[site.id] = { loading: false, check }
  await refresh()
  toast.add({ title: `„${site.name}“ ist verbunden`, color: 'success', icon: 'i-lucide-circle-check' })
  await navigateTo(`/seiten/${site.id}`)
})

onBeforeUnmount(() => {
  if (scan.value && !connected) ask('connect-abort', { id: scan.value.id }).catch(() => {})
})
</script>

<template>
  <AppPage title="Seite verbinden" back>
    <ol class="max-w-2xl">
      <ConnectStep :number="1" title="Zugang" :state="step === 'access' ? 'now' : 'done'">
        <template #summary>
          {{ form.name }}: {{ address }}
          <UButton color="neutral" variant="link" class="ms-2 p-0" :disabled="!!busy" @click="again">
            Ändern
          </UButton>
        </template>
        <form class="space-y-5" @submit.prevent="look">
          <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="error" />
          <UFormField label="Name" description="So nennst du die Seite, auch im Gespräch mit Claude." required>
            <UInput v-model="form.name" class="w-full" placeholder="Meine Seite" autofocus required maxlength="80" />
          </UFormField>
          <div class="grid gap-x-4 gap-y-5 sm:grid-cols-[minmax(0,1fr)_7rem]">
            <UFormField label="SSH-Server" required>
              <UInput v-model="form.host" class="w-full" placeholder="ssh.example.org" required spellcheck="false" />
            </UFormField>
            <UFormField label="Port">
              <UInput v-model="form.port" class="w-full" placeholder="22" inputmode="numeric" pattern="[0-9]{1,5}" title="Eine Zahl, meistens 22" />
            </UFormField>
          </div>
          <UFormField label="Benutzer" description="Ohne Angabe gilt, was in deiner SSH-Konfiguration steht.">
            <UInput v-model="form.user" class="w-full" autocomplete="off" spellcheck="false" />
          </UFormField>
          <URadioGroup v-model="form.auth" legend="Anmeldung" :items="AUTH" orientation="horizontal" color="neutral" :ui="{ fieldset: 'gap-x-6' }" />
          <UFormField v-if="form.auth === 'password'" label="Passwort" description="Es kommt in den Schlüsselbund deines Systems. Claude sieht es nie." required>
            <UInput v-model="form.password" type="password" class="w-full" autocomplete="off" required />
          </UFormField>
          <UFormField v-else label="Schlüsseldatei" description="Leer lassen, wenn ssh deinen Schlüssel von selbst findet. Schlüssel mit Passphrase gehen über den SSH-Agenten.">
            <div class="flex gap-2">
              <UInput v-model="form.identityFile" class="w-full" placeholder="~/.ssh/id_ed25519" spellcheck="false" />
              <UButton color="neutral" variant="outline" @click="pickKey">
                Auswählen
              </UButton>
            </div>
          </UFormField>
          <UButton type="submit" size="lg" :loading="busy === 'scan'">
            Weiter
          </UButton>
        </form>
      </ConnectStep>

      <ConnectStep :number="2" title="Server bestätigen" :state="step === 'server' ? 'now' : step === 'wordpress' ? 'done' : 'later'">
        <template #summary>
          Bestätigt und angemeldet
        </template>
        <div class="space-y-4">
          <p>
            So weist sich {{ form.host }} aus. Vergleiche den Fingerabdruck mit der Angabe deines Hosters, damit dein
            Passwort nicht bei jemand anderem landet.
          </p>
          <Fingerprint v-if="scan" :value="scan" />
          <p class="text-muted">
            Bei einem eigenen Server zeigt ihn dort dieser Befehl:
            <code class="text-sm [overflow-wrap:anywhere]">ssh-keygen -lf /etc/ssh/ssh_host_{{ scan?.type.toLowerCase() }}_key.pub</code>
          </p>
          <div class="flex flex-wrap gap-2">
            <UButton size="lg" :loading="busy === 'login'" @click="login">
              Ja, das ist mein Server
            </UButton>
            <UButton size="lg" color="neutral" variant="ghost" :disabled="!!busy" @click="again">
              Abbrechen
            </UButton>
          </div>
        </div>
      </ConnectStep>

      <ConnectStep :number="3" title="WordPress" :state="step === 'wordpress' ? 'now' : 'later'" last>
        <form v-if="found" class="space-y-6" @submit.prevent="finish">
          <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="error" />

          <URadioGroup
            v-if="found.containers.length"
            :model-value="place.picked"
            legend="Wo läuft WordPress?"
            :items="[{ value: HOST, label: 'Direkt auf dem Server' }, ...found.containers.map(c => ({ value: c.name, label: `Im Container ${c.name}`, description: c.image }))]"
            :disabled="!!busy"
            color="neutral"
            @update:model-value="where => lookIn(String(where))"
          />

          <template v-if="place.where">
            <p v-if="!place.folders.length">
              WordPress wurde nicht gefunden. In welchem Ordner liegt es auf dem Server?
            </p>
            <URadioGroup
              v-else
              v-model="place.folder"
              legend="WordPress-Ordner"
              :items="[...place.folders.map(f => ({ value: f, label: f })), { value: OTHER, label: 'Ein anderer Ordner' }]"
              color="neutral"
            />
            <UFormField v-if="place.folder === OTHER" label="Ordner auf dem Server" description="Darin liegt die Datei wp-config.php." required>
              <UInput v-model="place.other" class="w-full" placeholder="/var/www/html" required spellcheck="false" />
            </UFormField>
            <UFormField
              v-if="place.noCommand"
              label="WP-CLI"
              description="Das Programm wurde nicht gefunden. Installiere es auf dem Server (wp-cli.org) oder gib an, wo es liegt."
              required
            >
              <UInput v-model="place.command" class="w-full" placeholder="/usr/local/bin/wp" required spellcheck="false" />
            </UFormField>

            <URadioGroup v-model="kind" legend="Was für eine Seite ist das?" :items="KINDS" variant="card" color="neutral" />

            <UButton type="submit" size="lg" :loading="busy === 'finish'" :disabled="!folder || !place.command || !kind">
              Seite verbinden
            </UButton>
          </template>
        </form>
      </ConnectStep>
    </ol>
  </AppPage>
</template>
