import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type OfficeLab, type RunOverview, type SkillEvidence, type Task } from '../api'
import { trials } from './labData'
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
    expect(lockReading([], new Set(), 0, overview({ cycles: [cycle('a', 'ready'), cycle('b', 'verify_failed'), cycle('c', 'empty')] })).blocked.map(b => b.key)).toEqual(['b'])
  })
  it('spends nothing before the author is named and the check confirmed', async () => {
    const run = vi.spyOn(api, 'runCycle').mockResolvedValue({ status: 'ready', reason: '' } as never)
    render(<LockConsole tasks={[]} running={new Set()} queued={0} overview={overview()} blocked={null} onChanged={async () => undefined} />)
    expect((screen.getByText('Check…') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Who made wt-7'), { target: { value: 'codex' } })
    fireEvent.click(screen.getByText('Check…'))
    expect(run).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Confirm'))
    await waitFor(() => expect(run).toHaveBeenCalledWith('wt-7', 'codex'))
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

describe('calibration', () => {
  it('compares one pair: runs by another agent or another expert are left out', () => {
    const t = trials([
      task({ id: 1, queue: 'claude', text: '[A/B MATCH · SIDE A] same' }), task({ id: 2, text: '[A/B MATCH · SIDE B] same' }),
      task({ id: 3, queue: 'haiku', skill: 'qa', text: '[A/B MATCH · SIDE A] same' }), task({ id: 4, queue: 'haiku', text: '[A/B MATCH · SIDE A] same' }),
    ])[0]
    expect([t.a.map(x => x.id), t.b.map(x => x.id)]).toEqual([[4], [2]])
  })
  it('creates two tasks per run, only after the confirmation that states how many', async () => {
    let id = 0
    const add = vi.spyOn(api, 'addTask').mockImplementation(async () => ({ id: ++id }) as never)
    const run = vi.spyOn(api, 'runTask').mockResolvedValue({} as never)
    render(<MatchConsole tasks={[]} agents={new Set(['claude', 'codex'])} stalled={new Set()} blocked={null} prompt="same" onPrompt={() => {}} onLaunched={async () => undefined} onTray={() => {}} />)
    fireEvent.click(screen.getByText('3'))
    fireEvent.click(screen.getByTestId('ab-launch-btn'))
    expect(add).not.toHaveBeenCalled()
    expect(screen.getByTestId('ab-launch-btn').textContent).toBe('Confirm 6 tasks')
    fireEvent.click(screen.getByTestId('ab-launch-btn'))
    await waitFor(() => expect(run).toHaveBeenCalledTimes(6))
    expect(add.mock.calls.map(c => c[0].text.slice(0, 20))).toEqual(Array.from({ length: 3 }, () => ['[A/B MATCH · SIDE A]', '[A/B MATCH · SIDE B]']).flat())
  })
})
