import { afterEach, describe, expect, it, vi } from 'vitest'
import { api as raw, type StateResponse } from '../api'
import { cast, queues } from './Cast'
import { agentName } from './labData'
import { deskWork } from './LabInstallations'
import { activeSeats, api, applySeats, extraAgents, planSeats, readerSeat, resetSeats, seatOptions, seatState, toAgent, toSeat } from './seats'

afterEach(() => { resetSeats(); vi.restoreAllMocks() })
const none = new Set<string>()
const state = (...names: string[]) => ({ agents: names.map(name => ({ name })), tasks: [{ id: 1, queue: names[0], agent: names[0] }] }) as unknown as StateResponse

describe('desks of a project', () => {
  it('keeps the original cast where the agents have their names', () => {
    applySeats(['claude', 'opencode', 'pickle', 'agy', 'haiku', 'codex', 'qwen', 'llama', 'echo'])
    expect(activeSeats()).toEqual([...queues])
    expect(cast.claude.name).toBe('Kira')
    expect(extraAgents()).toEqual([])
  })
  it('seats unknown agents at free desks under their own name', () => {
    applySeats(['claude', 'gpt-writer'])
    expect(toSeat('claude')).toBe('claude')
    const desk = toSeat('gpt-writer')
    expect(desk).not.toBe('gpt-writer')
    expect(agentName(desk)).toBe('Gpt-writer')
    expect(toAgent(desk)).toBe('gpt-writer')
    expect(activeSeats()).toHaveLength(3)
  })
  it('gives a desk to a lone local agent, and only then', () => {
    expect(planSeats(['echo']).seatOf.size).toBe(1)
    expect(planSeats(['echo', 'claude']).seatOf.has('echo')).toBe(false)
  })
  it('never loses an agent beyond the sixth', () => {
    const names = Array.from({ length: 12 }, (_, i) => `a${i}`)
    applySeats(names)
    expect(activeSeats()).toHaveLength(7)
    expect(extraAgents()).toHaveLength(6)
    expect(seatOptions(none)).toHaveLength(12)
  })
  it('reads with the usual reader, or with whoever there is', () => {
    applySeats(['solo'])
    expect(toAgent(readerSeat(none)!)).toBe('solo')
    applySeats([])
    expect(readerSeat(none)).toBeNull()
    expect(activeSeats()).toEqual(['person'])
  })
  it('names go back to the originals when the agent leaves', () => {
    applySeats(['x'])
    expect(cast.claude.name).toBe('X')
    applySeats(['claude'])
    expect(cast.claude.name).toBe('Kira')
  })
})

it('translates what comes in and what goes out', async () => {
  const seated = seatState(state('x'))
  expect(seated.tasks[0].queue).toBe('claude')
  const add = vi.spyOn(raw, 'addTask').mockResolvedValue({ id: 2, queue: 'x' } as Awaited<ReturnType<typeof raw.addTask>>)
  const out = await api.addTask({ text: 'hi', queue: 'claude' })
  expect(add).toHaveBeenCalledWith({ text: 'hi', queue: 'x' })
  expect(out.queue).toBe('claude')
})

it('a desk screen only says what the board holds', () => {
  const none = { tasks: [], runningIds: new Set<number>(), events: [] }
  expect(deskWork('claude', none)).toMatchObject({ now: null, queued: 0, review: 0, accepted: 0, events: [] })
  const tasks = [{ id: 7, queue: 'claude', agent: 'claude', text: 'Fix it', status: 'sending', state: 'sending' }] as never
  const busy = deskWork('claude', { ...none, tasks, runningIds: new Set([7]) })
  expect(busy.now?.id).toBe(7)
  expect(deskWork('codex', { ...none, tasks, runningIds: new Set([7]) }).now).toBeNull()
})
