<script setup lang="ts">
/** Folders from which agents may upload files. */
import type { ActionOutput } from '../../../server/src/api'

const { running, refresh } = useAssistant()
const { busy, attempt, load } = useAttempt()
const folders = ref<ActionOutput<'folders'> | null>(null)

const look = async () => {
  folders.value = await ask('folders')
}
watch(running, (now) => { if (now) void load(look) }, { immediate: true })

const add = () => attempt('add', async () => {
  const folder = await call('pick_folder', { title: 'Ordner mit Bildern und anderen Medien wählen' })
  if (!folder) return
  await ask('folder-add', { folder })
  await Promise.all([look(), refresh()])
})
const remove = (folder: string) => attempt(folder, async () => {
  await ask('folder-remove', { folder })
  await Promise.all([look(), refresh()])
}, 'Der Ordner ist nicht mehr freigegeben')
</script>

<template>
  <AppPage title="Medien">
    <template #actions>
      <UButton icon="i-lucide-folder-plus" :loading="busy === 'add'" @click="add">
        Ordner freigeben
      </UButton>
    </template>

    <p class="-mt-2 max-w-[54rem]">
      Aus diesen Ordnern dürfen Agenten Bilder, Videos, Musik und PDF-Dateien auf deine Seiten hochladen. An andere
      Dateien auf deinem Rechner kommen sie über WP-Assistent nicht.
    </p>

    <ul v-if="folders?.length" class="rows">
      <li v-for="f in folders" :key="f.folder" class="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
        <UIcon :name="f.exists ? 'i-lucide-folder' : 'i-lucide-folder-x'" class="size-5 shrink-0 text-muted" />
        <div class="min-w-0 flex-1 basis-72">
          <p class="selectable font-semibold text-highlighted [overflow-wrap:anywhere]">
            {{ f.folder }}
          </p>
          <p v-if="!f.exists" class="text-warning">
            Der Ordner ist gerade nicht da. Ist das Laufwerk angeschlossen?
          </p>
          <p v-else-if="f.problem" class="text-warning">
            {{ f.problem }}
          </p>
          <p v-else-if="!f.files" class="text-muted">
            Keine passenden Dateien
          </p>
          <p v-else class="text-muted [overflow-wrap:anywhere]">
            {{ f.more ? `Mehr als ${f.files} Dateien` : count(f.files, 'Datei', 'Dateien') }}, zuletzt {{ f.newest.join(', ') }}
          </p>
        </div>
        <div class="flex gap-1">
          <UButton v-if="f.exists" color="neutral" variant="ghost" icon="i-lucide-folder-open" @click="attempt('open', () => call('open_folder', { path: f.folder }))">
            Öffnen
          </UButton>
          <UButton color="neutral" variant="ghost" icon="i-lucide-x" :loading="busy === f.folder" @click="remove(f.folder)">
            Freigabe beenden
          </UButton>
        </div>
      </li>
    </ul>
    <p v-else-if="folders" class="rows py-3.5">
      Noch ist kein Ordner freigegeben. Agenten können trotzdem Dateien über einen https-Link hochladen.
    </p>

    <section class="max-w-[70ch] space-y-1.5">
      <h2>Dateien aus dem Chat und aus dem Netz</h2>
      <p>Ein Bild, das du nur in den Chat ziehst, kommt bei WP-Assistent nicht an. Leg es in einen freigegebenen Ordner.</p>
      <p>Entsteht etwas bei einem Dienst wie Higgsfield, gibt der Agent den Link weiter, und dein Rechner lädt die Datei.</p>
    </section>
  </AppPage>
</template>
