import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type Agent, type OfficeLab, type ProvidersResponse } from '../api'
import { GuideTour, STOPS } from './GuideTour'
import { TOOL } from './names'
import { AgentsConsole, ConnectionsConsole, ExpertsConsole, agentRows } from './TeamConsole'
import { queues, type FigureState, type Queue } from './Cast'

const agent = (over: Partial<Agent>): Agent => ({ name: 'codex', system: null, command: 'codex', timeout: 1, pending: 0, working: 0, family: 'codex', model: 'm', installed: true, readonly_enforced: true, cost: 'paid', ...over })
const people = Object.fromEntries(queues.map(q => [q, { pose: 'idle' } as unknown as FigureState])) as Record<Queue, FigureState>
const lab = { trust: [{ skill: 'qa', agent: 'codex', decided: 4, first_pass: 3, redos: 1, open: 2, rate: .75, lower: .3, upper: .95, median_seconds: 1 }, { skill: '', agent: 'codex', decided: 1, first_pass: 1, redos: 0, open: 0, rate: 1, lower: .2, upper: 1, median_seconds: 1 }] } as unknown as OfficeLab

beforeEach(() => { vi.restoreAllMocks(); localStorage.clear() })
afterEach(cleanup)

describe('the team', () => {
  it('adds up what each agent was accepted for, and says when nothing was decided', () => {
    const rows = agentRows([agent({}), agent({ name: 'claude', family: 'claude' })], lab)
    expect(rows.find(r => r.queue === 'codex')).toMatchObject({ decided: 5, first: 4, open: 2 })
    const ask = vi.fn()
    render(<AgentsConsole agents={[agent({}), agent({ name: 'claude', family: 'claude', readonly_enforced: false, installed: false })]} lab={lab} people={people} onAgent={() => {}} onAsk={ask} />)
    expect(screen.getByText('80% accepted at first try, of 5')).toBeTruthy()
    expect(screen.getByText('nothing decided yet')).toBeTruthy()
    expect(screen.getByText('read-only is only asked')).toBeTruthy()
    expect(screen.getByText('not installed')).toBeTruthy()
    fireEvent.click(screen.getAllByText('Give a task')[0])
    expect(ask).toHaveBeenCalledTimes(1)
  })
  it('finds an expert and hands it to the command bar', async () => {
    vi.spyOn(api, 'getSkillEvidence').mockResolvedValue({ skills: [], min_decided: 1, min_evidence_tasks: 1 })
    const ask = vi.fn()
    render(<ExpertsConsole skills={[{ name: 'qa', description: 'tests', category: 'Quality' }, { name: 'writer', description: 'notes', category: 'Docs' }]} onAsk={ask} />)
    await screen.findByText('0 have been used on this board')
    fireEvent.change(screen.getByLabelText('Find an expert'), { target: { value: 'test' } })
    expect(screen.queryByText('writer')).toBeNull()
    fireEvent.click(screen.getByText('Use'))
    expect(ask).toHaveBeenCalledWith('qa')
  })
  it('counts as ready only what was read as ready, and shows no key', async () => {
    vi.spyOn(api, 'getTools').mockResolvedValue({ tools: [{ id: 'a', name: 'Git Worktrees', kind: 'tool', status: 'online', summary: 's', shareable: true }, { id: 'b', name: 'Drive', kind: 'team', status: 'optional', summary: 's', shareable: true }] })
    const providers = { providers: [{ id: 'openai', name: 'OpenAI', type: 'cloud', status: 'missing_key', description: 'd', key_masked: 'sk-…123' }], clis: [{ id: 'codex', label: 'OpenAI Codex', account: 'yours', installed: true, added: true, command: 'codex' }], ollama_hosts: [{ id: 'l', label: 'Local Ollama', url: 'u', online: false }] } as unknown as ProvidersResponse
    const { container } = render(<ConnectionsConsole providers={providers} onManage={() => {}} />)
    await screen.findByText('Git Worktrees')
    expect(container.querySelector('.lab-hero strong')?.textContent).toBe('2 / 5')
    expect(container.textContent).not.toContain('sk-')
    expect(screen.getByText('no key')).toBeTruthy()
  })
})

describe('the guided tour', () => {
  it('passes by tools that exist, once each, and says what each one gives', () => {
    const ids = STOPS.map(s => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const s of STOPS) if (s.id !== 'open' && s.id !== 'close') expect(TOOL[s.id].gets).toBe(s.gets)
  })
  it('is driven with the keyboard and ends by itself at the last stop', () => {
    const go = vi.fn(), end = vi.fn()
    const { rerender } = render(<GuideTour at={0} playing={false} onGo={go} onPlay={() => {}} onEnd={end} />)
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(go).toHaveBeenCalledWith(1)
    rerender(<GuideTour at={STOPS.length - 1} playing={false} onGo={go} onPlay={() => {}} onEnd={end} />)
    fireEvent.click(screen.getByText('Finish'))
    expect(end).toHaveBeenCalledTimes(1)
  })
})
