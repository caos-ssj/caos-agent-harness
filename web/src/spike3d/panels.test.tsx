import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type OfficeLab, type RunOverview, type SkillEvidence, type Task } from '../api'
import { CommandBar } from './CommandBar'
import { trials } from './labData'
import { globeNodes, globeSpots } from './LivingTable'
import { api as seatApi } from './seats'
import { LockConsole } from './LockConsole'
import { lockReading } from './LivingRun'
import { TrustConsole, safest } from './TrustConsole'
import { MatchConsole } from './WorkConsoles'

const pair = (over: Partial<SkillEvidence>): SkillEvidence => ({ skill: 'qa', agent: 'codex', decided: 20, first_pass: 18, redos: 2, open: 0, rate: .9, lower: .70, upper: .97, median_seconds: 40, ...over })
const task = (over: Partial<Task>): Task => ({ id: 1, text: 't', queue: 'codex', state: 'to_review', status: 'sent', delivered: true, sent_at: 1, created: 1, agent: null, skill: null, ...over } as Task)
const overview = (over: object = {}): RunOverview => ({
  git_repo: true, cycles: [], landed: { branch: 'harness/landed', tip: null, base: null, checked_out: false, files: [], entries: [] }, verifiers: [],
  waiting: [{ key: 'wt-7', branch: 'b', created_at: 1, last: null }], agents: ['codex', 'claude'], config: { verify: ['pytest'], timeout: 1, autonomous: false, verifier: null, target: 't' }, ...over,
} as unknown as RunOverview)

beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear() })
afterEach(cleanup)

describe('trust', () => {
  it('recommends by the worst plausible case, and nobody while intervals are wide', () => {
    expect(safest([pair({ agent: 'claude', decided: 1, first_pass: 1, rate: 1, lower: .21, upper: 1 })])).toBeNull()
    expect(safest([pair({ lower: .70 }), pair({ agent: 'claude', rate: .95, lower: .75, upper: .99 })])?.agent).toBe('claude')
  })
  it('says there is no sample instead of showing a percentage', () => {
    vi.spyOn(api, 'getRouter').mockRejectedValue(new Error('x'))
    render(<TrustConsole lab={{ trust: [pair({ decided: 0, first_pass: 0, open: 3 })] } as unknown as OfficeLab} onAgent={() => {}} onCalibrate={() => {}} />)
    expect(screen.getByText('Nothing decided yet')).toBeTruthy()
    expect(screen.getByText('nothing decided · 3 open')).toBeTruthy()
  })
})

describe('lock', () => {
  it('a check that passed but did not land is not a stop; one that failed is', () => {
    const cycle = (key: string, status: string) => ({ key, status, reason: 'r', at: 1 })
    expect(lockReading([], new Set(), 0, overview({ waiting: ['a', 'b', 'c'].map(key => ({ key })), cycles: [cycle('a', 'ready'), cycle('b', 'verify_failed'), cycle('c', 'empty'), cycle('gone', 'rejected')] })).blocked.map(b => b.key)).toEqual(['b'])
  })
  it('spends nothing before the author is named and the check confirmed', async () => {
    const run = vi.spyOn(api, 'runCycle').mockResolvedValue({ status: 'ready', reason: '' } as never)
    render(<LockConsole tasks={[]} running={new Set()} queued={0} overview={overview()} blocked={null} onChanged={async () => undefined} />)
    expect((screen.getByText('Check…') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Who made wt-7'), { target: { value: 'codex' } })
    fireEvent.click(screen.getByText('Check…'))
    expect(run).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Confirm'))
    await waitFor(() => expect(run).toHaveBeenCalledWith('wt-7', 'codex', false))
    await screen.findByText('wt-7: passed, ready to land')
  })
  it('undoes exactly the commit on top, after confirming', async () => {
    const undo = vi.spyOn(api, 'undoLanded').mockResolvedValue({ ok: true, reason: '' })
    const entries = [{ commit: 'aaaaaaaa1', at: 1 }, { commit: 'bbbbbbbb2', at: 2 }].map(e => ({ ...e, worktree: null, reviewed_by: 'claude', verified: 'x', intact: true, foreign: false }))
    render(<LockConsole tasks={[]} running={new Set()} queued={0} overview={overview({ landed: { ...overview().landed, entries } })} blocked={null} onChanged={async () => undefined} />)
    fireEvent.click(screen.getByText('Undo bbbbbbbb…'))
    expect(undo).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Confirm'))
    await waitFor(() => expect(undo).toHaveBeenCalledWith('bbbbbbbb2'))
  })
})

describe('landing', () => {
  it('a change that passed is landed with its own confirmation, and discarding says it cannot be undone', async () => {
    const run = vi.spyOn(api, 'runCycle').mockResolvedValue({ status: 'landed', reason: '' } as never)
    render(<LockConsole tasks={[]} running={new Set()} queued={0} overview={overview({ waiting: [{ key: 'wt-7', branch: 'b', created_at: 1, last: 'ready' }] })} blocked={null} onChanged={async () => undefined} />)
    fireEvent.change(screen.getByLabelText('Who made wt-7'), { target: { value: 'codex' } })
    fireEvent.click(screen.getByText('Land…'))
    fireEvent.click(screen.getByText('Confirm'))
    await waitFor(() => expect(run).toHaveBeenCalledWith('wt-7', 'codex', true))
    await screen.findByText('wt-7: landed')
    fireEvent.click(screen.getByText('Discard…'))
    expect(screen.getByText(/cannot be undone/)).toBeTruthy()
  })
  it('a confirmation that was open sends nothing once the connection is lost', () => {
    const undo = vi.spyOn(api, 'undoLanded')
    const entries = [{ commit: 'aaaaaaaa1', at: 1, worktree: null, reviewed_by: null, verified: null, intact: true, foreign: false }]
    const view = (blocked: string | null) => <LockConsole tasks={[]} running={new Set()} queued={0} overview={overview({ landed: { ...overview().landed, entries } })} blocked={blocked} onChanged={async () => undefined} />
    const { rerender } = render(view(null))
    fireEvent.click(screen.getByText('Undo aaaaaaaa…'))
    rerender(view('No connection'))
    expect(screen.queryByText('Confirm')).toBeNull()
    expect(undo).not.toHaveBeenCalled()
  })
})

describe('command bar', () => {
  const bar = (over: object = {}) => <CommandBar agents={new Set(['claude', 'codex'])} roster={[]} skills={[]} blocked={null} ask={null} onPlan={() => {}} onCreated={async () => undefined} onOpen={() => {}} {...over} />
  it('creates and runs only after the second yes', async () => {
    const add = vi.spyOn(seatApi, 'addTask').mockResolvedValue({ id: 9 } as never)
    const run = vi.spyOn(seatApi, 'runTask').mockResolvedValue({ started: true, id: 9 })
    render(bar({ ask: { n: 1, target: 'codex', text: 'do it' } }))
    fireEvent.click(screen.getByTestId('command-run'))
    expect(add).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('command-run'))
    await waitFor(() => expect(run).toHaveBeenCalledWith(9))
    expect(add.mock.calls[0][0]).toMatchObject({ text: 'do it', queue: 'codex', research: true })
  })
  it('says the real reason when the task exists but did not start', async () => {
    vi.spyOn(seatApi, 'addTask').mockResolvedValue({ id: 9 } as never)
    vi.spyOn(seatApi, 'runTask').mockRejectedValue(new Error('codex is busy with another task'))
    render(bar({ ask: { n: 1, target: 'codex', text: 'do it' } }))
    fireEvent.click(screen.getByTestId('command-run'))
    fireEvent.click(screen.getByTestId('command-run'))
    await screen.findByText('#9 was created and waits: codex is busy with another task.')
  })
  it('a goal opens as a plan and creates nothing', () => {
    const add = vi.spyOn(seatApi, 'addTask')
    const onPlan = vi.fn()
    render(bar({ onPlan, ask: { n: 1, target: '#plan', text: 'a goal' } }))
    fireEvent.click(screen.getByTestId('command-run'))
    expect(onPlan).toHaveBeenCalledWith('a goal')
    expect(add).not.toHaveBeenCalled()
  })
})

describe('globe', () => {
  const node = (id: string, level: number, parents: string[] = []) => ({ id, title: id, agent: 'codex', state: 'queued', level, parents })
  it('every wave is a parallel further north, and nodes stay on the sphere', () => {
    const spots = globeSpots([node('a', 0), node('b', 0), node('c', 1, ['a'])])
    expect(spots.get('c')![1]).toBeGreaterThan(spots.get('a')![1])
    const r = [...spots.values()].map(p => Math.hypot(...p).toFixed(4))
    expect(new Set(r).size).toBe(1)
  })
  it('without a plan it holds the loose tasks: running first, never yours', () => {
    const { nodes, plan } = globeNodes([], null, [task({ id: 1, status: 'pending', delivered: false }), task({ id: 2, status: 'sending', delivered: false }), task({ id: 3, queue: 'person', status: 'pending' })], new Set([2]))
    expect(plan).toBe(false)
    expect(nodes.map(n => [n.id, n.state])).toEqual([['t2', 'running'], ['t1', 'queued']])
  })
  it('a running plan keeps its dependencies', () => {
    const run = { id: 'r', phase: 'delegating', orchestrator: 'claude', subtasks: [{ id: 's1', title: 'a', agent: 'codex', state: 'delivered', task_id: 1, depends_on: [] }, { id: 's2', title: 'b', agent: 'codex', state: 'running', task_id: 2, depends_on: ['s1'] }] }
    expect(globeNodes([run as never], null, [], new Set()).nodes.map(n => [n.level, n.parents])).toEqual([[0, []], [1, ['s1']]])
  })
})

describe('calibration', () => {
  it('compares one pair: runs by another agent or another expert are left out', () => {
    const t = trials([
      task({ id: 1, queue: 'claude', text: '[A/B MATCH · SIDE A] same' }), task({ id: 2, text: '[A/B MATCH · SIDE B] same' }),
      task({ id: 3, queue: 'haiku', skill: 'qa', text: '[A/B MATCH · SIDE A] same' }), task({ id: 4, queue: 'haiku', text: '[A/B MATCH · SIDE A] same' }),
    ])[0]
    expect([t.a.map(x => x.id), t.b.map(x => x.id)]).toEqual([[1], [2]])   // 3 and 4 wait for a rival: a run never counts alone
  })
  it('creates two tasks per run, only after the confirmation that states how many', async () => {
    let id = 0
    const add = vi.spyOn(api, 'addTask').mockImplementation(async () => ({ id: ++id }) as never)
    const run = vi.spyOn(api, 'runTasks').mockResolvedValue({ accepted: [] })
    render(<MatchConsole tasks={[]} agents={new Set(['claude', 'codex'])} stalled={new Set()} blocked={null} prompt="same" onPrompt={() => {}} onLaunched={async () => undefined} onTray={() => {}} />)
    fireEvent.click(screen.getByText('3'))
    fireEvent.click(screen.getByTestId('ab-launch-btn'))
    expect(add).not.toHaveBeenCalled()
    expect(screen.getByTestId('ab-launch-btn').textContent).toBe('Confirm 6 tasks')
    fireEvent.click(screen.getByTestId('ab-launch-btn'))
    await waitFor(() => expect(run).toHaveBeenCalledWith([1, 2, 3, 4, 5, 6]))   // one request: the engine runs each agent's tasks in turn
    expect(add.mock.calls.map(c => c[0].text.slice(0, 20))).toEqual(Array.from({ length: 3 }, () => ['[A/B MATCH · SIDE A]', '[A/B MATCH · SIDE B]']).flat())
  })
})
