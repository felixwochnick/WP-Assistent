<script setup lang="ts">
/** Sites as rows. In a narrow window columns are left out from the least important one on; nothing scrolls sideways. */
import type { ActionOutput } from '../../../server/src/api'

defineProps<{ sites: Site[], overview: ActionOutput<'overview'> | null }>()
const { connections } = useAssistant()

/** The whole row opens the site with the mouse; for the keyboard and for screen readers its name is the link. */
function open(event: MouseEvent, id: string) {
  const selection = window.getSelection()
  const selecting = selection?.toString() && (event.currentTarget as Node).contains(selection.anchorNode)
  if (!event.defaultPrevented && !selecting) void navigateTo(`/seiten/${id}`)
}
</script>

<template>
  <table class="w-full border-t border-default tabular-nums">
    <thead class="text-left text-xs text-muted">
      <tr class="[&>th]:h-8.5 [&>th]:border-b [&>th]:border-default [&>th]:px-3 [&>th]:font-medium [&>th]:whitespace-nowrap">
        <th scope="col" class="ps-6!">
          Seite
        </th>
        <th scope="col" class="hidden @2xl:table-cell">
          Umgebung
        </th>
        <th scope="col">
          Zugriff
        </th>
        <th scope="col">
          WordPress
        </th>
        <th scope="col" class="pe-6! @2xl:pe-3!">
          Updates
        </th>
        <th scope="col" class="hidden @min-[60rem]:table-cell">
          Letzte Sicherung
        </th>
        <th scope="col" class="hidden pe-6! @2xl:table-cell">
          Letzter Zugriff
        </th>
      </tr>
    </thead>
    <tbody>
      <tr
        v-for="site in sites"
        :key="site.id"
        class="hover:bg-muted [&>td]:h-13 [&>td]:border-b [&>td]:border-default [&>td]:px-3 [&>td]:py-1.5 [&>td]:whitespace-nowrap"
        @click="open($event, site.id)"
      >
        <td class="w-full max-w-0 ps-6! whitespace-normal!">
          <NuxtLink :to="`/seiten/${site.id}`" class="font-semibold text-highlighted underline-offset-4 [overflow-wrap:anywhere] hover:underline">
            {{ site.name }}
          </NuxtLink>
          <span class="block min-h-4.25 truncate text-xs leading-4.25 text-muted" :title="addressOf(site, connections[site.id])"><span class="@2xl:hidden">{{ site.kind === 'live' ? 'Live' : 'Test' }}<template v-if="addressOf(site, connections[site.id])">, </template></span>{{ addressOf(site, connections[site.id]) }}</span>
        </td>
        <td class="hidden @2xl:table-cell">
          <template v-if="site.kind === 'live'">
            Live
          </template>
          <span v-else class="font-semibold text-(--link)">Test</span>
        </td>
        <td>
          <AccessLabel :site="site" />
        </td>
        <template v-if="connections[site.id]?.check">
          <td>{{ connections[site.id]!.check!.version }}</td>
          <td class="pe-6! @2xl:pe-3!">
            <span v-if="updatesOf(connections[site.id]!.check!)" class="font-semibold text-highlighted">{{ updatesOf(connections[site.id]!.check!) }}</span>
            <span v-else class="text-muted">Aktuell</span>
          </td>
        </template>
        <td v-else colspan="2" class="pe-6! whitespace-normal! @2xl:pe-3!">
          <span v-if="connections[site.id]?.error" class="inline-flex items-center gap-1.75 align-middle font-semibold text-error">
            <UIcon name="i-lucide-unplug" class="size-3.5 shrink-0" />{{ PROBLEMS[connections[site.id]!.problem ?? 'lost'] }}
          </span>
          <span v-else class="inline-flex items-center gap-1.75 text-muted">
            <UIcon name="i-lucide-loader-circle" class="size-3.5 shrink-0 animate-spin" />Wird geprüft …
          </span>
        </td>
        <td class="hidden @min-[60rem]:table-cell">
          <time v-if="overview?.sites[site.id]?.backup" :datetime="overview.sites[site.id]!.backup">{{ formatShort(overview.sites[site.id]!.backup!) }}</time>
          <span v-else-if="overview" class="text-muted">Keine</span>
        </td>
        <td class="hidden pe-6! @2xl:table-cell">
          <template v-if="overview?.sites[site.id]?.last">
            <time :datetime="overview.sites[site.id]!.last!.time">{{ formatAgo(overview.sites[site.id]!.last!.time) }}</time>
            <span class="block max-w-36 truncate text-xs leading-4.25 text-muted" :title="overview.sites[site.id]!.last!.agent">{{ overview.sites[site.id]!.last!.agent }}</span>
          </template>
          <span v-else-if="overview" class="text-muted">Noch keiner</span>
        </td>
      </tr>
    </tbody>
  </table>
</template>
