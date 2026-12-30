<script setup lang="ts">
/** One site: what Claude may do, plugins and themes, backups, connection. */
import type { TabsItem } from '@nuxt/ui'
import type { ActionOutput } from '../../../../server/src/api'

const route = useRoute()
const router = useRouter()
const { state, sites, connections, running, refresh, checkSite, checkNewSites } = useAssistant()
const { busy, attempt, load } = useAttempt()
const toast = useToast()

const id = computed(() => String(route.params.id))
const site = computed(() => sites.value.find(s => s.id === id.value))
const connection = computed(() => connections.value[id.value])
watch(site, (s) => { if (s) void checkNewSites() }, { immediate: true })

const TABS = [
  { value: 'erweiterungen', label: 'Plugins und Themes', slot: 'extensions' as const },
  { value: 'sicherungen', label: 'Sicherungen', slot: 'backups' as const },
  { value: 'verbindung', label: 'Verbindung', slot: 'connection' as const }
] satisfies TabsItem[]
const tab = computed({
  get: () => String(route.query.bereich ?? 'erweiterungen'),
  set: bereich => void router.replace({ query: { bereich } })
})

// ------------------------------------------------------------------------------------------------------ access
const allowOpen = ref(false)
const setAccess = (access: Site['access']) => attempt('access', async () => {
  await ask('site-access', { site: id.value, access })
  await refresh()
})
/** On a live site it is asked first: Claude can do a lot there afterwards. */
const choose = (access: Site['access']) => (access === 'write' && site.value!.kind === 'live' ? (allowOpen.value = true) : void setAccess(access))

// ----------------------------------------------------------------------------------------- plugins and themes
const extensions = ref<ActionOutput<'site-extensions'> | null>(null)
const extensionsError = ref('')
let newest = 0
async function loadExtensions() {
  const mine = ++newest
  extensions.value = null
  extensionsError.value = ''
  try {
    const found = await ask('site-extensions', { site: id.value })
    if (mine === newest) extensions.value = found
  } catch (err) {
    if (mine !== newest) return
    if (err instanceof ServiceError && err.problem) connections.value[id.value] = brokenConnection(err)
    else extensionsError.value = errorText(err)
  }
}
// Only after a check that went well: with a wrong password every further try is a failed login at the hoster.
watch(() => [tab.value, !!connection.value?.check && !connection.value.loading] as const, ([now, reachable]) => {
  if (now === 'erweiterungen' && reachable && !extensions.value) void loadExtensions()
}, { immediate: true })
const STATUS: Record<string, string> = { 'active': 'aktiv', 'inactive': 'nicht aktiv', 'must-use': 'immer aktiv', 'dropin': 'Systemdatei', 'parent': 'Grundlage des aktiven Themes', 'active-network': 'aktiv' }

async function recheck() {
  await checkSite(id.value)
  if (connection.value?.check && extensions.value) await loadExtensions()
}

// --------------------------------------------------------------------------------------------------- backups
const backups = ref<Backup[] | null>(null)
const loadBackups = async () => {
  backups.value = await ask('backups', { site: id.value })
}
watch(() => running.value && tab.value === 'sicherungen', (show) => { if (show) void load(loadBackups) }, { immediate: true })
const restoring = ref<Backup | null>(null)
const restoreOpen = ref(false)
const restore = () => attempt('restore', async () => {
  try {
    await ask('backup-restore', { site: id.value, backup: restoring.value!.id })
  } finally {
    await loadBackups() // also after a failure: the state before is a new backup
  }
}, 'Die Sicherung ist zurückgespielt')

// ------------------------------------------------------------------------------------------------ connection
const wrongPassword = computed(() => connection.value?.problem === 'login' && site.value?.ssh.auth === 'password')
const otherServer = computed(() => connection.value?.problem === 'host-changed' || connection.value?.problem === 'host-unknown')

const passwordOpen = ref(false)
const password = ref('')
watch(passwordOpen, (open) => { if (!open) password.value = '' })
const savePassword = () => attempt('password', async () => {
  await ask('site-password', { site: id.value, password: password.value })
  void checkSite(id.value)
}, 'Das Passwort liegt im Schlüsselbund')

const keyOpen = ref(false)
const key = ref<ActionOutput<'key-scan'> | null>(null)
const lookAtKey = () => attempt('key', async () => {
  key.value = await ask('key-scan', { site: id.value })
  keyOpen.value = true
})
const trustKey = () => attempt('trust', async () => {
  await ask('key-trust', { site: id.value, fingerprint: key.value!.fingerprint })
  void checkSite(id.value)
}, 'Der Server ist bestätigt')

const kindOpen = ref(false)
const changeKind = () => attempt('kind', async () => {
  await ask('site-kind', { site: id.value, kind: site.value!.kind === 'live' ? 'test' : 'live' })
  await refresh()
})

const removeOpen = ref(false)
const removeBackups = ref(false)
const remove = () => attempt('remove', async () => {
  const name = site.value!.name
  await ask('site-remove', { site: id.value, backups: removeBackups.value })
  delete connections.value[id.value]
  await router.push('/')
  await refresh()
  toast.add({ title: `„${name}“ ist getrennt`, color: 'success', icon: 'i-lucide-circle-check' })
})

const details = computed(() => {
  const s = site.value!
  return [
    ['Server', `${s.ssh.user ? `${s.ssh.user}@` : ''}${s.ssh.host}${s.ssh.port ? `, Port ${s.ssh.port}` : ''}`],
    ['Anmeldung', s.ssh.auth === 'password' ? 'mit Passwort aus dem Schlüsselbund' : `mit SSH-Schlüssel${s.ssh.identityFile ? ` ${s.ssh.identityFile}` : ''}`],
    ...(s.docker ? [['Container', s.docker.container]] : []),
    ['WordPress-Ordner', s.wp.path],
    ['WP-CLI', `${s.wp.command.join(' ')}${connection.value?.check ? ` (Version ${connection.value.check.wpCli})` : ''}`]
  ] as [string, string][]
})
</script>

<template>
  <AppPage :title="site?.name ?? 'Seite'" back>
    <template v-if="site" #actions>
      <div class="flex gap-2">
        <UButton v-if="connection?.check" color="neutral" variant="outline" icon="i-lucide-external-link" @click="attempt('open', () => call('open_external', { url: connection!.check!.url }))">
          Öffnen
        </UButton>
        <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" :loading="connection?.loading" @click="recheck">
          Neu prüfen
        </UButton>
      </div>
    </template>

    <p v-if="!site">
      Diese Seite ist nicht mehr verbunden.
    </p>
    <template v-else>
      <UAlert v-if="connection?.error" color="error" variant="subtle" icon="i-lucide-unplug" title="WP-Assistent kommt gerade nicht auf diese Seite" :description="connection.error">
        <template v-if="wrongPassword || otherServer" #actions>
          <UButton v-if="wrongPassword" size="sm" @click="passwordOpen = true">
            Passwort ändern
          </UButton>
          <UButton v-else size="sm" :loading="busy === 'key'" @click="lookAtKey">
            Fingerabdruck ansehen
          </UButton>
        </template>
      </UAlert>
      <p v-else-if="connection?.check" class="flex flex-wrap gap-x-6 gap-y-1">
        <span class="selectable">{{ connection.check.url }}</span>
        <span>WordPress {{ connection.check.version }}</span>
        <span>{{ updatesText(connection.check) ?? 'Alles aktuell' }}</span>
      </p>
      <p v-else class="flex items-center gap-2 text-muted">
        <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />Verbindung wird geprüft …
      </p>

      <AccessBoard :site="site" :busy="busy === 'access'" @choose="choose" />

      <UTabs v-model="tab" :items="TABS" variant="link" color="neutral" :ui="{ trigger: 'text-base', content: 'pt-2' }">
        <template #extensions>
          <p v-if="extensionsError" class="py-3 text-error">
            {{ extensionsError }}
          </p>
          <p v-else-if="connection?.error" class="py-3 text-muted">
            Zu sehen, sobald die Verbindung wieder klappt.
          </p>
          <p v-else-if="!extensions" class="flex items-center gap-2 py-3 text-muted">
            <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />Wird geladen …
          </p>
          <template v-else>
            <p class="max-w-[65ch] py-2">
              Installieren, aktualisieren und löschen kann Claude für dich. Sag zum Beispiel: „Aktualisiere alle Plugins.“
            </p>
            <section v-for="[title, list] in [['Plugins', extensions.plugins], ['Themes', extensions.themes]] as const" :key="title" class="mt-4">
              <h2 class="text-lg">
                {{ title }}
              </h2>
              <p v-if="!list.length" class="text-muted">
                Keine
              </p>
              <ul v-else class="mt-1 divide-y divide-default border-y border-default">
                <li v-for="e in list" :key="e.name" class="flex flex-wrap items-baseline gap-x-4 py-2">
                  <span class="min-w-0 flex-1 basis-60 font-semibold text-highlighted [overflow-wrap:anywhere]">{{ e.title || e.name }}</span>
                  <span class="w-40" :class="e.status === 'inactive' ? 'text-muted' : ''">{{ STATUS[e.status] ?? e.status }}</span>
                  <span class="w-44">{{ e.version }}<template v-if="e.update">, neu: <b class="text-highlighted">{{ e.update }}</b></template></span>
                </li>
              </ul>
            </section>
          </template>
        </template>

        <template #backups>
          <p class="max-w-[65ch] py-2">
            <template v-if="site.kind === 'live'">
              Vor jeder Änderung durch Claude wird die Datenbank auf deinem Rechner gesichert. Die letzten {{ state!.keepBackups }} bleiben.
            </template>
            <template v-else>
              Testseiten werden nicht gesichert.
            </template>
            Dateien wie Bilder und Plugins sind nicht dabei.
          </p>
          <ul v-if="backups?.length" class="mt-2 divide-y divide-default border-y border-default">
            <li v-for="b in backups" :key="b.id" class="flex flex-wrap items-center gap-x-4 py-1.5">
              <time :datetime="b.createdAt" class="min-w-0 flex-1 basis-60 font-semibold text-highlighted">{{ formatDateTime(b.createdAt) }}</time>
              <span class="w-24 tabular-nums">{{ formatSize(b.bytes) }}</span>
              <UButton color="neutral" variant="ghost" icon="i-lucide-history" :aria-label="`Sicherung von ${formatDateTime(b.createdAt)} zurückspielen`" @click="restoring = b; restoreOpen = true">
                Zurückspielen
              </UButton>
            </li>
          </ul>
          <p v-else-if="backups" class="py-2 text-muted">
            Es gibt noch keine Sicherung.
          </p>
        </template>

        <template #connection>
          <dl class="mt-2 divide-y divide-default border-y border-default">
            <div v-for="[term, value] in details" :key="term" class="flex flex-wrap gap-x-4 py-2">
              <dt class="w-44">
                {{ term }}
              </dt>
              <dd class="selectable min-w-0 flex-1 basis-60 text-highlighted [overflow-wrap:anywhere]">
                {{ value }}
              </dd>
            </div>
          </dl>
          <div class="mt-5 flex flex-wrap gap-2">
            <UButton v-if="site.ssh.auth === 'password'" color="neutral" variant="outline" icon="i-lucide-key-round" @click="passwordOpen = true">
              Passwort ändern
            </UButton>
            <UButton color="neutral" variant="outline" icon="i-lucide-tag" @click="kindOpen = true">
              Als {{ site.kind === 'live' ? 'Testseite' : 'echte Seite' }} einordnen
            </UButton>
            <UButton color="error" variant="outline" icon="i-lucide-unplug" @click="removeOpen = true">
              Seite trennen
            </UButton>
          </div>
        </template>
      </UTabs>

      <ConfirmDialog
        v-model:open="allowOpen"
        title="Änderungen erlauben?"
        :description="`Claude kann dann auf „${site.name}“ alles tun, was dein SSH-Benutzer darf, auch Inhalte und Plugins löschen. Vor jeder Änderung wird die Datenbank gesichert, Dateien nicht.`"
        confirm="Änderungen erlauben"
        :action="() => setAccess('write')"
      />
      <ConfirmDialog
        v-model:open="restoreOpen"
        title="Sicherung zurückspielen?"
        :description="restoring ? `Die Datenbank von „${site.name}“ kommt auf den Stand von ${formatDateTime(restoring.createdAt)}. Alles, was seitdem dort entstanden ist, geht verloren, auch Kommentare und Bestellungen. Der jetzige Stand wird vorher gesichert.` : ''"
        confirm="Zurückspielen"
        danger
        :action="restore"
      />
      <ConfirmDialog
        v-model:open="kindOpen"
        :title="site.kind === 'live' ? 'Als Testseite einordnen?' : 'Als echte Seite einordnen?'"
        :description="site.kind === 'live' ? 'Vor Änderungen gibt es dann keine Sicherung mehr. Wähle das nur, wenn auf der Seite nichts verloren gehen kann.' : 'Vor jeder Änderung wird dann die Datenbank gesichert. Die Seite steht zuerst auf „Nur lesen“.'"
        confirm="Einordnung ändern"
        :danger="site.kind === 'live'"
        :action="changeKind"
      />
      <ConfirmDialog
        v-model:open="removeOpen"
        :title="`„${site.name}“ trennen?`"
        description="WP-Assistent vergisst den Zugang und das Passwort. An der Webseite selbst ändert sich nichts."
        confirm="Seite trennen"
        danger
        :action="remove"
      >
        <template #body>
          <UCheckbox v-model="removeBackups" label="Auch die Sicherungen auf diesem Rechner löschen" />
        </template>
      </ConfirmDialog>
      <ConfirmDialog v-model:open="passwordOpen" title="Passwort ändern" :description="`Das SSH-Passwort für „${site.name}“. Es kommt in den Schlüsselbund deines Systems.`" confirm="Speichern" :action="savePassword">
        <template #body>
          <UFormField label="Neues Passwort">
            <UInput v-model="password" type="password" autocomplete="off" class="w-full" />
          </UFormField>
        </template>
      </ConfirmDialog>
      <ConfirmDialog
        v-model:open="keyOpen"
        title="Ist das dein Server?"
        description="Der Server weist sich anders aus als beim Verbinden. Das ist normal, wenn er neu eingerichtet wurde. Es kann aber auch jemand dazwischen sitzen. Vergleiche den Fingerabdruck mit der Angabe deines Hosters."
        confirm="Ja, das ist mein Server"
        :action="trustKey"
      >
        <template #body>
          <Fingerprint v-if="key" :value="key" />
        </template>
      </ConfirmDialog>
    </template>
  </AppPage>
</template>
