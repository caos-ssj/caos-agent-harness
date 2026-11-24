import { describe, expect, it } from 'vitest'
import type { Agent, OfficeOrchestration, OrchestrationPlan, Task } from '../api'
import type { Pose, Queue } from './Cast'
import { rackModules, treeNodes } from './MachinesRun'
import { sideStage } from './MachinesTest'

const task = (over: Partial<Task>) => ({ id: 1, text: '', state: 'pending', status: 'pending', queue: 'claude', delivered: false, review: null, ...over }) as Task
const agent = (over: Partial<Agent>) => ({ name: 'claude', system: null, command: 'x', timeout: 1, pending: 0, working: 0, ...over }) as Agent
const sub = (id: string, depends_on: string[] = []) => ({ id, title: id, agent: 'claude', mode: 'readonly', skill: null, depends_on, task: 't', criteria: '', scout: false })

describe('A/B arena', () => {
  it('draws the state of the board, never a score', () => {
    expect(sideStage(null)).toEqual({ step: 0, label: '—' })
    expect(sideStage(task({})).label).toBe('queued')
    expect(sideStage(task({ status: 'sending', state: 'sending' })).label).toBe('running')
    expect(sideStage(task({ status: 'sent', state: 'to_review', delivered: true })).label).toBe('delivered')
    expect(sideStage(task({ status: 'sent', state: 'ok', delivered: true })).step).toBe(4)
  })
  it('a returned side stays below a delivered one', () => {
    expect(sideStage(task({ status: 'sent', state: 'redo', delivered: true })).step).toBeLessThan(3)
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

describe('hung racks', () => {
  const poses = { claude: 'attention' } as Record<Queue, Pose>
  it('one module per agent model; local models stay in the local room', () => {
    const modules = rackModules([agent({ model: 'm1', working: 1 }), agent({ name: 'qwen' }), agent({ name: 'codex', test: true })], poses)
    expect(modules.map(m => m.model)).toEqual(['m1', 'plain command'])
    expect(modules[0].needsYou).toBe(true)
  })
  it('does not count as work what nobody is running', () => {
    const dead = [task({ id: 7, agent: 'claude', status: 'sending', state: 'sending' })]
    expect(rackModules([agent({ working: 1 })], poses, dead, new Set([7]))[0].working).toBe(0)
    expect(rackModules([agent({ working: 1 })], poses, dead, new Set())[0].working).toBe(1)
  })
  it('never shows more than six', () => {
    expect(rackModules(Array.from({ length: 9 }, (_, i) => agent({ name: `a${i}` })), poses)).toHaveLength(6)
  })
})
