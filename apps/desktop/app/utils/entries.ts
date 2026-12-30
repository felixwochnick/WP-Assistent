/** Entries of the log in words. */

/** The first word after `wp`: one of them, several of them */
const THINGS: Record<string, [string, string]> = {
  plugin: ['Plugin', 'Plugins'], theme: ['Theme', 'Themes'], core: ['WordPress', 'WordPress'], language: ['Sprachpaket', 'Sprachpakete'],
  post: ['Inhalt', 'Inhalte'], media: ['Mediendatei', 'Medien'], comment: ['Kommentar', 'Kommentare'], term: ['Kategorie', 'Kategorien'], menu: ['Menü', 'Menüs'], widget: ['Widget', 'Widgets'], sidebar: ['Widget-Bereich', 'Widget-Bereiche'],
  option: ['Einstellung', 'Einstellungen'], user: ['Benutzer', 'Benutzer'], role: ['Rolle', 'Rollen'], cap: ['Rechte', 'Rechte'],
  db: ['Datenbank', 'Datenbank'], cache: ['Cache', 'Cache'], transient: ['Cache', 'Cache'], rewrite: ['Permalinks', 'Permalinks'], cron: ['Geplante Aufgabe', 'Geplante Aufgaben'], config: ['Konfiguration', 'Konfiguration']
}

/** The second word. "update" of something else than these is a change. */
const DEEDS: Record<string, string> = { install: 'installieren', activate: 'aktivieren', deactivate: 'deaktivieren', create: 'anlegen', delete: 'löschen', uninstall: 'löschen', generate: 'anlegen', import: 'importieren', flush: 'leeren' }
const UPDATED = new Set(['plugin', 'theme', 'core', 'language'])

/** What was asked for, for example "Plugin aktualisieren". The command itself always stands next to it. */
export function titleOf(e: Pick<JournalEntry, 'action' | 'args'>): string {
  if (e.action === 'upload_media') return 'Datei hochladen'
  if (e.action === 'restore') return 'Sicherung zurückspielen'
  const [thing = '', deed = '', ...names] = e.args.filter(a => !a.startsWith('-'))
  const [one, many] = THINGS[thing] ?? []
  if (e.action === 'wp_read') return many ? `${many} ansehen` : 'Ansehen'
  if (thing === 'search-replace') return 'Suchen und ersetzen'
  if (thing.startsWith('eval')) return 'PHP ausführen'
  if (!one) return 'Ändern'
  const several = names.length > 1 && (deed in DEEDS || UPDATED.has(thing))
  const verb = deed === 'update' && UPDATED.has(thing) ? 'aktualisieren' : thing === 'rewrite' ? 'ändern' : DEEDS[deed] ?? 'ändern'
  return `${several || e.args.includes('--all') ? many : one} ${verb}`
}

/** short: a file that was uploaded without its folder */
export const commandOf = (e: Pick<JournalEntry, 'action' | 'args'>, short = false) => [...(e.action.startsWith('wp_') ? ['wp'] : []), ...(short && e.action === 'upload_media' ? [e.args[0]!.replace(/^.*\/(?=[^/])/, ''), ...e.args.slice(1)] : e.args).map(a => (/[\s"']/.test(a) ? JSON.stringify(a) : a))].join(' ')

/** What became of it */
export function resultOf(e: Pick<JournalEntry, 'ok' | 'refused' | 'backup' | 'action'>): { icon: string, class: string, text: string } {
  if (e.ok) return { icon: 'i-lucide-check', class: 'text-success', text: e.backup && e.action !== 'restore' ? 'Gesichert, ausgeführt' : 'Ausgeführt' }
  return e.refused ? { icon: 'i-lucide-ban', class: 'text-error', text: 'Abgelehnt' } : { icon: 'i-lucide-circle-alert', class: 'text-error', text: 'Fehlgeschlagen' }
}
