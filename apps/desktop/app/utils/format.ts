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

/** "Mi., 30. Dezember um 14:02:09": agents make several backups in one minute. */
export function formatDateTime(iso: string, now = new Date()): string {
  const day = new Date(iso)
  return day.toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'long', ...(day.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }), hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

/** Full days between two times, by the calendar */
const daysAgo = (iso: string, now: Date) => Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000)

/** "Heute", "Gestern" or the date */
export function formatDay(iso: string, now = new Date()): string {
  const day = new Date(iso)
  const days = daysAgo(iso, now)
  if (days === 0) return 'Heute'
  if (days === 1) return 'Gestern'
  return day.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', ...(day.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}

/** "Heute, 14:02", "Gestern, 18:31", "28.12., 09:12", "28.12.2025" */
export function formatShort(iso: string, now = new Date()): string {
  const day = new Date(iso)
  const days = daysAgo(iso, now)
  if (days === 0 || days === 1) return `${days ? 'Gestern' : 'Heute'}, ${formatTime(iso)}`
  if (day.getFullYear() !== now.getFullYear() && days > 180) return day.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
  return `${day.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}, ${formatTime(iso)}`
}

/** The time today, otherwise the day: "14:02", "28.12." */
export const formatStamp = (iso: string, now = new Date()) => (daysAgo(iso, now) === 0 ? formatTime(iso) : new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }))

/** "Gerade eben", "Vor 6 Minuten", "Heute, 11:47", "Gestern", "Vor 3 Tagen" or the date */
export function formatAgo(iso: string, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000)
  const days = daysAgo(iso, now)
  if (minutes < 1) return 'Gerade eben'
  if (minutes < 60) return `Vor ${count(minutes, 'Minute', 'Minuten')}`
  if (days === 0) return `Heute, ${formatTime(iso)}`
  if (days === 1) return 'Gestern'
  if (days < 31) return `Vor ${days} Tagen`
  return new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`
}

/** Number of updates of a site */
export const updatesOf = ({ updates }: SiteCheck) => updates.core + updates.plugins + updates.themes

/** Address of a site as people read it; the name of its server as long as it could not be asked. */
export function addressOf(site: Site, connection?: Connection): string {
  if (connection?.check) return connection.check.url.replace(/^https?:\/\//, '').replace(/\/$/, '')
  return connection?.error ? site.ssh.host : ''
}

export const PROBLEMS: Record<SshProblem, string> = {
  'host-unknown': 'Server nicht bestätigt', 'host-changed': 'Server hat sich geändert', 'login': 'Anmeldung abgelehnt', 'unreachable': 'Nicht erreichbar', 'lost': 'Prüfung fehlgeschlagen'
}
