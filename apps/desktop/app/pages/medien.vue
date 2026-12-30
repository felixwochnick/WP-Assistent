<script setup lang="ts">
/** Folders from which Claude may upload files. */
import type { ActionOutput } from '../../../server/src/api'

const { running, refresh } = useAssistant()
const { busy, attempt } = useAttempt()
const folders = ref<ActionOutput<'folders'> | null>(null)

async function load() {
  folders.value = await ask('folders')
}
watch(running, (now) => { if (now) void attempt('load', load) }, { immediate: true })

const add = () => attempt('add', async () => {
  const folder = await call('pick_folder', { title: 'Ordner mit Bildern und anderen Medien wählen' })
  if (!folder) return
  await ask('folder-add', { folder })
  await Promise.all([load(), refresh()])
})
const remove = (folder: string) => attempt(folder, async () => {
  await ask('folder-remove', { folder })
  await Promise.all([load(), refresh()])
}, 'Der Ordner ist nicht mehr freigegeben')
</script>

<template>
  <AppPage title="Medien">
    <template #actions>
      <UButton icon="i-lucide-folder-plus" :loading="busy === 'add'" @click="add">
        Ordner freigeben
      </UButton>
    </template>

    <p class="max-w-[65ch]">
      Aus diesen Ordnern darf Claude Bilder, Videos, Musik und PDF-Dateien auf deine Seiten hochladen. An alle anderen
      Dateien auf deinem Rechner kommt es über WP-Assistent nicht.
    </p>

    <ul v-if="folders?.length" class="divide-y divide-default border-y border-default">
      <li v-for="f in folders" :key="f.folder" class="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
        <UIcon :name="f.exists ? 'i-lucide-folder' : 'i-lucide-folder-x'" class="size-6 shrink-0" />
        <div class="min-w-0 flex-1 basis-72">
          <p class="selectable font-semibold text-highlighted [overflow-wrap:anywhere]">
            {{ f.folder }}
          </p>
          <p v-if="!f.exists" class="text-warning">
            Der Ordner ist gerade nicht da. Ist das Laufwerk angeschlossen?
          </p>
          <p v-else-if="!f.files" class="text-muted">
            Keine passenden Dateien
          </p>
          <p v-else class="text-muted">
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
    <p v-else-if="folders" class="cabinet px-5 py-4">
      Noch ist kein Ordner freigegeben. Claude kann trotzdem Dateien über einen https-Link hochladen.
    </p>

    <section class="max-w-[65ch] space-y-3">
      <h2 class="text-xl">
        Gut zu wissen
      </h2>
      <p>Ein Bild, das du nur in den Chat ziehst, kommt bei WP-Assistent nicht an. Leg es in einen freigegebenen Ordner.</p>
      <p>Entsteht etwas bei einem Dienst wie Higgsfield, gibt Claude den Link weiter, und dein Rechner lädt die Datei.</p>
    </section>
  </AppPage>
</template>
