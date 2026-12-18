import { describe, expect, it } from 'vitest'
import type { Task } from '../api'
import { resolveLocalServers } from './localState'
import { compareText, delegationHistory, digest, isReadOnly, matches, stalledTasks, taskTitle, tookSeconds } from './labData'

const task = (over: Partial<Task>): Task => ({
  id: 1, text: '', state: 'pending', status: 'pending', queue: 'opencode', agent: null, skill: null, created: 0, sent_at: null,
  review: null, review_note: null, reviewed_at: null, delivered: false, parent_id: null, criteria: null, worktree_key: null, ...over,
})
const agents = [{ name: 'opencode', timeout: 900 }, { name: 'llama', timeout: 180, family: 'local', model: 'llama3.2:3b', working: 1, pending: 0 }] as never

describe('tareas sin respuesta', () => {
  const old = task({ id: 32, status: 'sending', state: 'sending', sent_at: 0 })
  it('solo cuenta como colgada pasado el doble del tiempo del agente', () => {
    expect(stalledTasks({ tasks: [old], agents, running_tasks: [] }, [], 1799)).toEqual([])
    expect(stalledTasks({ tasks: [old], agents, running_tasks: [] }, [], 1801).map(t => t.id)).toEqual([32])
  })
  it('una ejecución viva nunca es una colgada', () => {
    expect(stalledTasks({ tasks: [old], agents, running_tasks: [32] }, [], 1e6)).toEqual([])
    const run = { id: 'r', phase: 'delegating' as const, orchestrator: 'claude', subtasks: [{ id: 's', title: '', agent: 'opencode', state: 'running' as const, task_id: 32 }] }
    expect(stalledTasks({ tasks: [old], agents, running_tasks: [] }, [run], 1e6)).toEqual([])
  })
  it('Sala local no la cuenta como trabajo aunque el backend diga «trabajando»', () => {
    const t = task({ id: 1, queue: 'llama', agent: 'llama', status: 'sending', state: 'sending', sent_at: 0 })
    const base = {
      data: { agents, tasks: [t], running_tasks: [] } as never,
      presence: { queues: { llama: { status: 'trabajando', source: 'ejecución del harness' } } } as never,
      providers: null, overview: { stations: [{ name: 'llama', family: 'local', running: true }] } as never, runs: [],
    }
    expect(resolveLocalServers(base)[0].working).toBe(1)
    expect(resolveLocalServers({ ...base, stalled: new Set([1]) })[0]).toMatchObject({ working: 0, online: false })
  })
})

describe('memoria del tablero', () => {
  it('cuenta las delegaciones entre agentes distintos', () => {
    const tasks = [task({ id: 1, queue: 'claude' }), task({ id: 2, parent_id: 1 }), task({ id: 3, parent_id: 1 }), task({ id: 4, queue: 'claude', parent_id: 1 }), task({ id: 5, parent_id: 99 })]
    expect(delegationHistory(tasks)).toEqual([{ from: 'claude', to: 'opencode', count: 2 }])
  })
  it('reconoce lo de solo lectura y limpia el título', () => {
    expect(isReadOnly(task({ text: 'READ-ONLY audit. Do not edit any file. Find X' }))).toBe(true)
    expect(isReadOnly(task({ text: 'Orchestrate: Read-only re-audit' }))).toBe(true)
    expect(isReadOnly(task({ text: 'Arregla el router' }))).toBe(false)
    expect(taskTitle('READ-ONLY audit. Do not edit any file. Find every outdated count')).toBe('Find every outdated count')
    expect(taskTitle('READ-ONLY orchestration for the plan (PLAN.md, BRIEF.md). Two subtasks')).toContain('PLAN.md')
  })
  it('resume sin markdown', () => {
    expect(digest('## Hallazgo\n- **Uno** en [a.ts](b)')).toBe('Hallazgo Uno en a.ts')
    expect(digest(null)).toBe('')
  })
})

describe('mesa A/B', () => {
  it('reconstruye los pares desde el tablero', () => {
    const t = [task({ id: 1, text: '[TORNEO A/B · LADO A] X' }), task({ id: 2, text: '[TORNEO A/B · LADO B] X', queue: 'codex' }), task({ id: 3, text: '[TORNEO A/B · LADO A] suelto' })]
    expect(matches(t).map(m => [m.a.id, m.b.id])).toEqual([[1, 2]])
  })
  it('mide el tiempo solo si hay entrega', () => {
    expect(tookSeconds(10, [{ ts: 25, kind: 'transition', status: 'sent' }])).toBe(15)
    expect(tookSeconds(10, [])).toBeNull()
    expect(tookSeconds(null, [])).toBeNull()
  })
  it('compara línea a línea', () => {
    const r = compareText('igual\nsolo A', 'Igual \nsolo B')
    expect(r.a.map(l => l.shared)).toEqual([true, false])
    expect(r.shared).toBe(.5)
  })
})
