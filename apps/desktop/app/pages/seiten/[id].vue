<script setup lang="ts">
/** One site: what agents may do, what they have done, plugins and themes, backups, connection. */
import type { TabsItem } from '@nuxt/ui'
import type { ActionOutput } from '../../../../server/src/api'

const route = useRoute()
const router = useRouter()
const { state, sites, connections, refresh, checkSite, checkSites } = useAssistant()
const { busy, attempt } = useAttempt()
const toast = useToast()

const id = computed(() => String(route.params.id))
const site = computed(() => sites.value.find(s => s.id === id.value))
const connection = computed(() => connections.value[id.value])
watch(site, (s) => { if (s) checkSites() }, { immediate: true })

const TABS = [
  { value: 'verlauf', label: 'Verlauf', slot: 'history' as const },
  { value: 'erweiterungen', label: 'Plugins und Themes', slot: 'extensions' as const },
  { value: 'sicherungen', label: 'Sicherungen', slot: 'backups' as const },
  { value: 'verbindung', label: 'Verbindung', slot: 'connection' as const }
] satisfies TabsItem[]
const tab = computed({
  get: () => String(route.query.bereich ?? 'verlauf'),
  set: bereich => void router.replace({ query: { bereich } })
})

// ------------------------------------------------------------------------------------------------------ access
const allowOpen = ref(false)
const setAccess = (access: Site['access']) => attempt('access', async () => {
  await ask('site-access', { site: id.value, access })
  await refresh()
})
/** On a live site it is asked first: an agent can do a lot there afterwards. */
const choose = (access: Site['access']) => (access === 'write' && site.value!.kind === 'live' ? (allowOpen.value = true) : void setAccess(access))

// ----------------------------------------------------------------------------------------- plugins and themes
const extensions = ref<ActionOutput<'site-extensions'> | null>(null)
const extensionsError = ref('')
let newest = 0
async function loadExtensions() {
  const mine = ++newest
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

// Checked again, by the person or because an agent has changed something: the list may be out of date as well.
watch(() => connection.value?.check, (now, before) => {
  if (now && before && extensions.value) void loadExtensions()
})

// --------------------------------------------------------------------------------------- history and backups
const LIMIT = 200
const { value: entries, again: loadEntries } = useLive(() => ask('journal', { limit: LIMIT, site: id.value }))
/** On their own: behind many reads they would not be among the latest entries. */
const { value: changes, again: loadChanges } = useLive(() => ask('journal', { limit: LIMIT, site: id.value, changes: true }))
const changesOnly = ref(false)
const shown = computed(() => (changesOnly.value ? changes.value : entries.value))
const { value: backups, again: loadBackups } = useLive(() => ask('backups', { site: id.value }), 8)
const restoring = ref<Backup | null>(null)
const restoreOpen = ref(false)
const backupOf = (e: JournalEntry) => backups.value?.find(b => b.id === e.backup)
/** The change that a backup was made for. */
const changeOf = (b: Backup) => changes.value?.find(e => e.backup === b.id)
function askRestore(backup: Backup) {
  restoring.value = backup
  restoreOpen.value = true
}
const restoreText = computed(() => {
  if (!restoring.value) return ''
  const change = changeOf(restoring.value)
  return `Die Datenbank von „${site.value?.name}“ kommt auf den Stand von ${formatDateTime(restoring.value.createdAt)}${change ? `, vor „${titleOf(change)}“` : ''}. Alles, was seitdem dort entstanden ist, geht verloren, auch Kommentare und Bestellungen. Der jetzige Stand wird vorher gesichert.`
})
const restore = () => attempt('restore', async () => {
  try {
    await ask('backup-restore', { site: id.value, backup: restoring.value!.id })
    void checkSite(id.value, true)
  } finally {
    // Also after a failure: the state before is a new backup. Whether this works says nothing about putting back.
    await Promise.allSettled([loadBackups(), loadEntries(), loadChanges()])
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
/** Fixed when the question opens, so that it does not turn around while it closes. */
const newKind = ref<Site['kind']>('test')
function askKind() {
  newKind.value = site.value!.kind === 'live' ? 'test' : 'live'
  kindOpen.value = true
}
const changeKind = () => attempt('kind', async () => {
  await ask('site-kind', { site: id.value, kind: newKind.value })
  await refresh()
})

const removeOpen = ref(false)
const removeBackups = ref(false)
const remove = () => attempt('remove', async () => {
  const { id: removed, name } = site.value!
  await ask('site-remove', { site: removed, backups: removeBackups.value })
  await router.push('/')
  await refresh()
  delete connections.value[removed] // only now: a site without a connection would be checked again
  toast.add({ title: `„${name}“ ist getrennt`, color: 'success', icon: 'i-lucide-circle-check' })
})

const address = computed(() => (site.value ? addressOf(site.value, connection.value) : ''))
/** null: not known yet. A fact that cannot be known without a connection is left out. */
const facts = computed(() => {
  const check = connection.value?.check
  const updates = (n: number) => (n ? count(n, 'Update', 'Updates') : 'Aktuell')
  const newest = backups.value?.[0]
  return [
    ['Umgebung', site.value!.kind === 'live' ? 'Live' : 'Test'],
    ...(connection.value?.error
      ? []
      : [
          ['WordPress', check ? `${check.version}${check.updates.core ? ', Update verfügbar' : ''}` : null],
          ['Plugins', check ? updates(check.updates.plugins) : null],
          ['Themes', check ? updates(check.updates.themes) : null]
        ]),
    ['Letzte Sicherung', newest ? formatShort(newest.createdAt) : backups.value ? 'Keine' : null]
  ] as [string, string | null][]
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
    <template v-if="site && address" #beside>
      <button v-if="connection?.check" type="button" class="link inline-flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]" @click="attempt('open', () => call('open_external', { url: connection!.check!.url }))">
        {{ address }}<UIcon name="i-lucide-external-link" class="size-3.5 shrink-0" /><span class="sr-only">im Browser öffnen</span>
      </button>
      <span v-else class="selectable text-muted">{{ address }}</span>
    </template>
    <template v-if="site" #actions>
      <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" :loading="connection?.loading" @click="checkSite(id)">
        Neu prüfen
      </UButton>
    </template>

    <p v-if="!site">
      Diese Seite ist nicht mehr verbunden.
    </p>
    <div v-else class="space-y-4.5">
      <UAlert v-if="connection?.error" color="error" variant="subtle" icon="i-lucide-unplug" title="WP-Assistent kommt gerade nicht auf diese Seite" :description="connection.error">
        <template v-if="wrongPassword || otherServer" #actions>
          <UButton v-if="wrongPassword" @click="passwordOpen = true">
            Passwort ändern
          </UButton>
          <UButton v-else :loading="busy === 'key'" @click="lookAtKey">
            Fingerabdruck ansehen
          </UButton>
        </template>
      </UAlert>

      <dl class="flex flex-wrap gap-x-11 gap-y-3">
        <div v-for="[term, value] in facts" :key="term">
          <dt class="text-xs text-muted">
            {{ term }}
          </dt>
          <dd class="text-[0.9375rem] font-semibold tabular-nums" :class="value ? 'text-highlighted' : 'text-muted'">
            {{ value ?? '…' }}
          </dd>
        </div>
      </dl>

      <AccessSwitch :site="site" :busy="busy === 'access'" @choose="choose" />

      <UTabs v-model="tab" :items="TABS" variant="link" color="primary" :ui="{ list: 'gap-6 px-0', trigger: 'px-0 data-[state=active]:text-highlighted data-[state=active]:font-semibold', content: 'pt-1.5' }">
        <template #history>
          <p v-if="entries && !entries.length" class="py-2">
            Noch hat kein Agent hier etwas gelesen oder geändert.
          </p>
          <template v-else-if="entries">
            <UCheckbox v-model="changesOnly" label="Nur Änderungen" class="mb-3 mt-1" />
            <p v-if="shown && !shown.length" class="text-muted">
              Im Protokoll steht hier noch keine Änderung.
            </p>
            <EntryList v-else-if="shown" :entries="shown" :can-restore="e => !!backupOf(e)" @restore="e => askRestore(backupOf(e)!)" />
            <p v-if="shown?.length === LIMIT" class="mt-4 text-muted">
              Das sind die letzten {{ LIMIT }} {{ changesOnly ? 'Änderungen' : 'Einträge' }}.
            </p>
          </template>
        </template>

        <template #extensions>
          <p v-if="extensionsError" class="py-2 text-error">
            {{ extensionsError }}
          </p>
          <p v-else-if="connection?.error" class="py-2 text-muted">
            Zu sehen, sobald die Verbindung wieder klappt.
          </p>
          <p v-else-if="!extensions" class="flex items-center gap-2 py-2 text-muted">
            <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />Wird geladen …
          </p>
          <template v-else>
            <section v-for="[title, list] in [['Plugins', extensions.plugins], ['Themes', extensions.themes]] as const" :key="title" class="mb-6 mt-1.5" :aria-label="title">
              <p v-if="!list.length" class="text-muted">
                Keine {{ title }}
              </p>
              <table v-else class="w-full table-fixed tabular-nums">
                <thead class="text-left text-xs text-muted">
                  <tr class="[&>th]:h-8 [&>th]:border-b [&>th]:border-default [&>th]:font-medium">
                    <th scope="col">
                      {{ title }}
                    </th>
                    <th scope="col" class="w-40">
                      Status
                    </th>
                    <th scope="col" class="w-24">
                      Version
                    </th>
                    <th scope="col" class="w-28">
                      Update
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="e in list" :key="e.name" class="[&>td]:border-b [&>td]:border-default [&>td]:py-2 [&>td]:pe-3 [&>td]:align-baseline">
                    <td class="font-semibold text-highlighted [overflow-wrap:anywhere]">
                      {{ e.title || e.name }}
                    </td>
                    <td :class="e.status === 'inactive' && 'text-muted'">
                      {{ STATUS[e.status] ?? e.status }}
                    </td>
                    <td class="[overflow-wrap:anywhere]">
                      {{ e.version }}
                    </td>
                    <td class="[overflow-wrap:anywhere]">
                      <span v-if="e.update" class="font-semibold text-highlighted">{{ e.update }}</span>
                      <span v-else class="text-muted">Aktuell</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
          </template>
        </template>

        <template #backups>
          <p class="max-w-[75ch] pb-2.5 pt-1">
            <template v-if="site.kind === 'live'">
              Vor jeder Änderung durch einen Agenten wird die Datenbank auf deinem Rechner gesichert. Die letzten {{ state!.keepBackups }} bleiben.
            </template>
            <template v-else>
              Testseiten werden nicht gesichert.
            </template>
            Dateien wie Bilder und Plugins sind nicht dabei.
          </p>
          <ul v-if="backups?.length" class="rows">
            <li v-for="b in backups" :key="b.id" class="flex flex-wrap items-center gap-x-4 py-1.5">
              <div class="min-w-0 flex-1 basis-60">
                <time :datetime="b.createdAt" class="font-semibold text-highlighted">{{ formatDateTime(b.createdAt) }}</time>
                <p v-if="changeOf(b)" class="text-muted [overflow-wrap:anywhere]">
                  Vor „{{ titleOf(changeOf(b)!) }}“<template v-if="changeOf(b)!.agent">
                    durch {{ changeOf(b)!.agent }}
                  </template>
                </p>
              </div>
              <span class="w-24 tabular-nums">{{ formatSize(b.bytes) }}</span>
              <UButton color="neutral" variant="outline" icon="i-lucide-history" :aria-label="`Sicherung von ${formatDateTime(b.createdAt)} zurückspielen`" @click="askRestore(b)">
                Zurückspielen
              </UButton>
            </li>
          </ul>
          <p v-else-if="backups" class="py-2 text-muted">
            Es gibt noch keine Sicherung.
          </p>
        </template>

        <template #connection>
          <dl class="rows mt-1.5">
            <div v-for="[term, value] in details" :key="term" class="flex flex-wrap gap-x-4 py-2">
              <dt class="w-44 text-muted">
                {{ term }}
              </dt>
              <dd class="selectable min-w-0 flex-1 basis-60 text-highlighted [overflow-wrap:anywhere]">
                {{ value }}
              </dd>
            </div>
          </dl>
          <div class="mt-4 flex flex-wrap gap-2">
            <UButton v-if="site.ssh.auth === 'password'" color="neutral" variant="outline" icon="i-lucide-key-round" @click="passwordOpen = true">
              Passwort ändern
            </UButton>
            <UButton color="neutral" variant="outline" icon="i-lucide-tag" @click="askKind">
              Als {{ site.kind === 'live' ? 'Test' : 'Live' }} einordnen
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
        :description="`Agenten können dann auf „${site.name}“ alles tun, was dein SSH-Benutzer darf, auch Inhalte und Plugins löschen. Vor jeder Änderung wird die Datenbank gesichert, Dateien nicht.`"
        confirm="Änderungen erlauben"
        :action="() => setAccess('write')"
      />
      <ConfirmDialog
        v-model:open="restoreOpen"
        title="Sicherung zurückspielen?"
        :description="restoreText"
        confirm="Zurückspielen"
        danger
        :action="restore"
      />
      <ConfirmDialog
        v-model:open="kindOpen"
        :title="newKind === 'test' ? 'Als Test einordnen?' : 'Als Live einordnen?'"
        :description="newKind === 'test' ? 'Vor Änderungen gibt es dann keine Sicherung mehr. Wähle das nur, wenn auf der Seite nichts verloren gehen kann.' : 'Vor jeder Änderung wird dann die Datenbank gesichert. Die Seite steht zuerst auf „Nur lesen“.'"
        confirm="Einordnung ändern"
        :danger="newKind === 'test'"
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
    </div>
  </AppPage>
</template>
