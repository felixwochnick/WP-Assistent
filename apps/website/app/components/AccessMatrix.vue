<script setup lang="ts">
// What an agent can do on a site. The rules are those of apps/server/src/assistant.ts and config.ts.
type Mark = 'yes' | 'no' | 'none'
const ICONS: Record<Mark, string> = { yes: 'i-lucide-check', no: 'i-lucide-ban', none: 'i-lucide-minus' }

const COLUMNS = [
  { site: 'Test', access: 'Änderungen erlaubt', icon: 'i-lucide-pencil' },
  { site: 'Live', access: 'Nur lesen', icon: 'i-lucide-lock' },
  { site: 'Live', access: 'Änderungen erlaubt', icon: 'i-lucide-pencil', open: true }
]
const ROWS: { what: string, cells: [Mark | null, string][] }[] = [
  { what: 'Gilt', cells: [[null, 'Von Anfang an'], [null, 'Von Anfang an'], [null, 'Erst nach deiner Freigabe']] },
  { what: 'Plugins, Inhalte und Einstellungen ansehen', cells: [['yes', 'Ja'], ['yes', 'Ja'], ['yes', 'Ja']] },
  { what: 'Ändern und Dateien hochladen', cells: [['yes', 'Ja'], ['no', 'Abgelehnt'], ['yes', 'Ja']] },
  { what: 'Datenbank vor jeder Änderung sichern', cells: [['none', 'Nein'], ['none', 'Entfällt'], ['yes', 'Ja, sonst keine Änderung']] },
  { what: 'Eintrag im Protokoll', cells: [['yes', 'Ja'], ['yes', 'Ja, auch Abgelehntes'], ['yes', 'Ja']] }
]
</script>

<template>
  <table class="facts matrix table-fixed" role="table">
    <caption class="sr-only">
      Was ein Agent auf einer Seite darf, je nach Umgebung und Zugriff
    </caption>
    <thead role="rowgroup">
      <tr role="row">
        <td role="cell" class="w-[35%]" />
        <th v-for="column in COLUMNS" :key="column.site + column.access" scope="col" role="columnheader">
          <span class="block text-[1.0625rem] font-semibold text-highlighted">{{ column.site }}</span>
          <span class="access" :class="column.open && 'open'"><UIcon :name="column.icon" class="size-3.5 shrink-0" />{{ column.access }}</span>
        </th>
      </tr>
    </thead>
    <tbody role="rowgroup">
      <tr v-for="row in ROWS" :key="row.what" role="row">
        <th scope="row" role="rowheader">
          {{ row.what }}
        </th>
        <td v-for="([mark, text], i) in row.cells" :key="i" role="cell">
          <span class="flex items-baseline gap-2"><UIcon v-if="mark" :name="ICONS[mark]" class="size-4 shrink-0 translate-y-0.5" :class="mark === 'none' && 'text-muted'" /><span class="min-w-0">{{ text }}</span></span>
        </td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
.access {
  display: inline-flex;
  align-items: center;
  gap: 0.4375rem;
  margin-top: 0.1875rem;
  color: #dcebed;
}

.matrix thead td {
  border-color: var(--ui-border-accented);
}

/* The same mark as in the app */
.access.open {
  margin-left: -0.4375rem;
  padding: 0.0625rem 0.5rem 0.0625rem 0.4375rem;
  border-radius: 0.3125rem;
  background: var(--color-amber-soft);
  color: var(--color-amber-ink);
  font-weight: 600;
}

/* On small screens the question stands above its three answers. */
@media (max-width: 47.99rem) {
  .matrix,
  .matrix thead,
  .matrix tbody {
    display: block;
  }

  .matrix tr {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    column-gap: 0.75rem;
    padding-block: 0.875rem;
    border-bottom: 1px solid var(--ui-border);
  }

  .matrix thead tr {
    padding-top: 0;
    border-color: var(--ui-border-accented);
  }

  .matrix th,
  .matrix td {
    padding: 0;
    border: 0;
  }

  .matrix thead td {
    display: none;
  }

  .matrix tbody th {
    grid-column: 1 / -1;
    margin-bottom: 0.375rem;
  }

  .matrix tbody td {
    font-size: 0.9375rem;
  }

  .access {
    font-size: 0.875rem;
    line-height: 1.3;
  }

  .access .iconify {
    display: none;
  }

  .access.open {
    margin-left: 0;
  }
}
</style>
