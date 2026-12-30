import type { ActionOutput } from '../../../server/src/api'

/** What is known about the connection of a site in this session. */
export interface Connection {
  loading: boolean
  check?: SiteCheck
  error?: string
  problem?: SshProblem
}

/** Shared state of the window. `start()` runs once (app.vue); pages read the refs. */
export function useAssistant() {
  const server = useState<ServerStatus>('server', () => ({ state: 'starting', url: null, code: null, message: null }))
  const info = useState<AppInfo | null>('info', () => null)
  const state = useState<State | null>('state', () => null)
  const stateError = useState('state-error', () => '')
  const clients = useState<ActionOutput<'clients'> | null>('clients', () => null)
  const connections = useState<Record<string, Connection>>('connections', () => ({}))

  const running = computed(() => server.value.state === 'running')
  const sites = computed(() => state.value?.sites ?? [])
  const claudeConnected = computed(() => clients.value?.clients.some(c => c.state === 'connected') ?? false)

  async function refresh() {
    if (!running.value) return
    try {
      state.value = await ask('state')
      stateError.value = ''
    } catch (err) {
      stateError.value = errorText(err)
    }
  }

  async function refreshClients() {
    if (!running.value) return
    try {
      clients.value = await ask('clients')
    } catch (err) {
      stateError.value = errorText(err)
    }
  }

  async function checkSite(id: string) {
    if (connections.value[id]?.loading) return
    const known = connections.value[id]?.check
    connections.value[id] = { loading: true, ...(known ? { check: known } : {}) }
    try {
      connections.value[id] = { loading: false, check: await ask('site-check', { site: id }) }
    } catch (err) {
      connections.value[id] = { loading: false, error: errorText(err), ...(err instanceof ServiceError && err.problem ? { problem: err.problem } : {}) }
    }
  }

  /** Every site once per session. Never again by itself: with a wrong password every look is a failed login at the hoster. */
  async function checkNewSites() {
    const waiting = sites.value.filter(s => !connections.value[s.id]).map(s => s.id)
    await Promise.all([1, 2, 3].map(async () => {
      for (let id = waiting.shift(); id; id = waiting.shift()) await checkSite(id)
    }))
  }

  async function start() {
    const begin = async () => {
      await Promise.all([refresh(), refreshClients()])
      void checkNewSites()
    }
    // Listen first, then read the current state: an event in between would otherwise be lost.
    await onServerStatus((status) => {
      const before = running.value
      server.value = status
      if (running.value && !before) void begin()
    })
    ;[info.value, server.value] = await Promise.all([call('app_info'), call('server_status')])
    if (running.value) await begin()
    // The command line changes the same configuration.
    setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, 8000)
  }

  return { server, info, state, stateError, clients, connections, running, sites, claudeConnected, refresh, refreshClients, checkSite, checkNewSites, start }
}
