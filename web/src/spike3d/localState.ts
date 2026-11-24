import type { api, OfficeOrchestration, ProvidersResponse, RunOverview, StateResponse } from '../api'

type Presence = Awaited<ReturnType<typeof api.getOfficePresence>>

export interface LocalServerState {
  name: string
  online: boolean
  working: number
  pending: number
  model?: string | null
  needsYou?: boolean
  statusLabel?: string
  simulated?: boolean
}

export interface ResolveLocalServersInput {
  data: StateResponse | null
  presence: Presence | null
  providers: ProvidersResponse | null
  overview: RunOverview | null
  runs: OfficeOrchestration[] | null
  simLocalMode?: boolean
  /** Claimed long ago with nobody running them: they are not work. */
  stalled?: ReadonlySet<number>
}

function normalizeRunningModels(providers: ProvidersResponse | null): string[] {
  if (!providers) return []
  const ollamaProv = providers.providers.find(p => p.id === 'ollama' || p.type === 'local')
  const raw = [
    ...(ollamaProv?.running_models ?? []),
    ...(providers.running_models ?? []),
    ...(providers.ollama_hosts?.flatMap(h => h.running_models ?? []) ?? []),
  ]
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const label = (typeof item === 'string' ? item : item?.name || item?.model || '').trim().toLowerCase()
    if (label && !seen.has(label)) {
      seen.add(label)
      out.push(label)
    }
  }
  return out
}

function modelMatches(model: string | null | undefined, runningModels: string[]): boolean {
  if (!model) return false
  const lower = model.trim().toLowerCase()
  const base = lower.split(':', 1)[0]
  return runningModels.some(rm => rm === lower || rm.split(':', 1)[0] === base)
}

export function resolveLocalServers({
  data,
  presence,
  providers,
  overview,
  runs,
  simLocalMode = false,
  stalled = new Set<number>(),
}: ResolveLocalServersInput): LocalServerState[] {
  const ollamaProv = providers?.providers.find(p => p.id === 'ollama' || p.type === 'local')
  const ollamaOnline =
    ollamaProv?.status === 'online' ||
    ollamaProv?.status === 'ready' ||
    Boolean(providers?.ollama_hosts?.some(h => h.online))
  const runningModels = normalizeRunningModels(providers)

  const localNames: string[] = []
  const seen = new Set<string>()
  const pushName = (n: string) => {
    if (n && !seen.has(n)) {
      seen.add(n)
      localNames.push(n)
    }
  }
  // Prefer qwen & llama first when configured as local
  const configuredLocal: string[] = []
  for (const a of data?.agents ?? []) {
    if (a.family === 'local') configuredLocal.push(a.name)
  }
  for (const s of overview?.stations ?? []) {
    if (s.family === 'local') configuredLocal.push(s.name)
  }
  if (configuredLocal.length > 0) {
    for (const preferred of ['qwen', 'llama']) {
      if (configuredLocal.includes(preferred)) pushName(preferred)
    }
    for (const n of configuredLocal) pushName(n)
  } else if (!data && !overview) {
    pushName('qwen')
    pushName('llama')
  }

  const tasks = data?.tasks ?? []
  const byRunning = new Set(data?.running_tasks ?? [])
  const activeLocalRuns = data?.active_local_runs ?? []
  const matchedModels = new Set<string>()

  const entries: LocalServerState[] = localNames.map(name => {
    const ag = data?.agents.find(a => a.name === name)
    const st = overview?.stations?.find(s => s.name === name)
    const qStatus = presence?.queues[name]?.status
    const workingTasks = tasks.filter(t => t.queue === name && !stalled.has(t.id) && (t.status === 'sending' || byRunning.has(t.id))).length
    const pendingTasks = tasks.filter(t => t.queue === name && t.status === 'pending').length
    const needsTasks = tasks.filter(t => t.queue === name && (t.state === 'to_review' || t.state === 'verify' || t.state === 'person')).length
    const orchWorking = (runs ?? []).reduce((n, r) => n + r.subtasks.filter(s => s.agent === name && s.state === 'running').length, 0)
    const orchPending = (runs ?? []).reduce((n, r) => n + r.subtasks.filter(s => s.agent === name && s.state === 'queued').length, 0)
    const myRuns = activeLocalRuns.filter(lr => lr.agent === name)
    const runWorking = myRuns.filter(lr => lr.status !== 'awaiting_approval').length
    const runNeeds = myRuns.some(lr => lr.status === 'awaiting_approval')

    const model = ag?.model ?? st?.model ?? ag?.system ?? myRuns[0]?.model ?? null
    const psMatch = modelMatches(model, runningModels)
    if (psMatch && model) {
      const lower = model.trim().toLowerCase()
      const base = lower.split(':', 1)[0]
      for (const rm of runningModels) {
        if (rm === lower || rm.split(':', 1)[0] === base) matchedModels.add(rm)
      }
    }

    const stalledHere = tasks.filter(t => t.queue === name && stalled.has(t.id)).length
    // The backend calls a queue busy while it holds a claimed task, even a dead one
    const onlyStalled = stalledHere > 0 && workingTasks === 0
    const working = Math.max(
      Math.max(0, (ag?.working ?? 0) - stalledHere),
      workingTasks,
      st?.running && !onlyStalled ? 1 : 0,
      qStatus === 'trabajando' && !onlyStalled ? 1 : 0,
      orchWorking,
      runWorking,
      psMatch ? 1 : 0,
    )
    const pending = Math.max(ag?.pending ?? 0, pendingTasks, orchPending)
    const needsYou = qStatus === 'te_necesita' || needsTasks > 0 || runNeeds
    const online = ollamaOnline || working > 0 || pending > 0 || needsYou || psMatch
    const statusLabel = needsYou
      ? 'NEEDS YOU'
      : working > 0
        ? 'RUNNING'
        : pending > 0
          ? 'QUEUED'
          : online
            ? 'ONLINE'
            : 'STANDBY'

    return { name, online, working, pending, model, needsYou, statusLabel }
  })

  // Unattributed active Console local runs
  for (const lr of activeLocalRuns) {
    if (entries.length >= 3) break
    if (lr.agent && seen.has(lr.agent)) continue
    const synthName = (lr.model || 'ollama').split(':')[0].slice(0, 10)
    if (seen.has(synthName)) continue
    seen.add(synthName)
    const needs = lr.status === 'awaiting_approval'
    entries.push({
      name: synthName,
      model: lr.model,
      online: true,
      working: needs ? 0 : 1,
      pending: 0,
      needsYou: needs,
      statusLabel: needs ? 'NEEDS YOU' : 'RUNNING',
    })
  }

  // Unattributed /api/ps running models
  for (const rm of runningModels) {
    if (entries.length >= 3) break
    if (matchedModels.has(rm)) continue
    const synthName = rm.split(':')[0].slice(0, 10)
    if (seen.has(synthName)) continue
    seen.add(synthName)
    entries.push({
      name: synthName,
      model: rm,
      online: true,
      working: 1,
      pending: 0,
      needsYou: false,
      statusLabel: 'RUNNING',
    })
  }

  if (simLocalMode) {
    const fallbackNames = ['qwen', 'llama', 'libre']
    const padded = [...entries]
    for (const fn of fallbackNames) {
      if (padded.length >= 3) break
      if (!padded.some(e => e.name === fn)) {
        padded.push({ name: fn, online: false, working: 0, pending: 0, model: null, needsYou: false })
      }
    }
    return padded.slice(0, 3).map((entry, idx) => ({
      ...entry,
      online: true,
      working: Math.max(entry.working, idx === 0 ? 2 : 1),
      pending: Math.max(entry.pending, idx === 2 ? 2 : 1),
      needsYou: entry.needsYou ?? false,
      statusLabel: entry.needsYou ? 'NEEDS YOU' : 'SIMULATED',
      simulated: true,
    }))
  }

  return entries.slice(0, 3)
}
