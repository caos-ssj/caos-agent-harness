import type { ActivityEvent, OfficeLab, OfficeOrchestration, StateResponse, Task } from '../api'
import { cast, queues, type Pose, type Queue } from './Cast'

export type BusChannel = 'BOARD' | 'RUNS' | 'LOCAL' | 'GATE'
export const CHANNELS: readonly BusChannel[] = ['BOARD', 'RUNS', 'LOCAL', 'GATE']
export const CHANNEL_COLOR: Record<BusChannel, string> = {
  BOARD: '#5CE1E6', RUNS: '#A78BFA', LOCAL: '#EBD3BB', GATE: '#6EE7B7',
}
export const CHANNEL_LABEL: Record<BusChannel, string> = {
  BOARD: 'Tasks created', RUNS: 'Delegations', LOCAL: 'Local models', GATE: 'Deliveries and vetoes',
}
export const EVENT_LABEL: Record<ActivityEvent['kind'], string> = {
  intent: 'created', delegated: 'delegated', done: 'delivered', blocked: 'blocked', returned: 'returned',
}

export const LOCAL_AGENTS = new Set(['qwen', 'llama', 'echo', 'local'])

/** Every event belongs to exactly one channel. */
export function channelOf(ev: ActivityEvent): BusChannel {
  if (LOCAL_AGENTS.has(ev.agent)) return 'LOCAL'
  if (ev.kind === 'intent') return 'BOARD'
  if (ev.kind === 'delegated') return 'RUNS'
  return 'GATE'
}

const DAY = 86400

/** Events per calendar day of the viewer, oldest first. Days without events stay at zero. */
export function eventsPerDay(events: readonly Pick<ActivityEvent, 'ts'>[], nowSec: number, days = 7): number[] {
  const day = (ts: number) => Math.floor((ts - new Date(ts * 1000).getTimezoneOffset() * 60) / DAY)
  const today = day(nowSec)
  const out = new Array<number>(days).fill(0)
  for (const ev of events) {
    const i = days - 1 - (today - day(ev.ts))
    if (i >= 0 && i < days) out[i]++
  }
  return out
}

export const agentName = (agent: string) => cast[agent as Queue]?.name ?? agent.toUpperCase()

/** Delegations observed right now: orchestrator → agent. Empty when nobody delegates. */
export function delegations(runs: readonly OfficeOrchestration[]) {
  return runs.flatMap(run => run.subtasks.map(sub => ({
    from: run.orchestrator, to: sub.agent, title: sub.title, state: sub.state,
  })))
}

export const isWorking = (pose: Pose | undefined) => pose === 'working' || pose === 'research'
export const workingQueues = (poses: Record<Queue, Pose>) => queues.filter(q => isWorking(poses[q]))

// --- Truth about running work ------------------------------------------------------------

/** A task can be `sending` in another process, so it only counts as stalled well past any agent timeout. */
const STALL_FLOOR = 1800

type StallInput = Pick<StateResponse, 'tasks' | 'agents'> & Partial<Pick<StateResponse, 'running_tasks' | 'active_local_runs'>>

/** Claimed long ago, nobody is running it, no answer came back. */
export function stalledTasks(data: StallInput | null, runs: readonly OfficeOrchestration[], nowSec: number): Task[] {
  if (!data) return []
  const alive = new Set<number>(data.running_tasks ?? [])
  for (const run of runs) for (const sub of run.subtasks) if (sub.state === 'running' && sub.task_id !== null) alive.add(sub.task_id)
  return data.tasks.filter(task => {
    if (task.status !== 'sending' || alive.has(task.id)) return false
    const timeout = data.agents.find(a => a.name === (task.agent ?? task.queue))?.timeout ?? 0
    const since = task.sent_at ?? task.created
    return nowSec - since > Math.max(STALL_FLOOR, timeout * 2)
  })
}

export function age(seconds: number): string {
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min`
  if (seconds < 172800) return `${Math.round(seconds / 3600)} h`
  return `${Math.round(seconds / 86400)} days`
}

// --- What the board remembers ------------------------------------------------------------

export interface AgentLink { from: string; to: string; count: number }

/** Who split work for whom, counted from parent → child tasks. */
export function delegationHistory(tasks: readonly Task[]): AgentLink[] {
  const byId = new Map(tasks.map(t => [t.id, t]))
  const out = new Map<string, AgentLink>()
  for (const task of tasks) {
    const parent = task.parent_id === null ? undefined : byId.get(task.parent_id)
    if (!parent || parent.queue === task.queue) continue
    const key = `${parent.queue}>${task.queue}`
    const link = out.get(key) ?? { from: parent.queue, to: task.queue, count: 0 }
    link.count++
    out.set(key, link)
  }
  return [...out.values()].sort((a, b) => b.count - a.count)
}

export const isReadOnly = (task: Pick<Task, 'text' | 'research'>) =>
  task.research === true || /^\s*(orchestrate:\s*)?read-only\b/i.test(task.text)

/** Short human title by rule: the first thing the order asks for, without the boilerplate orders start with. */
export function taskTitle(text: string, max = 92): string {
  let clean = text
    .replace(/^\[(TORNEO A\/B · LADO|A\/B MATCH · SIDE) [AB]\]\s*/i, '')
    .replace(/^\s*Orchestrate:\s*/i, '')
    .replace(/\s*\(Read-only: inspect and report, change no file\.?\)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  clean = clean.replace(/https?:\/\/(?:www\.)?([^\s/),]+)[^\s),]*/g, '$1').replace(/(^|[\s(])~?(?:\/[\w.@-]+)+\/([\w.@-]+)/g, '$1$2')
  // Standing rules and preparations come first in many orders: the title is the first thing it really asks for
  const asks = clean.split(/(?<=[.;])\s+(?=[A-Z0-9¿])|(?<=^READ-ONLY[^.:]{0,20}:)\s+/i).map(x => x.replace(/^\d\)\s*/, '').replace(/[.;:]+$/, '').trim()).filter(Boolean)
  const rule = /^(read-?only( (audit|research|synthesis|re-audit( after fixes)?))?$|do not\b|don't\b|never\b|today is\b|you (are|receive|may)\b|act as\b|return the\b)/i
  const setup = /^(use (a|the|only)\b|send a\b|first read\b|take the (findings|deliveries)\b|scope\b|files in scope\b|profile\b|step \d)/i
  let name = asks.find(x => !rule.test(x) && !setup.test(x) && !/^read\b.*\bin full\b|^read in full\b/i.test(x) && x.length > 8) ?? asks.find(x => !rule.test(x)) ?? clean
  if (name.length > max) name = name.replace(/\s*\([^()]*\)/g, '')
  const colon = name.indexOf(': ')
  if (colon > 24 && name.length > max) name = name.slice(0, colon)
  name = name.replace(/^READ-ONLY\s+(?=[a-z])/i, '').trim() || text.trim()
  name = name[0].toUpperCase() + name.slice(1)
  return name.length > max ? `${name.slice(0, max - 1).replace(/[\s,]+\S*$/, '')}…` : name
}

/** The name a person gave it, or the one its text gives. */
export const titleOf = (task: { text: string; title?: string | null }, max = 92) => (task.title ? (task.title.length > max ? `${task.title.slice(0, max - 1)}…` : task.title) : taskTitle(task.text, max))

/** First meaningful sentences of a delivery, without markdown noise. */
export function digest(result: string | null | undefined, max = 320): string {
  if (!result) return ''
  const plain = result
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#{1,6}|[-*+]|\d+[.)]|>|\|)\s*/gm, '')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (plain.length <= max) return plain
  const cut = plain.slice(0, max)
  const stop = cut.lastIndexOf('. ')
  return stop > max * .45 ? cut.slice(0, stop + 1) : `${cut.trimEnd()}…`
}

// --- A/B matches -------------------------------------------------------------------------

const SIDE = /^\[(?:TORNEO A\/B · LADO|A\/B MATCH · SIDE) ([AB])\]\s*([\s\S]*)$/

export interface Match { prompt: string; a: Task; b: Task }

/** Rebuilds the matches from the board itself, so they survive a reload. Newest first. */
export function matches(tasks: readonly Task[]): Match[] {
  const out: Match[] = []
  const waiting = new Map<string, Task[]>()
  for (const task of [...tasks].sort((x, y) => x.id - y.id)) {
    const hit = SIDE.exec(task.text)
    if (!hit) continue
    const prompt = hit[2].trim()
    const queue = waiting.get(prompt) ?? []
    const other = queue[0]
    if (other && SIDE.exec(other.text)![1] !== hit[1]) {
      out.push(hit[1] === 'B' ? { prompt, a: other, b: task } : { prompt, a: task, b: other })
      waiting.set(prompt, queue.slice(1))
    } else waiting.set(prompt, [...queue, task])
  }
  return out.reverse()
}

export interface Trial { prompt: string; a: Task[]; b: Task[] }

/** One trial is one pair of agents on one prompt, with its runs in order. Newest first. A run counts with its rival, never alone. */
export function trials(tasks: readonly Task[]): Trial[] {
  const by = new Map<string, Trial & { last: number }>()
  for (const m of matches(tasks.filter(t => t.state !== 'discarded')).reverse()) {
    const key = JSON.stringify([m.prompt, m.a.queue, m.a.skill ?? '', m.b.queue, m.b.skill ?? ''])
    const trial = by.get(key) ?? { prompt: m.prompt, a: [], b: [], last: 0 }
    trial.a.push(m.a)
    trial.b.push(m.b)
    trial.last = Math.max(trial.last, m.a.id, m.b.id)
    by.set(key, trial)
  }
  return [...by.values()].sort((x, y) => y.last - x.last).map(({ prompt, a, b }) => ({ prompt, a, b }))
}

const DECIDED: ReadonlySet<Task['state']> = new Set(['ok', 'redo', 'superseded'])
/** One side of a trial, the same figure in the room and in the panel. */
export const tally = (runs: readonly Task[]) => ({ accepted: runs.filter(t => t.state === 'ok').length, decided: runs.filter(t => DECIDED.has(t.state)).length, all: runs.length })

/** Seconds from dispatch to delivery, or null while there is no delivery. */
export function tookSeconds(sentAt: number | null, timeline: readonly { ts: number; kind: string; status: string }[] | undefined): number | null {
  if (!sentAt || !timeline) return null
  const finished = timeline.filter(e => e.ts >= sentAt && (e.status === 'sent' || e.status === 'delivered'))
  const done = finished[finished.length - 1]
  return done ? Math.max(0, done.ts - sentAt) : null
}

export interface DiffLine { text: string; shared: boolean }

/** Marks on each side the lines the other side also says (order-free, whitespace-insensitive). */
export function compareText(a: string, b: string): { a: DiffLine[]; b: DiffLine[]; shared: number } {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
  const lines = (s: string) => s.split('\n').filter(l => l.trim())
  const la = lines(a), lb = lines(b)
  const inA = new Set(la.map(norm)), inB = new Set(lb.map(norm))
  const ra = la.map(text => ({ text, shared: inB.has(norm(text)) }))
  const rb = lb.map(text => ({ text, shared: inA.has(norm(text)) }))
  const total = la.length + lb.length
  return { a: ra, b: rb, shared: total ? [...ra, ...rb].filter(l => l.shared).length / total : 0 }
}

// --- Mutation report ---------------------------------------------------------------------

/** The report is written in Spanish by the validation suite; the lab reads in English. */
const FAULT: Record<string, string> = {
  'umbral de confianza a 0': 'confidence threshold set to 0',
  'un solo reintento': 'a single retry',
  'sin espera entre reintentos': 'no wait between retries',
  'cambio de esquema solo mira label': 'schema change only checks label',
  'sin validar etiqueta': 'label not validated',
  'calidad de datos desactivada': 'data quality turned off',
  'backoff constante': 'constant backoff',
  'ignora retry_after': 'ignores retry_after',
  'agotado marca rejected': 'exhausted marked as rejected',
  'acepta cualquier confianza': 'accepts any confidence',
  'confianza baja responde igual': 'low confidence answers anyway',
  'tablero: envía a un agente ocupado': 'board: sends to a busy agent',
  'tablero: reclamación sin condición (dos envíos del mismo encargo)': 'board: unconditional claim (task sent twice)',
  'tablero: un envío fallido pierde el encargo': 'board: a failed send loses the task',
  'tablero: un envío sin confirmar se da por enviado': 'board: unconfirmed send counts as sent',
  'tablero: caracteres de control llegan al agente': 'board: control characters reach the agent',
  'tablero: se revisa lo que aún no se entregó': 'board: reviews what was not delivered',
  'tablero: una entrega devuelta sigue contando': 'board: a returned delivery still counts',
  'tablero: la devolución no lleva la nota del revisor': 'board: return loses the reviewer note',
  'router: usa la precisión puntual en vez del límite inferior': 'router: uses point precision, not the lower bound',
  'router: elige el más caro': 'router: picks the most expensive',
  'router: si nadie cumple, elige igualmente': 'router: picks even when nobody qualifies',
  'router: acepta un sistema que no responde nada': 'router: accepts a system that answers nothing',
  'router: ignora la cobertura mínima': 'router: ignores minimum coverage',
  'router: se queda con la medición más vieja': 'router: keeps the oldest measurement',
  'router: ignora el límite de latencia': 'router: ignores the latency limit',
}
export const faultName = (label: string) => FAULT[label] ?? label
/** Nothing is drawn as a score when the project has no report of its own. */
export const mutationScore = (lab: OfficeLab | null | undefined) =>
  lab && lab.mutation.total > 0 ? `${lab.mutation.caught}/${lab.mutation.total}` : '—'
export const faultStatus = (status: string) => (status === 'detectada' ? 'caught' : 'escaped')
