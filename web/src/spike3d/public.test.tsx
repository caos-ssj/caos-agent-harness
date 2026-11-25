import { parseAst } from 'rolldown/parseAst'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ActivityEvent, Task } from '../api'
import { api } from '../api'
import * as sceneMod from './Scene'
import Spike from './Spike'
import { publicEvents, publicRuns, publicTasks } from './publicView'
import { FORMATS, pickMime, stamp } from './Recorder'

const SECRET = 'Read-only. Audit someone private CV'
const task = (over: Partial<Task> = {}): Task => ({
  id: 36, text: SECRET, state: 'to_review', status: 'sent', queue: 'codex', agent: 'codex', skill: 'coder', created: 1, sent_at: 2,
  review: null, review_note: 'private note', reviewed_at: null, delivered: true, parent_id: 34, criteria: 'private criteria', worktree_key: 'wt', ...over,
})

describe('public view', () => {
  it('keeps numbers and states and drops every text', () => {
    const [t] = publicTasks([task()])
    expect(t).toMatchObject({ id: 36, state: 'to_review', queue: 'codex', parent_id: 34, text: 'Read-only research #36' })
    expect(JSON.stringify(t)).not.toMatch(/private|someone|CV/)
    expect(publicTasks([task({ text: 'Orchestrate: secret' })])[0].text).toBe('Orchestration #36')
    expect(publicTasks([task({ text: '[A/B MATCH · SIDE A] secret' })])[0].text).toBe('A/B match task #36')
    expect(publicTasks([task({ text: 'secret' })])[0].text).toBe('Task #36')
  })
  it('masks events, even of tasks it does not know, and running plans', () => {
    const ev: ActivityEvent = { ts: 1, kind: 'done', task_id: 99, text: SECRET, agent: 'codex', note: SECRET }
    expect(publicEvents([ev], [])[0]).toEqual({ ...ev, text: 'Task #99', note: '' })
    expect(JSON.stringify(publicTasks([task({ title: SECRET })]))).not.toMatch(/private|someone/)
    const run = { goal: SECRET, id: 'r', phase: 'delegating' as const, orchestrator: 'claude', subtasks: [{ id: 's', title: SECRET, agent: 'codex', state: 'running' as const, task_id: null }] }
    expect(JSON.stringify(publicRuns([run]))).not.toMatch(/private-|someone/)
    expect(publicRuns([run])[0].goal).toBe('A goal, kept private')
  })
})

describe('recorder', () => {
  it('prefers mp4 and falls back', () => {
    expect(pickMime(t => t.startsWith('video/mp4'))).toContain('video/mp4')
    expect(pickMime(t => t === 'video/webm')).toBe('video/webm')
    expect(pickMime(() => false)).toBeNull()
  })
  it('exports the three shapes', () => {
    expect(FORMATS.wide.width / FORMATS.wide.height).toBeCloseTo(16 / 9)
    expect(FORMATS.vertical.width / FORMATS.vertical.height).toBeCloseTo(9 / 16)
    expect(stamp(new Date('2026-11-24T13:05:09Z'))).toBe('2026-11-24-13-05-09')
  })
})

describe('public view in the page', () => {
  const sceneMock = { update: vi.fn(), focusPreset: vi.fn(), setInset: vi.fn(), setQuality: vi.fn(), setMeasuring: vi.fn(), setReducedMotion: vi.fn(), overview: vi.fn(), focus: vi.fn(), triggerTaskCreated: vi.fn(), triggerChangeLanded: vi.fn(), startTour: vi.fn(), stopTour: vi.fn(), setCapture: vi.fn(), redraw: vi.fn(), dispose: vi.fn() }
  beforeEach(() => {
    vi.spyOn(sceneMod, 'createScene').mockImplementation(() => sceneMock as never)
    vi.spyOn(api, 'getState').mockResolvedValue({ project: 'p', root: '/p', now: 1, agents: [], tasks: [task()], stats: { by_status: {} }, summary: { needs_you: 1 }, running: false, running_tasks: [], last_run: [], skills: [], tiers: [] } as never)
    vi.spyOn(api, 'getOfficePresence').mockResolvedValue({ queues: {}, history: [] } as never)
    vi.spyOn(api, 'getOfficeLab').mockRejectedValue(new Error('x'))
    vi.spyOn(api, 'getActivity').mockResolvedValue({ events: [{ ts: 1, kind: 'done', task_id: 36, text: SECRET, agent: 'codex', note: SECRET }] } as never)
    vi.spyOn(api, 'getRunOverview').mockRejectedValue(new Error('x'))
    vi.spyOn(api, 'getProviders').mockRejectedValue(new Error('x'))
    vi.spyOn(api, 'getOfficeOrchestration').mockResolvedValue({ runs: [] } as never)
    sceneMock.update.mockClear()
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('hides menus, sends the scene no private text and comes back with Escape', async () => {
    render(<Spike />)
    await waitFor(() => expect(JSON.stringify(sceneMock.update.mock.calls[sceneMock.update.mock.calls.length - 1])).toContain('private'))
    fireEvent.click(screen.getByTestId('settings-toggle'))
    fireEvent.click(screen.getByTestId('public-enter'))
    await waitFor(() => expect(JSON.stringify(sceneMock.update.mock.calls[sceneMock.update.mock.calls.length - 1])).not.toMatch(/private|someone/))
    expect(screen.queryByTestId('lab-equipment-bar')).toBeNull()
    expect(screen.queryByTestId('settings-toggle')).toBeNull()
    expect(screen.getByTestId('public-mark')).toHaveTextContent('LIVE BOARD · 1 TASKS · TEXT HIDDEN')
    expect(document.body.textContent).not.toMatch(/private|someone/)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByTestId('settings-toggle')).toBeInTheDocument()
  })
})

describe('language', () => {
  it('the lab speaks English: no accented text outside names, comments and data keys', () => {
    const allowed = /^(Español|Lía|Orión|LÍA|día|acompaña|ejecución del harness)$/
    const found: string[] = []
    const sources = import.meta.glob('./*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    const files = Object.entries(sources).filter(([f]) => !/\.test\./.test(f))
    expect(files.length).toBeGreaterThan(20)
    for (const [file, src] of files) {
      const walk = (n: any, inFault = false): void => {
        if (!n || typeof n !== 'object') return
        if (Array.isArray(n)) return n.forEach(x => walk(x, inFault))
        const fault = inFault || (n.type === 'VariableDeclarator' && n.id?.name === 'FAULT')
        const text = n.type === 'Literal' && typeof n.value === 'string' ? n.value : n.type === 'TemplateElement' ? n.value.cooked : n.type === 'JSXText' ? n.value : null
        if (text && !fault && /[áéíóúñ¿¡]/i.test(text) && !allowed.test(text.trim()) && !/TORNEO/.test(text)) found.push(`${file}: ${text.trim().slice(0, 60)}`)
        for (const k in n) if (k !== 'type') walk(n[k], fault)
      }
      walk(parseAst(src, { lang: file.endsWith('x') ? 'tsx' : 'ts' }))
    }
    expect(found).toEqual([])
  })
})
