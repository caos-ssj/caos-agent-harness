import { describe, expect, it } from 'vitest'
import type { OfficeOrchestration, OrchestrationPlan, RunOverview, Task } from '../api'
import { lockReading } from './LivingRun'
import { runStage, trustRows } from './LivingTest'
import { trials } from './labData'
import { treeNodes } from './MachinesRun'

const task = (over: Partial<Task>) => ({ id: 1, text: '', state: 'pending', status: 'pending', queue: 'claude', delivered: false, review: null, ...over }) as Task
const sub = (id: string, depends_on: string[] = []) => ({ id, title: id, agent: 'claude', mode: 'readonly', skill: null, depends_on, task: 't', criteria: '', scout: false })

describe('calibration', () => {
  it('draws the state of each run, never a score', () => {
    expect(runStage(undefined)).toEqual({ reach: 0, off: false, live: false })
    expect(runStage(task({})).reach).toBeLessThan(runStage(task({ status: 'sending', state: 'sending' })).reach)
    expect(runStage(task({ status: 'sending', state: 'sending' })).live).toBe(true)
    expect(runStage(task({ status: 'sent', state: 'to_review', delivered: true }))).toEqual({ reach: 1, off: false, live: false })
    expect(runStage(task({ status: 'sent', state: 'ok', delivered: true })).off).toBe(false)
  })
  it('a returned run breaks away', () => {
    expect(runStage(task({ status: 'pending', state: 'redo', review: 'redo' })).off).toBe(true)
  })
  it('pairs the runs of a prompt in order: a run with no rival does not count', () => {
    const side = (id: number, s: string, p = 'x') => task({ id, text: `[A/B MATCH · SIDE ${s}] ${p}` })
    const out = trials([side(1, 'A'), side(2, 'A'), side(3, 'B'), side(4, 'A', 'alone'), side(6, 'A', 'y'), side(7, 'B', 'y')])
    expect(out.map(t => [t.prompt, t.a.length, t.b.length])).toEqual([['y', 1, 1], ['x', 1, 1]])
  })
})

describe('trust', () => {
  it('shows nothing it has not read', () => { expect(trustRows(null)).toEqual([]) })
})

describe('lock', () => {
  const cycle = (key: string, status: string, at: number) => ({ key, status, at, reason: 'why' })
  const overview = (over: object) => ({ waiting: [], cycles: [], landed: { entries: [] }, ...over }) as unknown as RunOverview
  it('only the last cycle of a change says if it is blocked', () => {
    const r = lockReading([], new Set(), 0, overview({ waiting: [{ key: 'k1' }, { key: 'k2' }], cycles: [cycle('k1', 'rejected', 1), cycle('k1', 'landed', 2), cycle('k2', 'rejected', 3)] }))
    expect(r.blocked.map(b => b.key)).toEqual(['k2'])
  })
  it('counts running work by what is really running', () => {
    const sending = task({ id: 7, status: 'sending', state: 'sending' })
    expect(lockReading([sending], new Set(), null, null)).toMatchObject({ running: 0, queued: null, waiting: 0, landed: 0 })
    expect(lockReading([sending], new Set([7]), 1, null).running).toBe(1)
  })
})

describe('plan tree', () => {
  const draft = { subtasks: [sub('a'), sub('b', ['a']), sub('c', ['b']), sub('d', ['a'])] } as unknown as OrchestrationPlan
  it('puts every subtask in the wave of its dependencies', () => {
    expect(treeNodes([], draft).map(n => n.level)).toEqual([0, 1, 2, 1])
  })
  it('survives a cycle and an unknown dependency', () => {
    const odd = { subtasks: [sub('a', ['b']), sub('b', ['a']), sub('c', ['ghost'])] } as unknown as OrchestrationPlan
    expect(treeNodes([], odd)).toHaveLength(3)
    expect(treeNodes([], odd)[2].level).toBe(0)
  })
  it('a running plan wins over the draft and invents no waves', () => {
    const run = { id: 'r', phase: 'delegating', orchestrator: 'claude', subtasks: [{ id: 's1', title: 't', agent: 'codex', state: 'running', task_id: 1 }] } as OfficeOrchestration
    expect(treeNodes([run], draft)).toEqual([{ id: 's1', title: 't', agent: 'codex', state: 'running', level: 0, parents: [] }])
    expect(treeNodes([], null)).toEqual([])
  })
})
