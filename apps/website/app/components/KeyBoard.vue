<script setup lang="ts">
// The same request on three sites. Each site hangs on the board as a key tag; the chosen one shows what the request
// does there. The rules are those of apps/server/src/assistant.ts: a test site is changed at once, a live site is only
// read at first, and on a live site that may be changed the database is saved before every change.
type Access = 'test' | 'read' | 'write'
type State = 'ok' | 'saved' | 'refused'

const TAGS: { value: Access, site: string, access: string }[] = [
  { value: 'test', site: 'Testseite', access: 'Änderungen erlaubt' },
  { value: 'read', site: 'Echte Seite', access: 'Nur lesen' },
  { value: 'write', site: 'Echte Seite', access: 'Änderungen erlaubt' }
]

const look = { state: 'ok' as State, title: 'Vorhandene Seiten ansehen', command: 'wp post list --post_type=page' }
const create = 'wp post create - --post_type=page --post_title="Über uns"'
const page = { state: 'ok' as State, title: 'Seite anlegen', command: create }
const picture = { state: 'ok' as State, title: 'Teamfoto hochladen, als Beitragsbild setzen', command: 'wp media import teamfoto.jpg --post_id=42 --featured_image' }
const backup = { state: 'saved' as State, title: 'Datenbank sichern', command: undefined }

const OUTCOMES: Record<Access, { reply: string, steps: { state: State, title: string, command?: string }[] }> = {
  test: {
    reply: 'Die Seite „Über uns“ ist angelegt, das Teamfoto ist ihr Beitragsbild.',
    steps: [look, page, picture]
  },
  read: {
    reply: 'Diese Seite steht auf „Nur lesen“. Ich habe nichts geändert. Änderungen kannst nur du erlauben.',
    steps: [look, { state: 'refused', title: 'Seite anlegen: abgelehnt', command: create }]
  },
  write: {
    reply: 'Die Seite „Über uns“ ist angelegt, das Teamfoto ist ihr Beitragsbild. Vor beiden Änderungen wurde die Datenbank gesichert.',
    steps: [look, backup, page, backup, picture]
  }
}

const ICONS: Record<State, string> = { ok: 'i-lucide-check', saved: 'i-lucide-database-backup', refused: 'i-lucide-lock' }

const chosen = ref<Access>('write')
const announcement = ref('')
watch(chosen, (value) => { announcement.value = `Claude antwortet: ${OUTCOMES[value].reply}` })
</script>

<template>
  <section aria-labelledby="board-title" class="board rounded-xl p-4 pb-4 sm:p-6">
    <div class="flex flex-wrap items-baseline justify-between gap-x-10 gap-y-1">
      <h2 id="board-title" class="text-2xl leading-tight sm:text-3xl">
        Derselbe Auftrag auf drei Seiten
      </h2>
      <p id="board-hint" class="text-base text-muted">
        Wähle einen Schlüsselanhänger. Vereinfachtes Beispiel.
      </p>
    </div>

    <fieldset class="rail" aria-describedby="board-hint">
      <legend class="sr-only">
        Seite und Zugriff
      </legend>
      <label v-for="tag in TAGS" :key="tag.value" class="key" :style="{ '--tag': `var(--color-tag-${tag.value})` }">
        <input v-model="chosen" type="radio" name="site" :value="tag.value" class="sr-only">
        <span class="tag">
          <span class="label">
            <span class="dot" aria-hidden="true" />
            <span class="min-w-0">
              <strong class="block font-extrabold">{{ tag.site }}</strong>
              <span class="sr-only">, </span>
              <span class="block">{{ tag.access }}</span>
            </span>
          </span>
        </span>
      </label>
    </fieldset>

    <div class="result" :style="{ '--tag': `var(--color-tag-${chosen})` }">
      <div class="flex flex-col gap-5 p-5 sm:p-6">
        <div>
          <h3 class="text-base text-muted">
            Du schreibst
          </h3>
          <p class="mt-1 text-xl font-semibold leading-snug text-highlighted">
            „Leg eine Seite ‚Über uns‘ an und nimm das Teamfoto als Beitragsbild.“
          </p>
        </div>
        <div>
          <h3 class="text-base text-muted">
            Claude antwortet
          </h3>
          <div class="mt-1 grid">
            <p v-for="tag in TAGS" :key="tag.value" class="[grid-area:1/1]" :class="tag.value !== chosen && 'invisible'">
              {{ OUTCOMES[tag.value].reply }}
            </p>
          </div>
        </div>
      </div>
      <div class="bg-(--log) p-5 text-steel-100 sm:p-6">
        <h3 class="text-base text-steel-300">
          Das passiert auf der Seite
        </h3>
        <!-- All three lie on top of each other, so that the page below does not move. -->
        <div class="mt-3 grid">
          <ol v-for="tag in TAGS" :key="tag.value" class="space-y-2.5 [grid-area:1/1]" :class="tag.value !== chosen && 'invisible'">
            <li v-for="(step, i) in OUTCOMES[tag.value].steps" :key="i" class="flex gap-3">
              <UIcon :name="ICONS[step.state]" class="mt-1 size-4.5 shrink-0" :class="{ ok: 'text-[#6fd3a0]', saved: 'text-signal-400', refused: 'text-[#ff9a8c]' }[step.state]" />
              <div class="min-w-0 leading-snug">
                <span class="font-semibold">{{ step.title }}</span>
                <code v-if="step.command" class="mt-0.5 block text-sm text-steel-300"><CommandText :text="step.command" /></code>
              </div>
            </li>
          </ol>
        </div>
      </div>
    </div>
    <p class="sr-only" role="status">
      {{ announcement }}
    </p>
  </section>
</template>

<style scoped>
.board {
  background: var(--cabinet);
}

/* The bar with the hooks */
.rail {
  position: relative;
  z-index: 1; /* the focus ring of the chosen tag lies over the result */
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.5rem;
  margin-top: 1rem;
}

.rail::before {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  height: 0.75rem;
  border-radius: 0.25rem;
  background: var(--color-steel-500);
}

.key {
  position: relative;
  display: flex;
  justify-content: center;
  padding-block: 0.375rem 1.75rem;
  cursor: pointer;
}

/* The hook goes through the hole of the tag. */
.key::after {
  content: '';
  position: absolute;
  top: 0.25rem;
  left: calc(50% - 0.1875rem);
  width: 0.375rem;
  height: 1.0625rem;
  border-radius: 0.1875rem;
  background: var(--color-steel-900);
}

.dark .key::after {
  background: var(--color-steel-100);
}

.tag {
  position: relative;
  width: 100%;
  max-width: 15rem;
  margin-top: 1.25rem;
  padding: 0.5rem;
  border-radius: 0.875rem;
  background: var(--tag);
  transform-origin: 50% -0.75rem;
  transition: translate 0.2s ease-out;
}

/* The loop with the hole */
.tag::before {
  content: '';
  position: absolute;
  top: -1.25rem;
  left: calc(50% - 1.125rem);
  width: 2.25rem;
  height: 1.25rem;
  border-radius: 1.125rem 1.125rem 0 0;
  background: radial-gradient(circle at 50% 0.8125rem, transparent 0.4375rem, var(--tag) 0.5rem);
}

/* The paper in the tag stays white in dark mode as well. */
.label {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  height: 100%;
  padding: 0.5rem 0.75rem;
  border-radius: 0.5rem;
  background: #fff;
  color: #1b2022;
  font: 500 1.125rem/1.2 var(--font-display);
}

.dot {
  width: 1rem;
  height: 1rem;
  margin-top: 0.1875rem;
  flex: none;
  border: 2px solid #4b5557;
  border-radius: 50%;
}

.key:hover .dot {
  border-color: #1b2022;
  background: var(--color-steel-200);
}

.key:has(:checked) .dot {
  border: 5px solid #1b2022;
  background: #fff;
}

/* The chosen tag is taken off the hook and lies on its result. */
.key:has(:checked) .tag {
  translate: 0 1.75rem;
}

.key:has(:focus-visible) .tag {
  outline: 3px solid var(--ui-primary);
  outline-offset: 3px;
}

.result {
  position: relative;
  display: grid;
  overflow: hidden;
  border-top: 0.75rem solid var(--tag);
  border-radius: 0.5rem;
  background: var(--paper);
}

.dark .result {
  background: var(--ui-bg);
}

@media (min-width: 64rem) {
  .result {
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  }
}

@media (max-width: 40rem) {
  .tag {
    padding: 0.3125rem;
  }

  .label {
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.5rem 0.4375rem;
    font-size: 1rem;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .key:has(:checked) .tag {
    animation: swing 0.6s ease-out;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tag {
    transition: none;
  }
}

@keyframes swing {
  20% { transform: rotate(3deg); }
  50% { transform: rotate(-2deg); }
  75% { transform: rotate(1deg); }
}
</style>
