import type { ActionOutput } from '../../../server/src/api'

/** What is known about the connection of a site in this session. */
export interface Connection {
  loading: boolean
  /** When the check began. */
  at: string
  check?: SiteCheck
  error?: string
  problem?: SshProblem
}

/** What a failed request says about the connection. */
export const brokenConnection = (err: unknown, at = new Date().toISOString()): Connection => ({ loading: false, at, error: errorText(err), ...(err instanceof ServiceError && err.problem ? { problem: err.problem } : {}) })

/** Refreshes that began, and the newest one that is shown: an answer that was overtaken is not. */
let refreshes = 0
let refreshed = 0
/** The last check of every site; never rejects. */
const checks = new Map<string, Promise<void>>()
/** Checks that begin by themselves: three at a time, */
let workers = 0
/** again when a site was changed and it has been quiet for this long, */
const QUIET = 10_000
/** and again after this time when it could not be reached. */
const RETRY = 60_000

/** Shared state of the window. `start()` runs once (app.vue); pages read the refs. */
export function useAssistant() {
  const server = useState<ServerStatus>('server', () => ({ state: 'starting', url: null, code: null, message: null }))
  const info = useState<AppInfo | null>('info', () => null)
  const state = useState<State | null>('state', () => null)
  const stateError = useState('state-error', () => '')
  const overview = useState<ActionOutput<'overview'> | null>('overview', () => null)
  const clients = useState<ActionOutput<'clients'> | null>('clients', () => null)
  const connections = useState<Record<string, Connection>>('connections', () => ({}))

  const running = computed(() => server.value.state === 'running')
  const sites = computed(() => state.value?.sites ?? [])
  const connectedAgents = computed(() => clients.value?.clients.filter(c => c.state === 'connected').length ?? 0)
  /** Their entry starts WP-Assistent in another place, for example the file of an older version. */
  const outdatedAgents = computed(() => clients.value?.clients.filter(c => c.state === 'outdated' && c.installed) ?? [])
  /** One was here already, maybe with an entry that was made by hand. */
  const agentSeen = computed(() => !!overview.value && [...Object.values(overview.value.sites).map(s => s.last), ...overview.value.recent].some(e => e?.agent))

  async function refresh() {
    if (!running.value) return
    const mine = ++refreshes
    const [config, seen] = await Promise.allSettled([ask('state'), ask('overview')])
    if (mine < refreshed) return
    refreshed = mine
    if (config.status === 'fulfilled') state.value = config.value
    if (seen.status === 'fulfilled') overview.value = seen.value
    stateError.value = config.status === 'rejected' ? errorText(config.reason) : ''
  }

  async function refreshClients() {
    if (!running.value) return
    try {
      clients.value = await ask('clients')
    } catch (err) {
      stateError.value = errorText(err)
    }
  }

  /**
   * While a check is running this waits for its end and checks again: that one may have begun with the old password.
   * quiet: what was known stays to be seen until there is something new, also an error.
   */
  function checkSite(id: string, quiet = false): Promise<void> {
    const check = async (before?: Promise<void>) => {
      if (before) await before
      const at = new Date().toISOString()
      const known = connections.value[id]
      connections.value[id] = quiet && known ? { ...known, loading: true, at } : { loading: true, at, ...(known?.check ? { check: known.check } : {}) }
      const result = await ask('site-check', { site: id }).then((check): Connection => ({ loading: false, at, check }), err => brokenConnection(err, at))
      if (checks.get(id) === mine) connections.value[id] = result // otherwise the next one is waiting, and this result is old
    }
    const mine = check(checks.get(id)).finally(() => {
      if (checks.get(id) === mine) checks.delete(id)
    })
    checks.set(id, mine)
    return mine
  }

  /** Never again by itself after a refused login: every further look would be one more failed login at the hoster. */
  function isDue(id: string): boolean {
    const known = connections.value[id]
    if (!known) return true
    if (known.loading) return false
    const since = (time: string) => Date.now() - Date.parse(time)
    if (known.problem === 'unreachable' || known.problem === 'lost') return since(known.at) > RETRY
    const change = overview.value?.sites[id]?.change
    return !!change && change > known.at && since(change) > QUIET
  }

  /** Every site once at the start, and again when what is known about it is out of date. */
  function checkSites() {
    const next = () => sites.value.find(s => isDue(s.id))?.id
    const work = async () => {
      workers++
      for (let id = next(); id; id = next()) await checkSite(id, !!connections.value[id])
      workers--
    }
    while (workers < 3 && next()) void work()
  }

  async function start() {
    const now = async (status: ServerStatus) => {
      const before = running.value
      server.value = status
      if (!running.value || before) return
      await Promise.all([refresh(), refreshClients()])
      checkSites()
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
      if (document.visibilityState === 'visible') void refresh().then(checkSites)
    }, 8000)
  }

  return { server, info, state, stateError, overview, clients, connections, running, sites, connectedAgents, outdatedAgents, agentSeen, refresh, refreshClients, checkSite, checkSites, start }
}
