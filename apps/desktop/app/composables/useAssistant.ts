import type { ActionOutput } from '../../../server/src/api'

/** What is known about the connection of a site in this session. */
export interface Connection {
  loading: boolean
  check?: SiteCheck
  error?: string
  problem?: SshProblem
}

/** What a failed request says about the connection. */
export const brokenConnection = (err: unknown): Connection => ({ loading: false, error: errorText(err), ...(err instanceof ServiceError && err.problem ? { problem: err.problem } : {}) })

/** The last check of every site; never rejects. */
const checks = new Map<string, Promise<void>>()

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
  const connectedAgents = computed(() => clients.value?.clients.filter(c => c.state === 'connected').length ?? 0)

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

  /** While a check is running this waits for its end and checks again: that one may have begun with the old password. */
  function checkSite(id: string): Promise<void> {
    const check = async (before?: Promise<void>) => {
      if (before) await before
      const known = connections.value[id]?.check
      connections.value[id] = { loading: true, ...(known ? { check: known } : {}) }
      const result = await ask('site-check', { site: id }).then((check): Connection => ({ loading: false, check }), brokenConnection)
      if (checks.get(id) === mine) connections.value[id] = result // otherwise the next one is waiting, and this result is old
    }
    const mine = check(checks.get(id)).finally(() => {
      if (checks.get(id) === mine) checks.delete(id)
    })
    checks.set(id, mine)
    return mine
  }

  /** Every site once per session. Never again by itself: with a wrong password every look is a failed login at the hoster. */
  async function checkNewSites() {
    const waiting = sites.value.map(s => s.id)
    await Promise.all([1, 2, 3].map(async () => {
      for (let id = waiting.shift(); id; id = waiting.shift()) {
        if (!connections.value[id]) await checkSite(id) // asked only now: another page may have begun meanwhile
      }
    }))
  }

  async function start() {
    const now = async (status: ServerStatus) => {
      const before = running.value
      server.value = status
      if (!running.value || before) return
      await Promise.all([refresh(), refreshClients()])
      void checkNewSites()
    }
    // Listen first, then ask for the current state: a change in between would otherwise be lost. It is newer than the answer.
    let changed = false
    await onServerStatus((status) => {
      changed = true
      void now(status)
    })
    const [app, status] = await Promise.all([call('app_info'), call('server_status')])
    info.value = app
    if (!changed) await now(status)
    // The command line changes the same configuration.
    setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, 8000)
  }

  return { server, info, state, stateError, clients, connections, running, sites, connectedAgents, refresh, refreshClients, checkSite, checkNewSites, start }
}
