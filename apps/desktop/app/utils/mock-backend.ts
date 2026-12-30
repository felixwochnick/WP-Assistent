/**
 * Simulated backend for `nuxt dev` in a browser and for the tests of the window (never used inside the app).
 * Scenario in the address: ?scenario=ready (default) | fresh (nothing set up) | error | starting | no-tray (Linux desktop
 * without tray icons) | background (Claude started the service) | no-ai (Claude is not installed)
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
  id, name, kind, access, ssh: { host: 'mein-server', user: 'admin', auth: 'key' }, wp: { path: '/var/www/html', command: ['/usr/local/bin/wp'] }, ...more
})
const hosted = { ssh: { host: 'ssh.example.org', user: 'web123', auth: 'password' as const }, wp: { path: '/homepages/12/htdocs/laden', command: ['/usr/bin/wp'] } }

const state: State = {
  version,
  sites: fresh
    ? []
    : [
        site('test-1', 'Testseite', 'test', 'write', { docker: { command: '/usr/bin/docker', container: 'wordpress', user: 'www-data' } }),
        site('blumenladen', 'Blumenladen am Markt', 'live', 'read', hosted),
        site('verein', 'Turnverein', 'live', 'write', { ...hosted, ssh: { ...hosted.ssh, host: 'ssh.verein.example' } }),
        site('alt', 'Alte Seite', 'live', 'read', { ssh: { host: 'aus.example.org', port: 2222, user: 'eva', auth: 'password' } })
      ],
  mediaFolders: fresh ? [] : ['/home/eva/Bilder/Webseite', '/media/usb/Fotos'],
  keepBackups: 10,
  autostart: !fresh,
  service: { running: true, background: scenario === 'background' },
  folders: { config: '/home/eva/.config/wp-assistant', backups: '/home/eva/.local/share/wp-assistant/backups' }
}

const checks: Record<string, SiteCheck> = {
  'test-1': { version: '7.2', wpCli: '2.13.0', url: 'http://localhost:8080', title: 'Testseite', updates: { core: 0, plugins: 0, themes: 0 } },
  'blumenladen': { version: '7.1.3', wpCli: '2.12.0', url: 'https://blumenladen.example', title: 'Blumenladen am Markt', updates: { core: 1, plugins: 2, themes: 0 } },
  'verein': { version: '7.2', wpCli: '2.13.0', url: 'https://turnverein.example', title: 'TV 1891', updates: { core: 0, plugins: 1, themes: 0 } }
}

const backups: Record<string, Backup[]> = {
  verein: [35, 36, 60 * 26, 60 * 24 * 9].map((m, i) => ({ id: `20261230-0${9 - i}1500-120`, site: 'verein', createdAt: ago(m), bytes: 4_812_345 - i * 120_000 }))
}

const journal: JournalEntry[] = fresh
  ? []
  : [
      { time: ago(4), site: 'blumenladen', action: 'wp_write', args: ['plugin', 'update', 'contact-form-7'], ok: false, refused: true, ms: 3, error: 'Diese Seite steht auf „Nur lesen“.' },
      { time: ago(5), site: 'blumenladen', action: 'wp_read', args: ['plugin', 'list', '--update=available'], ok: true, ms: 1820 },
      { time: ago(35), site: 'verein', action: 'upload_media', args: ['/home/eva/Bilder/Webseite/Sommerfest 2026.jpg', '--title=Sommerfest', '--featured_image', '--post_id=87'], ok: true, ms: 6400, backup: '20261230-091500-120' },
      { time: ago(36), site: 'verein', action: 'wp_write', args: ['post', 'create', '-', '--post_type=page', '--post_title=Sommerfest', '--post_status=draft', '--porcelain'], ok: true, ms: 4100, backup: '20261230-081500-120' },
      { time: ago(60 * 25), site: 'test-1', action: 'wp_write', args: ['plugin', 'install', 'contact-form-7', '--activate'], ok: true, ms: 5200 },
      { time: ago(60 * 26), site: 'verein', action: 'restore', args: ['20261221-120000-000'], ok: true, ms: 9100, backup: '20261230-071500-120' }
    ]

const DESKTOP_FILE = '/home/eva/.config/Claude/claude_desktop_config.json'
const clients: ActionOutput<'clients'> = {
  clients: [
    { id: 'claude-desktop', name: 'Claude Desktop', installed: scenario !== 'no-ai', state: fresh ? 'off' : 'connected', file: DESKTOP_FILE },
    { id: 'claude-code', name: 'Claude Code', installed: scenario !== 'no-ai', state: fresh ? 'off' : 'outdated', ...(fresh ? {} : { detail: '/home/eva/Downloads/WP-Assistent.AppImage' }), file: '/home/eva/.claude.json' }
  ],
  stdio: ['/usr/bin/wp-assistant-app', 'mcp-stdio']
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
    await wait(id === 'test-1' ? 300 : 700)
    const { ssh } = find(id)
    if (ssh.host.startsWith('aus.')) throw new ServiceError(`${ssh.host} ist nicht erreichbar. Stimmen Name und Port, und läuft der Server?`, 'unreachable')
    return checks[id] ?? checks['test-1']!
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
    return { site: added, check: checks['test-1']! }
  },
  'connect-abort': ({ id }) => void drafts.delete(id),
  'backups': ({ site: id }) => backups[id] ?? [],
  'backup-restore': async ({ site: id }) => {
    await wait(900)
    const before = { id: '20261230-101500-120', site: id, createdAt: ago(0), bytes: 4_900_000 }
    backups[id]!.unshift(before)
    return before
  },
  'keep-backups': ({ count }) => void (state.keepBackups = count),
  'folders': async () => {
    await wait(200)
    return state.mediaFolders.map(folder => folder.startsWith('/media')
      ? { folder, exists: false, files: 0, more: false, newest: [] }
      : { folder, exists: true, files: 42, more: false, newest: ['Sommerfest 2026.jpg', 'Team/Gruppenfoto.jpg', 'Logo.png'] })
  },
  'folder-add': ({ folder }) => {
    state.mediaFolders = [...new Set([...state.mediaFolders, folder])]
    return { folder }
  },
  'folder-remove': ({ folder }) => void (state.mediaFolders = state.mediaFolders.filter(f => f !== folder)),
  'journal': ({ limit }) => journal.slice(0, limit),
  'clients': () => clients,
  'client-connect': async ({ client }) => {
    await wait(400)
    Object.assign(clients.clients.find(c => c.id === client)!, { state: 'connected', detail: undefined })
  },
  'client-disconnect': async ({ client }) => {
    await wait(400)
    Object.assign(clients.clients.find(c => c.id === client)!, { state: 'off', detail: undefined })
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
