import type { ActionOutput } from '../../../server/src/api'

export type State = ActionOutput<'state'>
export type Site = State['sites'][number]
export type SiteCheck = ActionOutput<'site-check'>
export type Backup = ActionOutput<'backups'>[number]
export type JournalEntry = ActionOutput<'journal'>[number]
export type Extension = ActionOutput<'site-extensions'>['plugins'][number]
export type ClientStatus = ActionOutput<'clients'>['clients'][number]

export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export const formatTime = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })

export const formatDateTime = (iso: string) => new Date(iso).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

/** "Heute", "Gestern" or the date */
export function formatDay(iso: string, now = new Date()): string {
  const day = new Date(iso)
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(day).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days === 0) return 'Heute'
  if (days === 1) return 'Gestern'
  return day.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', ...(day.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`
}

/** The colour and picture of a key tag, and what they mean. */
export function tagOf(site: Pick<Site, 'kind' | 'access'>): { color: string, icon: string, label: string } {
  const kind = site.kind === 'live' ? 'Echte Seite' : 'Testseite'
  if (site.access === 'read') return { color: 'var(--color-tag-read)', icon: 'i-lucide-lock', label: `${kind}, nur lesen` }
  return { color: site.kind === 'live' ? 'var(--color-tag-write)' : 'var(--color-tag-test)', icon: 'i-lucide-pencil', label: `${kind}, Änderungen erlaubt` }
}

/** Number of updates of a site, null when there are none. */
export function updatesText({ updates }: SiteCheck): string | null {
  const n = updates.core + updates.plugins + updates.themes
  return n ? count(n, 'Update', 'Updates') : null
}
