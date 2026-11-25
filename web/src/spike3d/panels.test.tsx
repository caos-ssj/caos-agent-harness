import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type OfficeLab, type RunOverview, type SkillEvidence, type Task } from '../api'
import { CommandBar } from './CommandBar'
import { trials } from './labData'
import { routeOf, routeSpots } from './route'
import { api as seatApi } from './seats'
import { LockConsole } from './LockConsole'
import { EMPTY_PLAN, fromTemplate, planProblems } from './PlanConsole'
import { PartActions } from './RouteView'
import { StalledList } from './Stalled'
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
    expect((screen.getByText('Check it…') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Who made wt-7'), { target: { value: 'codex' } })
    fireEvent.click(screen.getByText('Check it…'))
    expect(run).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Confirm'))
    await waitFor(() => expect(run).toHaveBeenCalledWith('wt-7', 'codex', false))
    await screen.findByText('wt-7: passed, ready to save')
  })
  it('undoes exactly the commit on top, after confirming', async () => {
    const undo = vi.spyOn(api, 'undoLanded').mockResolvedValue({ ok: true, reason: '' })
    const entries = [{ commit: 'aaaaaaaa1', at: 1 }, { commit: 'bbbbbbbb2', at: 2 }].map(e => ({ ...e, worktree: null, reviewed_by: 'claude', verified: 'x', intact: true, foreign: false }))
    render(<LockConsole tasks={[]} running={new Set()} queued={0} overview={overview({ landed: { ...overview().landed, entries } })} blocked={null} onChanged={async () => undefined} />)
    fireEvent.click(screen.getByText('Take back the last one…'))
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
    fireEvent.click(screen.getByText('Approve and save…'))
    fireEvent.click(screen.getByText('Confirm'))
    await waitFor(() => expect(run).toHaveBeenCalledWith('wt-7', 'codex', true))
    await screen.findByText('wt-7: saved')
    fireEvent.click(screen.getByText('Discard…'))
    expect(screen.getByText(/cannot be undone/)).toBeTruthy()
  })
  it('a confirmation that was open sends nothing once the connection is lost', () => {
    const undo = vi.spyOn(api, 'undoLanded')
    const entries = [{ commit: 'aaaaaaaa1', at: 1, worktree: null, reviewed_by: null, verified: null, intact: true, foreign: false }]
    const view = (blocked: string | null) => <LockConsole tasks={[]} running={new Set()} queued={0} overview={overview({ landed: { ...overview().landed, entries } })} blocked={blocked} onChanged={async () => undefined} />
    const { rerender } = render(view(null))
    fireEvent.click(screen.getByText('Take back the last one…'))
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

describe('route', () => {
  const part = (id: string, state = 'queued', deps: string[] = []) => ({ id, title: id, agent: 'codex', state, task_id: 1, depends_on: deps })
  const run = (over: object = {}) => ({ id: 'r', phase: 'delegating', orchestrator: 'claude', goal: 'g', parent_id: 9, subtasks: [part('s1', 'delivered'), part('s2', 'running', ['s1']), part('s3', 'queued', ['s1'])], ...over }) as never
  it('every step is a column further to the right', () => {
    const spots = routeSpots(routeOf([run()], [], null, [], false).nodes)
    expect(spots.get('s2')![0]).toBeGreaterThan(spots.get('s1')![0])
    expect(spots.get('s2')![0]).toBe(spots.get('s3')![0])
    expect(spots.get('s2')![1]).not.toBe(spots.get('s3')![1])
  })
  it('a running plan comes first, then the result that waits, then the draft', () => {
    const draft = { goal: 'd', orchestrator: 'claude', subtasks: [{ id: 'a', title: 'a', agent: 'codex', depends_on: [] }] } as never
    expect(routeOf([run()], [run({ id: 'old' })], draft, [], true)).toMatchObject({ kind: 'running', done: 1, busy: 1, resultTask: 9 })
    expect(routeOf([], [run({ id: 'old' })], draft, [], true)).toMatchObject({ kind: 'finished', id: 'old', busy: 0 })
    expect(routeOf([], [], draft, [], true)).toMatchObject({ kind: 'draft', goal: 'd' })
  })
  it('a part that came back with nothing is not counted as ready', () => {
    const r = routeOf([], [run({ subtasks: [{ ...part('s1', 'delivered'), empty: true }, part('s2', 'delivered')] })], null, [], false)
    expect(r).toMatchObject({ done: 1, failed: 1 })
    expect(r.nodes[0].state).toBe('empty')
  })
  it('with nothing it shows an example that says so, and nothing at all where examples are not wanted', () => {
    expect(routeOf([], [], null, [], true)).toMatchObject({ kind: 'example', resultTask: null })
    expect(routeOf([], [], null, [], true).nodes.every(n => n.state === 'example')).toBe(true)
    expect(routeOf([], [], null, [], false)).toMatchObject({ kind: 'none', nodes: [] })
  })
  it('after a restart the result that waits is read from the board', () => {
    const tasks = [task({ id: 5, text: 'Orchestrate: the goal', parent_id: null, state: 'to_review' }), task({ id: 6, parent_id: 5, text: 'one' }), task({ id: 7, parent_id: 5, text: 'two', status: 'discarded', delivered: false })]
    expect(routeOf([], [], null, tasks, true)).toMatchObject({ kind: 'finished', goal: 'The goal', done: 1, resultTask: 5 })
  })
})

describe('parts of a plan', () => {
  const route = routeOf([{ id: 'r', phase: 'delegating', orchestrator: 'claude', goal: 'g', parent_id: 9, subtasks: [{ id: 's1', title: 'one', agent: 'codex', state: 'failed', task_id: 3 }, { id: 's2', title: 'two', agent: 'claude', state: 'running', task_id: 4 }] } as never], [], null, [], false)
  const handlers = (over = {}) => ({ blocked: null, agents: ['codex', 'claude'], taskOf: () => 3, onTask: vi.fn(), onStop: vi.fn(async () => undefined), onAgain: vi.fn(async () => undefined), ...over })
  it('stops one only after a second yes', async () => {
    const h = handlers()
    render(<PartActions route={route} node={route.nodes[1]} h={h} />)
    fireEvent.click(screen.getByText('Stop…'))
    expect(h.onStop).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Confirm stop'))
    await waitFor(() => expect(h.onStop).toHaveBeenCalledWith('s2'))
  })
  it('gives a failed one to another agent, and says why when the engine refuses', async () => {
    const h = handlers({ onAgain: vi.fn(async () => { throw new Error('this plan is no longer handing out work') }) })
    render(<PartActions route={route} node={route.nodes[0]} h={h} />)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'claude' } })
    await screen.findByText('this plan is no longer handing out work')
    expect(h.onAgain).toHaveBeenCalledWith('s1', 'claude')
  })
})

describe('stalled', () => {
  it('each one is closed on its own, after saying what will happen', async () => {
    const close = vi.fn(async () => undefined)
    render(<StalledList tasks={[task({ id: 3, text: 'never came back' })]} blocked={null} onOpen={() => {}} onClose={close} />)
    fireEvent.click(screen.getByText('It failed…'))
    expect(close).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Confirm: it failed'))
    await waitFor(() => expect(close).toHaveBeenCalledWith(3, 'fail'))
  })
})

describe('templates', () => {
  it('a checked change is read, written apart and checked by another agent, with the skills this project has', () => {
    const parts = fromTemplate('change', 'fix the retry', ['claude', 'codex', 'haiku'], 'claude', [{ name: 'qa' }])
    expect(parts.map(p => [p.agent, p.mode, p.depends_on, p.skill])).toEqual([['codex', 'readonly', [], null], ['haiku', 'isolated', ['s1'], null], ['claude', 'readonly', ['s2'], 'qa']])
    expect(planProblems({ ...EMPTY_PLAN, goal: 'fix the retry', subtasks: parts }, ['claude', 'codex', 'haiku'])).toEqual([])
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
