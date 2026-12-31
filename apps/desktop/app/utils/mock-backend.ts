/**
 * Simulated backend for `nuxt dev` in a browser and for the tests of the window (never used inside the app).
 * Scenario in the address: ?scenario=ready (default) | fresh (nothing set up) | error | starting | no-tray (Linux desktop
 * without tray icons) | background (an agent started the service) | no-ai (no agent is
 * installed) | moved (entries that lead somewhere else)
 *
 * Connecting: the server "aus.example.org" cannot be reached, the password "falsch" is refused, "docker.example.org" has
 * WordPress in a container, "beides.example.org" has one in a container and one directly, "leer.example.org" has none that
 * can be found.
 */
import { version } from '../../package.json'
import type { ActionInput, ActionName, ActionOutput } from '../../../server/src/api'

type Mock = { [K in ActionName]: (input: ActionInput<K>) => ActionOutput<K> | Promise<ActionOutput<K>> }

const scenario = new URLSearchParams(window.location.search).get('scenario') ?? 'ready'
const fresh = scenario === 'fresh' || scenario === 'no-ai'
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

const server: ServerStatus = scenario === 'error'
  ? { state: 'error', url: null, code: 'crashed', message: 'Der Dienst wurde unerwartet beendet (Code 1).' }
  : { state: scenario === 'starting' ? 'starting' : 'running', url: 'http://127.0.0.1:40123', code: null, message: null }
const info: AppInfo = { version, log_dir: '/home/eva/.local/share/io.github.felixwochnick.wp-assistant/logs', tray: scenario !== 'no-tray' }

const site = (id: string, name: string, kind: Site['kind'], access: Site['access'], more: Partial<Site> = {}): Site => ({
  id, name, kind, access, ssh: { host: 'ssh.example.org', user: 'web123', auth: 'password' }, wp: { path: `/homepages/12/htdocs/${id}`, command: ['/usr/bin/wp'] }, ...more
})
const own: Partial<Site> = { ssh: { host: 'mein-server', user: 'admin', auth: 'key' }, wp: { path: '/var/www/html', command: ['/usr/local/bin/wp'] }, docker: { command: '/usr/bin/docker', container: 'wordpress', user: 'www-data' } }

const state: State = {
  version,
  sites: fresh
    ? []
    : [
        site('relaunch', 'Relaunch Seeblick', 'test', 'write', own),
        site('hotel', 'Hotel Seeblick', 'live', 'write'),
        site('blumenladen', 'Blumenladen am Markt', 'live', 'read'),
        site('verein', 'Turnverein Nord', 'live', 'write'),
        site('praxis', 'Praxis Lindner', 'live', 'read', { ssh: { host: 'ssh.praxis-lindner.example', port: 2222, user: 'eva', auth: 'password' } }),
        site('kanzlei', 'Kanzlei Weber', 'live', 'read'),
        site('baeckerei', 'Bäckerei Sommer', 'live', 'read'),
        site('werkstatt', 'Theme-Werkstatt', 'test', 'write', own),
        site('weingut', 'Weingut Hahn', 'live', 'read')
      ],
  mediaFolders: fresh ? [] : ['/home/eva/Bilder/Webseite', '/media/usb/Fotos'],
  keepBackups: 10,
  autostart: !fresh,
  service: { running: true, background: scenario === 'background' },
  folders: { config: '/home/eva/.config/wp-assistant', backups: '/home/eva/.local/share/wp-assistant/backups' }
}

const check = (url: string, title: string, [core, plugins, themes] = [0, 0, 0], v = '7.2'): SiteCheck => ({ version: v, wpCli: '2.13.0', url, title, updates: { core, plugins, themes } })
const checks: Record<string, SiteCheck> = {
  relaunch: check('http://seeblick.test', 'Relaunch'),
  hotel: check('https://hotel-seeblick.example', 'Hotel Seeblick', [0, 1, 0]),
  blumenladen: check('https://blumen-markt.example', 'Blumenladen am Markt', [0, 3, 0]),
  verein: check('https://tv-nord.example', 'TV Nord 1891', [0, 1, 0]),
  kanzlei: check('https://kanzlei-weber.example', 'Kanzlei Weber', [1, 4, 1], '7.1.3'),
  baeckerei: check('https://baeckerei-sommer.example', 'Bäckerei Sommer'),
  werkstatt: check('http://werkstatt.test', 'Werkstatt', [0, 1, 1]),
  weingut: check('https://weingut-hahn.example', 'Weingut Hahn')
}

const HOUR = 60
const DAY = 24 * HOUR
const backup = (site: string, minutes: number, bytes = 4_812_345): Backup => ({ id: `${site}-${minutes}`, site, createdAt: ago(minutes), bytes })
const backups: Record<string, Backup[]> = {
  hotel: [backup('hotel', 6, 9_412_345), backup('hotel', 10, 9_410_112), backup('hotel', 27, 9_398_772), backup('hotel', DAY + 40, 9_377_120)],
  verein: [backup('verein', DAY - 3 * HOUR), backup('verein', DAY - 3 * HOUR + 1), backup('verein', 8 * DAY), backup('verein', 20 * DAY)],
  blumenladen: [backup('blumenladen', 8 * DAY - 2 * HOUR)],
  kanzlei: [backup('kanzlei', 27 * DAY)],
  praxis: [backup('praxis', 11 * DAY)],
  baeckerei: [backup('baeckerei', 2 * DAY + 5 * HOUR)],
  weingut: [backup('weingut', 3 * DAY + 4 * HOUR)]
}

/** `backup`: minutes since it was made; it may have been deleted since then. */
const ran = (minutes: number, site: string, agent: string | undefined, action: string, args: string[], more: Partial<Omit<JournalEntry, 'backup'>> & { backup?: number } = {}): JournalEntry => {
  const { backup, ...rest } = more
  return { time: ago(minutes), site, ...(agent ? { agent } : {}), action, args, ok: true, ms: 1800, ...rest, ...(backup === undefined ? {} : { backup: `${site}-${backup}` }) }
}
const journal: JournalEntry[] = fresh
  ? []
  : [
      ran(6, 'hotel', 'Claude Code', 'wp_write', ['plugin', 'update', 'contact-form-7'], { backup: 6 }),
      ran(10, 'hotel', 'Claude Code', 'wp_write', ['post', 'update', '214', '-', '--post_status=publish'], { backup: 10 }),
      ran(27, 'hotel', 'Codex', 'upload_media', ['/home/eva/Bilder/Webseite/terrasse.webp'], { backup: 27 }),
      ran(28, 'hotel', 'Codex', 'wp_read', ['post', 'list', '--post_type=page', '--format=json']),
      ran(48, 'relaunch', 'Claude Code', 'wp_write', ['post', 'create', '-', '--post_type=page', '--post_title=Zimmer und Preise']),
      ran(141, 'kanzlei', 'ChatGPT', 'wp_write', ['option', 'update', 'blogdescription', 'Rechtsanwälte in Kiel'], { ok: false, refused: true, ms: 3, error: 'Diese Seite steht auf „Nur lesen“.' }),
      ran(DAY - 3 * HOUR, 'verein', 'Codex', 'wp_write', ['post', 'create', '-', '--post_type=page', '--post_title=Sommerfest', '--post_status=draft', '--porcelain'], { backup: DAY - 3 * HOUR }),
      ran(DAY - 3 * HOUR + 1, 'verein', undefined, 'restore', ['20261221-120000-000'], { ms: 9100, backup: DAY - 3 * HOUR + 1 }),
      ran(DAY + 2 * HOUR, 'werkstatt', 'Cursor', 'wp_write', ['theme', 'activate', 'hahn-2027'], { ok: false, error: 'Error: The \'hahn-2027\' theme could not be found.' }),
      ran(DAY + 3 * HOUR, 'hotel', 'Cursor', 'wp_write', ['option', 'update', 'timezone_string', 'Europe/Berlin'], { backup: DAY + 3 * HOUR }),
      ran(2 * DAY, 'baeckerei', 'Codex', 'wp_read', ['plugin', 'list', '--update=available']),
      ran(3 * DAY, 'weingut', 'Claude Desktop', 'wp_read', ['post', 'list', '--post_type=post', '--fields=ID,post_title,post_status']),
      ran(5 * DAY, 'kanzlei', 'ChatGPT', 'wp_read', ['option', 'get', 'blogdescription']),
      ran(8 * DAY, 'blumenladen', 'Claude Desktop', 'wp_read', ['plugin', 'list', '--update=available']),
      ran(11 * DAY, 'praxis', 'Cursor', 'wp_read', ['core', 'version'])
    ]

const client = (id: string, name: string, uses: string, next: string, file: string, more: Partial<ClientStatus> = {}): ClientStatus => ({ id, name, uses, next, file: `/home/eva/${file}`, installed: false, state: 'off', ...more })
const installed = scenario === 'no-ai' ? {} : { installed: true }
const connected = fresh ? installed : { installed: true, state: 'connected' as const }
const clients: ActionOutput<'clients'> = {
  clients: [
    client('claude-desktop', 'Claude Desktop', 'Desktop-App', 'Beende Claude Desktop ganz und starte es neu.', '.config/Claude/claude_desktop_config.json', connected),
    client('claude-code', 'Claude Code', 'Befehlszeile und Editor', 'Gilt ab der nächsten Sitzung.', '.claude.json', connected),
    client('codex', 'ChatGPT und Codex', 'Desktop-App, Befehlszeile und Editor', 'Starte ChatGPT oder Codex neu. In ChatGPT findest du die Werkzeuge unter „Work“ und in Codex.', '.codex/config.toml', connected),
    client('cursor', 'Cursor', 'Editor und Befehlszeile', 'Starte Cursor neu.', '.cursor/mcp.json', connected),
    client('copilot', 'GitHub Copilot', 'VS Code und Befehlszeile', 'Starte VS Code oder die Copilot-Befehlszeile neu.', '.copilot/mcp-config.json', installed),
    client('antigravity', 'Google Antigravity', 'Desktop-App, Editor und Befehlszeile', 'Starte Antigravity neu.', '.gemini/config/mcp_config.json', installed),
    ...['Gemini CLI', 'Zed', 'opencode', 'Cline', 'Devin'].map(name => client(name.toLowerCase().split(' ')[0]!, name, 'Befehlszeile', '', '.config/x'))
  ],
  stdio: ['wp-assistant', 'mcp-stdio'],
  entry: JSON.stringify({ mcpServers: { 'wp-assistant': { command: 'wp-assistant', args: ['mcp-stdio'] } } }, null, 2)
}
const clientOf = (id: string) => clients.clients.find(c => c.id === id)!
if (scenario === 'moved') {
  Object.assign(clientOf('claude-code'), { state: 'outdated', detail: '/home/eva/Downloads/WP-Assistent.AppImage' })
  Object.assign(clientOf('cursor'), { state: 'other', detail: 'npx some-other-server' })
  Object.assign(clientOf('zed'), { installed: true, state: 'error', detail: 'Die Datei /home/eva/.config/zed/settings.json ist nicht lesbar: Zeile 12' })
}

const find = (id: string) => {
  const s = state.sites.find(x => x.id === id)
  if (!s) throw new ServiceError(`Die Seite „${id}“ gibt es nicht.`)
  return s
}
const drafts = new Map<string, { name: string, ssh: Site['ssh'] }>()
const KEY = { fingerprint: 'SHA256:6Waf4oM2CZ1mXbq0N7yKcJ3hVtR8sLdPzEuGi5AwQxY', type: 'ED25519' }

const actions: Mock = {
  'state': () => state,
  'site-check': async ({ site: id }) => {
    await wait(id === 'relaunch' ? 300 : 700)
    const { ssh } = find(id)
    if (id === 'praxis') throw new ServiceError(`${ssh.host} ist nicht erreichbar. Stimmen Name und Port, und läuft der Server?`, 'unreachable')
    return checks[id] ?? checks.relaunch!
  },
  'site-extensions': async () => {
    await wait(900)
    return {
      plugins: [
        { name: 'akismet', title: 'Akismet Anti-Spam', version: '6.1', status: 'inactive', update: '6.2' },
        { name: 'contact-form-7', title: 'Contact Form 7', version: '6.3', status: 'active' },
        { name: 'polylang', title: 'Polylang', version: '3.8.1', status: 'active', update: '3.8.4' }
      ],
      themes: [{ name: 'twentytwentysix', title: 'Twenty Twenty-Six', version: '1.2', status: 'active' }, { name: 'twentytwentyfive', title: 'Twenty Twenty-Five', version: '1.5', status: 'inactive' }]
    }
  },
  'site-access': ({ site: id, access }) => void (find(id).access = access),
  'site-kind': ({ site: id, kind }) => {
    const s = find(id)
    if (kind === 'live' && s.kind !== 'live') s.access = 'read'
    s.kind = kind
    return s
  },
  'site-password': ({ site: id }) => void find(id),
  'site-remove': ({ site: id }) => {
    find(id)
    state.sites = state.sites.filter(s => s.id !== id)
  },
  'key-scan': () => KEY,
  'key-trust': () => {},
  'connect-scan': async ({ name, ssh }) => {
    await wait(500)
    const login = ssh as Site['ssh']
    if (!name.trim() || !login.host || login.host.includes('@')) throw new ServiceError(`Nicht gültig: ${!name.trim() ? 'der Name' : 'der Server (nur sein Name oder seine Adresse, z. B. ssh.example.org)'}.`)
    if (login.host.startsWith('aus.')) throw new ServiceError(`${login.host} ist nicht erreichbar. Stimmen Name und Port, und läuft der Server?`, 'unreachable')
    const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')
    drafts.set(id, { name: name.trim(), ssh: login })
    return { id, ...KEY }
  },
  'connect-login': async ({ id, password }) => {
    await wait(900)
    if (password === 'falsch') throw new ServiceError('Der Server hat das Passwort abgelehnt. Es wurde einmal versucht.', 'login')
    const { host } = drafts.get(id)!.ssh
    const containers = [{ name: 'wordpress', image: 'wordpress:7-apache' }, { name: 'mariadb', image: 'mariadb:lts' }]
    if (host.startsWith('docker.')) return { wp: [], docker: ['/usr/bin/docker'], installations: [], containers }
    if (host.startsWith('beides.')) return { wp: ['/usr/bin/wp'], docker: ['/usr/bin/docker'], installations: [{ path: '/var/www/alt', owner: 'www-data' }], containers }
    if (host.startsWith('leer.')) return { wp: ['/usr/bin/wp'], docker: [], installations: [], containers: [] }
    return { wp: ['/usr/bin/wp'], docker: [], installations: [{ path: '/homepages/12/htdocs/neu', owner: 'web123' }, { path: '/homepages/12/htdocs/alt', owner: 'web123' }], containers: [] }
  },
  'connect-look': async ({ docker }) => {
    await wait(500)
    return docker.container === 'wordpress' ? { wp: ['/usr/local/bin/wp'], docker: [], installations: [{ path: '/var/www/html', owner: 'www-data' }] } : { wp: [], docker: [], installations: [] }
  },
  'connect-finish': async ({ id, kind, path, command, docker }) => {
    await wait(700)
    if (!path.startsWith('/')) throw new ServiceError('Nicht gültig: der Ordner.')
    const { name, ssh } = drafts.get(id)!
    const added = site(id, name, kind, kind === 'live' ? 'read' : 'write', { ssh, wp: { path, command: [command] }, ...(docker ? { docker } : {}) })
    state.sites.push(added)
    return { site: added, check: checks.relaunch! }
  },
  'connect-abort': ({ id }) => void drafts.delete(id),
  'backups': ({ site: id }) => backups[id] ?? [],
  'backup-restore': async ({ site: id, backup: chosen }) => {
    await wait(900)
    const before = backup(id, 0)
    backups[id]!.unshift(before)
    journal.unshift(ran(0, id, undefined, 'restore', [chosen], { backup: 0 }))
    return before
  },
  'keep-backups': ({ count }) => void (state.keepBackups = count),
  'folders': async () => {
    await wait(200)
    return state.mediaFolders.map(folder => folder.startsWith('/media')
      ? { folder, exists: false, problem: null, files: 0, more: false, newest: [] }
      : { folder, exists: true, problem: null, files: 42, more: false, newest: ['Sommerfest 2026.jpg', 'Team/Gruppenfoto.jpg', 'Logo.png'] })
  },
  'folder-add': ({ folder }) => {
    state.mediaFolders = [...new Set([...state.mediaFolders, folder])]
    return { folder }
  },
  'folder-remove': ({ folder }) => void (state.mediaFolders = state.mediaFolders.filter(f => f !== folder)),
  'journal': ({ limit, site: id, changes }) => journal.filter(e => (!id || e.site === id) && (!changes || e.action !== 'wp_read')).slice(0, limit),
  'overview': () => ({
    sites: Object.fromEntries(state.sites.map(({ id }) => {
      const last = journal.find(e => e.site === id && !e.refused && e.action !== 'restore')
      const change = journal.find(e => e.site === id && e.action !== 'wp_read' && (e.ok || e.backup))
      return [id, { ...(backups[id]?.[0] ? { backup: backups[id][0].createdAt } : {}), ...(last ? { last: { time: last.time, ...(last.agent ? { agent: last.agent } : {}) } } : {}), ...(change ? { change: change.time } : {}) }]
    })),
    recent: journal.slice(0, 5)
  }),
  'clients': () => clients,
  'client-connect': async ({ client }) => {
    await wait(400)
    return Object.assign(clientOf(client), { state: 'connected' as const, detail: undefined })
  },
  'client-disconnect': async ({ client }) => {
    await wait(400)
    Object.assign(clientOf(client), { state: 'off', detail: undefined })
  },
  'autostart': ({ enabled }) => void (state.autostart = enabled)
}

let listener: ((status: ServerStatus) => void) | undefined
export const mockListen = (handler: (status: ServerStatus) => void) => void (listener = handler)

const commands: { [K in keyof Commands]: (args: Commands[K]['args']) => Commands[K]['result'] | Promise<Commands[K]['result']> } = {
  server_status: () => ({ ...server }),
  restart_server: async () => {
    listener?.({ ...server, state: 'starting', message: null })
    await wait(600)
    listener?.(Object.assign(server, { state: 'running', code: null, message: null }))
    return null
  },
  app_info: () => info,
  open_external: ({ url }) => {
    console.info(`open_external ${url}`)
    return null
  },
  open_folder: ({ path }) => {
    console.info(`open_folder ${path}`)
    return null
  },
  pick_folder: () => '/home/eva/Bilder/Verein',
  pick_key: () => '/home/eva/.ssh/id_ed25519',
  quit_app: () => {
    console.info('quit_app')
    return null
  },
  api: async ({ action, input }) => {
    await wait(60)
    if (server.state !== 'running') throw 'Der Dienst läuft gerade nicht.'
    try {
      const run = actions[action as ActionName] as (input: unknown) => unknown
      return { ok: true, value: structuredClone(await run(input)) ?? null }
    } catch (err) {
      if (!(err instanceof ServiceError)) throw err
      return { ok: false, error: err.message, ...(err.problem ? { problem: err.problem } : {}) }
    }
  }
}

export async function mockCall<K extends keyof Commands>(command: K, args: Commands[K]['args']): Promise<Commands[K]['result']> {
  return commands[command](args)
}
