import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type AgentLive, type PrPreview } from '../api'
import { DraftPr } from './DraftPr'
import { LiveWork, Spent, liveLine } from './LiveWork'
import { treeNodes } from './MachinesRun'
import { MemoryConsole } from './MemoryConsole'
import { EMPTY_PLAN, PlanConsole } from './PlanConsole'
import { api as seatApi } from './seats'

const live = (over: Partial<AgentLive> = {}): AgentLive => ({ now: 'Reading src/a.py', at: 1, steps: 3, files: ['src/a.py'], tokens_in: 1000, tokens_out: 20, started: 1, reports: true, ...over })

beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear() })
afterEach(cleanup)

describe('work in sight', () => {
  it('says what the tool reports, and that it reports nothing when it does not', () => {
    expect(liveLine(live())).toBe('Reading src/a.py')
    expect(liveLine(live({ reports: false }))).toBe('Working, it does not report its steps')
    expect(liveLine(undefined)).toBeNull()
  })
  it('stops an agent only after a second yes', async () => {
    const stop = vi.spyOn(seatApi, 'stopAgent').mockResolvedValue({ stopped: true, agent: 'codex', part: null })
    render(<LiveWork agent="codex" name="Kira" live={live()} blocked={null} />)
    fireEvent.click(screen.getByText('Stop Kira…'))
    expect(stop).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Confirm: stop Kira'))
    await waitFor(() => expect(stop).toHaveBeenCalledWith('codex'))
    expect(await screen.findByText('Kira was stopped.')).toBeTruthy()
  })
  it('shows what a plan spent of what it was allowed, and what was tried before', () => {
    render(<Spent plan={{ id: 'r', calls: 3, cap: { calls: 7, minutes: 60 }, minutes: 4.6, capped: '' }} />)
    expect(screen.getByText('3 of 7 calls · 4 of 60 minutes')).toBeTruthy()
    const run = { id: 'r', phase: 'delegating', orchestrator: 'claude', subtasks: [{ id: 's1', title: 't', agent: 'codex', state: 'running', task_id: 1, tried: [{ agent: 'claude', why: 'failed' }, { agent: 'claude', why: 'failed' }] }] } as never
    expect(treeNodes([run], null)[0].tried).toMatch(/^2 attempts before: /)
  })
})

describe('limits of a plan', () => {
  const plan = { ...EMPTY_PLAN, goal: 'g', orchestrator: 'claude', subtasks: [{ id: 's1', title: 'a', agent: 'claude', mode: 'readonly' as const, skill: null, depends_on: [], task: 'a long enough task', criteria: 'c', scout: false }] }
  it('always has a cap, the person can change it, and the summary says it', async () => {
    const onPlan = vi.fn()
    vi.spyOn(seatApi, 'suggestAgents').mockResolvedValue({ agents: [{ agent: 'codex', family: 'codex', why: 'accepted at first try 5 of 5, free', held: true, lower: .5, decided: 5, tier: 'free' }] })
    render(<PlanConsole plan={plan} onPlan={onPlan} agents={new Set(['claude', 'codex'])} blocked={null} busy={false} message={null} onPropose={() => {}} onLaunch={() => {}} canSuggest />)
    expect((screen.getByLabelText('Calls at most') as HTMLInputElement).value).toBe('3')
    fireEvent.change(screen.getByLabelText('Calls at most'), { target: { value: '500' } })
    expect(onPlan.mock.calls[onPlan.mock.calls.length - 1][0].cap).toEqual({ calls: 80, minutes: 60 })
    expect(await screen.findByText(/accepted at first try 5 of 5, free/)).toBeTruthy()
    fireEvent.click(screen.getByTestId('plan-launch'))
    expect(screen.getByTestId('plan-summary').textContent).toContain('never above 3')
  })
})

describe('memory', () => {
  it('keeps nothing by itself', async () => {
    const note = { id: 4, text: 'the suite needs python 3.12', state: 'offered' as const, task: 9, at: 1 }
    vi.spyOn(api, 'getNotes').mockResolvedValue({ kept: [], offered: [note] })
    const decide = vi.spyOn(api, 'decideNote').mockResolvedValue({ kept: [{ ...note, state: 'kept' }], offered: [] })
    render(<MemoryConsole blocked={null} />)
    await screen.findByText('the suite needs python 3.12')
    expect(decide).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Keep'))
    await waitFor(() => expect(decide).toHaveBeenCalledWith(4, true))
    expect(await screen.findByText('Let go')).toBeTruthy()
  })
})

describe('draft pull request', () => {
  const p: PrPreview = { ready: true, why: '', branch: 'harness/landed', tip: 'abc', base: 'main', remote: { name: 'origin', url: 'https://example.test/r' }, commits: [{ sha: '1', title: 'x' }], files: ['a'], title: 'T', body: 'B' }
  it('looks first, publishes what was looked at and only after a second yes', async () => {
    vi.spyOn(api, 'previewPr').mockResolvedValue(p)
    const publish = vi.spyOn(api, 'publishPr').mockResolvedValue({ url: 'https://example.test/pull/7', branch: 'harness/landed', draft: true, existed: false })
    render(<DraftPr blocked={null} />)
    fireEvent.click(screen.getByText('Prepare a draft pull request…'))
    fireEvent.click(await screen.findByText('Publish the draft…'))
    expect(publish).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Confirm: publish this draft'))
    await waitFor(() => expect(publish).toHaveBeenCalledWith('abc', 'T', 'B'))
    expect(await screen.findByText('The draft is open.')).toBeTruthy()
  })
  it('says why it cannot', async () => {
    vi.spyOn(api, 'previewPr').mockResolvedValue({ ...p, ready: false, why: 'this repository has no remote' })
    render(<DraftPr blocked={null} />)
    fireEvent.click(screen.getByText('Prepare a draft pull request…'))
    expect(await screen.findByText('Not possible now: this repository has no remote.')).toBeTruthy()
  })
})
