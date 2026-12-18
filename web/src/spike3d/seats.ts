import {
  api as raw,
  type ActivityEvent,
  type OfficeOrchestration,
  type OrchestrationPlan,
  type StateResponse,
  type Task,
} from '../api'
import { cast, queues, type Queue } from './Cast'
import { LOCAL_AGENTS } from './labData'

/**
 * The room has six desks plus yours; each desk keeps the key of its character ('claude', 'codex'…).
 * A project's agents sit at those desks: a known name keeps its own character, any other takes a free one.
 * Everything that enters the lab is renamed agent → desk here, and everything that leaves, desk → agent,
 * so the scene never needs to know how the project calls its agents.
 */
export interface SeatPlan {
  seatOf: ReadonlyMap<string, Queue>
  agentAt: ReadonlyMap<Queue, string>
  /** Agents beyond the sixth: they work and can be chosen, but have no desk in the room. */
  extra: readonly string[]
}

const DESKS: readonly Queue[] = queues.filter(q => q !== 'person')

export function planSeats(names: readonly string[]): SeatPlan {
  const unique = [...new Set(names)].filter(n => n !== 'person')
  const remote = unique.filter(n => !LOCAL_AGENTS.has(n))
  // Local models have their own room; they only take a desk when there is nobody else
  const seated = remote.length ? remote : unique
  const seatOf = new Map<string, Queue>()
  for (const name of seated) if (DESKS.includes(name as Queue)) seatOf.set(name, name as Queue)
  const taken = new Set(seatOf.values())
  const free = DESKS.filter(d => !taken.has(d))
  const extra: string[] = []
  for (const name of seated) {
    if (seatOf.has(name)) continue
    const desk = free.shift()
    if (desk) seatOf.set(name, desk)
    else extra.push(name)
  }
  return { seatOf, agentAt: new Map([...seatOf].map(([name, desk]) => [desk, name])), extra }
}

type Mutable = { name: string; role: string; specialty: string }
const ORIGINAL = Object.fromEntries(
  queues.map(q => [q, { name: cast[q].name, role: cast[q].role, specialty: cast[q].specialty }]),
) as Record<Queue, Mutable>

let plan: SeatPlan | null = null
let key = ''
let simulated = false
/** The simulation plays with the whole cast, whatever the project has. */
export const simulateSeats = (on: boolean): void => { simulated = on }

const title = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

export function applySeats(names: readonly string[]): void {
  const nextKey = [...names].join('|')
  if (plan && nextKey === key) return
  key = nextKey
  plan = planSeats(names)
  for (const desk of DESKS) {
    const agent = plan.agentAt.get(desk)
    const own = !agent || agent === desk
    Object.assign(cast[desk] as Mutable, own
      ? ORIGINAL[desk]
      : { name: title(agent), role: 'Agent', specialty: `The “${agent}” agent of this project` } satisfies Mutable)
  }
}

export function resetSeats(): void {
  plan = null
  first = null
  key = ''
  for (const desk of queues) Object.assign(cast[desk] as Mutable, ORIGINAL[desk])
}

export const toSeat = (agent: string): string => plan?.seatOf.get(agent) ?? agent
export const toAgent = (seat: string): string => plan?.agentAt.get(seat as Queue) ?? seat
export const extraAgents = (): readonly string[] => plan?.extra ?? []

/** Desks with somebody in them. Before the first answer of the engine, and in the simulation, all of them. */
export const activeSeats = (): Queue[] =>
  plan && !simulated ? queues.filter(q => q === 'person' || plan!.agentAt.has(q)) : [...queues]

/** Who can receive work: desks with an agent, then the agents without a desk. */
export function seatOptions(agents: ReadonlySet<string>): string[] {
  const desks = DESKS.filter(q => (plan ? plan.agentAt.has(q) : agents.size === 0 || agents.has(q)))
  return [...desks, ...extraAgents()]
}

/** The agent that answers questions in the archive: the usual reader if it exists, otherwise the first one. */
export const readerSeat = (agents: ReadonlySet<string>): string | null => {
  const options = seatOptions(agents)
  return options.includes('opencode') ? 'opencode' : options[0] ?? null
}

// --- The boundary ------------------------------------------------------------------------

export const seatTask = <T extends Task>(t: T): T => ({ ...t, queue: toSeat(t.queue), ...(t.agent ? { agent: toSeat(t.agent) } : {}) })

export function seatState(state: StateResponse): StateResponse {
  applySeats(state.agents.map(a => a.name))
  return {
    ...state,
    tasks: state.tasks.map(seatTask),
    agents: state.agents.map(a => ({ ...a, name: toSeat(a.name) })),
    ...(state.active_local_runs
      ? { active_local_runs: state.active_local_runs.map(r => (r.agent ? { ...r, agent: toSeat(r.agent) } : r)) }
      : {}),
  }
}

const renameKeys = <T,>(record: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(record).map(([name, value]) => [toSeat(name), value]))

const renamePlan = (p: OrchestrationPlan, f: (n: string) => string): OrchestrationPlan => ({
  ...p,
  orchestrator: f(p.orchestrator),
  recommended_orchestrator: p.recommended_orchestrator ? f(p.recommended_orchestrator) : p.recommended_orchestrator,
  pool: p.pool.map(f),
  scout: p.scout ? f(p.scout) : p.scout,
  subtasks: p.subtasks.map(s => ({ ...s, agent: f(s.agent), ...(s.rivals ? { rivals: s.rivals.map(f) } : {}) })),
})

const seatRun = (run: OfficeOrchestration): OfficeOrchestration => ({
  ...run, orchestrator: toSeat(run.orchestrator), subtasks: run.subtasks.map(s => ({ ...s, agent: toSeat(s.agent), ...(s.tried ? { tried: s.tried.map(t => ({ ...t, agent: toSeat(t.agent) })) } : {}), ...(s.race ? { race: s.race.map(r => ({ ...r, agent: toSeat(r.agent) })) } : {}) })),
})

const seatEvent = (ev: ActivityEvent): ActivityEvent => ({ ...ev, agent: toSeat(ev.agent) })

// The first answer of the engine says who sits where; what arrives with it waits for that
let first: Promise<unknown> | null = null
const seated = async () => { if (!plan && first) await first.catch(() => undefined) }

const overrides: Partial<typeof raw> = {
  getState: () => {
    const answer = raw.getState().then(seatState)
    first ??= answer
    answer.catch(() => { if (first === answer) first = null })
    return answer
  },
  getOfficePresence: async () => {
    const p = await raw.getOfficePresence()
    await seated()
    return { ...p, queues: renameKeys(p.queues) }
  },
  getOfficeOrchestration: async () => {
    const r = await raw.getOfficeOrchestration()
    await seated()
    return { ...r, runs: r.runs.map(seatRun), ...(r.finished ? { finished: r.finished.map(seatRun) } : {}) }
  },
  getActivity: async (...args: Parameters<typeof raw.getActivity>) => {
    const r = await raw.getActivity(...args)
    await seated()
    return { ...r, events: (r.events ?? []).map(seatEvent) }
  },
  getOfficeLab: async () => {
    const r = await raw.getOfficeLab()
    await seated()
    return r.trust ? { ...r, trust: r.trust.map(t => ({ ...t, agent: t.agent === null ? null : toSeat(t.agent) })) } : r
  },
  getTask: async (...args: Parameters<typeof raw.getTask>) => seatTask(await raw.getTask(...args)),
  addTask: async data => {
    const out = await raw.addTask({ ...data, ...(data.queue ? { queue: toAgent(data.queue) } : {}) })
    return { ...out, queue: toSeat(out.queue) }
  },
  planOrchestration: async (data: Parameters<typeof raw.planOrchestration>[0]) =>
    renamePlan(await raw.planOrchestration({ ...data, ...('orchestrator' in data && data.orchestrator ? { orchestrator: toAgent(data.orchestrator) } : {}) }), toSeat),
  retrySubtask: (run, part, agent) => raw.retrySubtask(run, part, agent ? toAgent(agent) : undefined),
  launchOrchestration: async (session, p, ...rest) => {
    const out = await raw.launchOrchestration(session, renamePlan(p, toAgent), ...rest)
    return { ...out, plan: renamePlan(out.plan, toSeat) }
  },
}

/** The same client, speaking desks instead of agent names. The calls it does not rename pass straight through. */
export const api: typeof raw = new Proxy(raw, {
  get: (target, name) => overrides[name as keyof typeof raw] ?? target[name as keyof typeof raw],
})
