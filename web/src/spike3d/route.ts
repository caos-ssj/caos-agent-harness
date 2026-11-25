import type { OfficeOrchestration, OrchestrationPlan, Task } from '../api'
import { treeNodes, type TreeNode } from './MachinesRun'
import { titleOf } from './labData'
import { activeSeats } from './seats'

/** What is on the table: a plan running, one that ended and waits for your decision, a draft, or an example that says so. */
export interface Route {
  kind: 'running' | 'finished' | 'draft' | 'example' | 'none'
  id: string | null
  goal: string
  leader: string
  nodes: TreeNode[]
  done: number
  busy: number
  failed: number
  /** The task that holds the result, once there is one. */
  resultTask: number | null
}

const count = (nodes: readonly TreeNode[], state: string) => nodes.filter(n => n.state === state).length

/** The plan that ended last and nobody has decided, from the engine or, after a restart, from the board itself (which keeps no order between its parts). */
export function finishedOnBoard(tasks: readonly Task[]): OfficeOrchestration | null {
  const parent = [...tasks].filter(t => t.parent_id === null && /^\s*Orchestrate:/i.test(t.text) && (t.state === 'to_review' || t.state === 'verify')).sort((a, b) => b.id - a.id)[0]
  if (!parent) return null
  const parts = tasks.filter(t => t.parent_id === parent.id).sort((a, b) => a.id - b.id)
  if (!parts.length) return null
  return {
    id: `task-${parent.id}`, phase: 'synthesizing', orchestrator: parent.agent ?? parent.queue, goal: titleOf(parent, 90), parent_id: parent.id,
    subtasks: parts.map(t => ({ id: `t${t.id}`, title: titleOf(t, 70), agent: t.agent ?? t.queue, task_id: t.id, empty: t.empty, state: t.delivered ? 'delivered' : t.status === 'discarded' ? 'cancelled' : t.status === 'sending' ? 'running' : 'queued' })),
  }
}

export function routeOf(runs: readonly OfficeOrchestration[], finished: readonly OfficeOrchestration[], draft: OrchestrationPlan | null, tasks: readonly Task[], example: boolean): Route {
  const run = runs[0] ?? null
  const ended = run ? null : finished[finished.length - 1] ?? (draft ? null : finishedOnBoard(tasks))
  const plan = run ?? ended
  if (plan) {
    const nodes = treeNodes([plan], null)
    return { kind: run ? 'running' : 'finished', id: plan.id, goal: plan.goal ?? '', leader: plan.orchestrator, nodes, done: count(nodes, 'delivered'), busy: run ? count(nodes, 'running') : 0, failed: count(nodes, 'failed') + count(nodes, 'empty'), resultTask: plan.parent_id ?? null }
  }
  if (draft && draft.subtasks.length) {
    const nodes = treeNodes([], draft)
    return { kind: 'draft', id: null, goal: draft.goal, leader: draft.orchestrator, nodes, done: 0, busy: 0, failed: 0, resultTask: null }
  }
  const empty: Route = { kind: 'none', id: null, goal: draft?.goal ?? '', leader: draft?.orchestrator ?? '', nodes: [], done: 0, busy: 0, failed: 0, resultTask: null }
  if (!example) return empty
  const seats = activeSeats().filter(q => q !== 'person')
  if (!seats.length) return empty
  const at = (i: number) => seats[i % seats.length]
  return {
    ...empty, kind: 'example', goal: 'Fix the retry bug without breaking anything', leader: at(0),
    nodes: [
      { id: 'e1', title: 'Read the code', agent: at(1), state: 'example', level: 0, parents: [] },
      { id: 'e2', title: 'Find the risks', agent: at(2), state: 'example', level: 0, parents: [] },
      { id: 'e3', title: 'Write the fix', agent: at(5), state: 'example', level: 1, parents: ['e1', 'e2'] },
      { id: 'e4', title: 'Check it', agent: at(4), state: 'example', level: 2, parents: ['e3'] },
    ],
  }
}

/** Where each part stands on the route: one column per step, its parts one over the other, in metres from the centre. */
export function routeSpots(nodes: readonly TreeNode[]): Map<string, [number, number]> {
  const levels = Math.max(1, ...nodes.map(n => n.level + 1))
  const out = new Map<string, [number, number]>()
  for (let l = 0; l < levels; l++) {
    const row = nodes.filter(n => n.level === l)
    const x = levels === 1 ? 0 : -1.75 + 3.5 * l / (levels - 1)
    const gap = row.length > 4 ? 1.9 / row.length : .52
    row.forEach((n, i) => out.set(n.id, [x, ((row.length - 1) / 2 - i) * gap]))
  }
  return out
}

const WORD: Record<string, string> = { queued: 'waits', running: 'working', delivered: 'ready', empty: 'came back empty', failed: 'failed', cancelled: 'stopped', draft: 'draft', example: 'example' }
export const stateWord = (state: string) => WORD[state] ?? state
