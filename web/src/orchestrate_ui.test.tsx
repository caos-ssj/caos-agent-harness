import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { api, OrchestrateOptions, OrchestrationPlan, OrchestrationState, RunOverview } from './api'
import { CriticalDesk, OrchestrateBar, OrchestrationLive, waveLevels } from './components/OrchestratePanel'
import { isRoomSideQuiet, RunDeck } from './components/RunDeck'
import { RunView } from './components/RunView'

const blankOverview = (over: Partial<RunOverview> = {}): RunOverview => ({
  git_repo: true,
  agents: ['agy', 'opencode'],
  config: { verify: ['pytest'], timeout: 300, autonomous: false, verifier: 'opencode', target: 'branch' },
  landed: { branch: 'harness/landed', tip: null, base: null, entries: [], files: [], checked_out: false },
  waiting: [],
  cycles: [],
  verifiers: [],
  stations: [
    { name: 'agy', family: 'agy', tier: 'paid', model: 'gemini-4-hydrogen-high', roles: ['author'], running: false, live: null, last: null, calls: 0, failed: 0, seconds: 0, caught: null, reviewed_failing: null },
    { name: 'opencode', family: 'opencode', tier: 'free', model: 'opencode/glm-5.3-flash-free', roles: ['scout'], running: false, live: null, last: null, calls: 0, failed: 0, seconds: 0, caught: null, reviewed_failing: null },
  ],
  families: { agy: 'agy', opencode: 'opencode' },
  activity: [{ t: 1700000000, calls: 0, failed: 0, seconds: 0 }],
  shift: { since: null, landed: 0, failed: 0, rejected: 0, needs_you: 0, calls: 0, paid_calls: 0 },
  ledger: { calls: 0, paid_calls: 0, seconds: 0, accepted: 0, accepted_first_attempt: 0, agents: [] },
  tiers: {},
  ...over,
})

const agyInfo = { name: 'agy', kind: 'cli' as const, family: 'agy', model: 'gemini-4-hydrogen-high', models: ['gemini-4-hydrogen-high'], installed: true, capable: true }
const opencodeInfo = { name: 'opencode', kind: 'cli' as const, family: 'opencode', model: 'opencode/glm-5.3-flash-free', models: ['opencode/glm-5.3-flash-free'], installed: true, capable: false }

const sampleOptions: OrchestrateOptions = {
  orchestrators: [agyInfo],
  suggested: { name: 'agy', reason: 'architecture', alternatives: [] },
  default_orchestrator: 'agy',
  scouts: [{ name: 'opencode', tier: 'free', model: 'opencode/glm-5.3-flash-free', family: 'opencode' }],
  suggested_scout: 'opencode',
  pool: [agyInfo, opencodeInfo],
  installable: [],
  tiers: { agy: 'paid', opencode: 'free' },
}

const samplePlan: OrchestrationPlan = {
  goal: 'Escribir guion verificado',
  summary: 'Extraer datos primero y redactar después.',
  orchestrator: 'agy',
  orchestrator_model: 'gemini-4-hydrogen-high',
  recommended_orchestrator: 'agy',
  scout: 'opencode',
  pool: ['opencode', 'agy'],
  source: 'orchestrator',
  note: '',
  subtasks: [
    { id: 's1', title: 'Extraer métricas', agent: 'opencode', model: 'opencode/glm-5.3-flash-free', mode: 'readonly', skill: null, depends_on: [], scout: false, task: 'Leer cifras reales', criteria: 'Citar fuentes' },
    { id: 's2', title: 'Redactar guion', agent: 'agy', model: 'gemini-4-hydrogen-high', mode: 'readonly', skill: null, depends_on: ['s1'], scout: true, task: 'Escribir tweets con datos de s1', criteria: 'Sin absolutos' },
  ],
}

describe('waveLevels & CriticalDesk dependency UI', () => {
  beforeEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('computes DAG waves accurately and exits safely on cycles', () => {
    expect(waveLevels([
      { id: 's1', depends_on: [] },
      { id: 's2', depends_on: ['s1'] },
      { id: 's3', depends_on: ['s1'] },
      { id: 's4', depends_on: ['s2', 's3'] },
    ])).toEqual({ s1: 0, s2: 1, s3: 1, s4: 2 })

    const cyc = waveLevels([
      { id: 'a', depends_on: ['b'] },
      { id: 'b', depends_on: ['a'] },
    ])
    expect(typeof cyc.a).toBe('number')
    expect(typeof cyc.b).toBe('number')
  })

  it('shows wave order, guards dependency loops, and emits updated depends_on on toggle', () => {
    const onChange = vi.fn()
    render(
      <CriticalDesk
        plan={samplePlan}
        options={sampleOptions}
        skills={[]}
        canIsolate
        blocked={false}
        busy={false}
        onChange={onChange}
        onReplan={() => undefined}
        onLaunch={() => undefined}
        onDiscard={() => undefined}
      />,
    )

    expect(screen.getByRole('group', { name: 'Orden de ejecución' })).toBeInTheDocument()
    expect(screen.getByText('s1 · arranca')).toBeInTheDocument()
    expect(screen.getByText('s2 · ola 2')).toBeInTheDocument()

    // s2 already depends on s1, so making s1 wait for s2 must be blocked to prevent a cycle.
    const depsS1 = screen.getByRole('group', { name: 'Dependencias de la subtarea 1' })
    const btnWaitS2 = within(depsS1).getByRole('button', { name: /s2 · Redactar guion/ })
    expect(btnWaitS2).toBeDisabled()

    // Toggling s1 off in s2 updates depends_on cleanly.
    const depsS2 = screen.getByRole('group', { name: 'Dependencias de la subtarea 2' })
    const btnWaitS1 = within(depsS2).getByRole('button', { name: /s1 · Extraer métricas/ })
    expect(btnWaitS1).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(btnWaitS1)
    expect(onChange).toHaveBeenCalledTimes(1)
    const nextPlan = onChange.mock.calls[0][0] as OrchestrationPlan
    expect(nextPlan.subtasks[1].depends_on).toEqual([])
  })
})

describe('OrchestrationLive progress, live steps & waiting reasons', () => {
  beforeEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders orchestrator phases, live station step, dependency waits, and single-lane queue hints', async () => {
    const liveOverview = blankOverview({
      stations: [
        {
          name: 'opencode',
          family: 'opencode',
          tier: 'free',
          model: 'opencode/glm-5.3-flash-free',
          roles: ['scout'],
          running: true,
          live: { task_id: 12, text: 'Revisar cifras', step: 'tool · grep metrics', started_at: Date.now() / 1000 - 10 },
          last: null,
          calls: 0,
          failed: 0,
          seconds: 0,
          caught: null,
          reviewed_failing: null,
        },
        {
          name: 'agy',
          family: 'agy',
          tier: 'paid',
          model: 'gemini-4-hydrogen-high',
          roles: ['author'],
          running: true,
          live: null,
          last: null,
          calls: 0,
          failed: 0,
          seconds: 0,
          caught: null,
          reviewed_failing: null,
        },
      ],
    })
    vi.spyOn(api, 'getRunOverview').mockResolvedValue(liveOverview)

    const baseSub = { skill: null, depends_on: [], tried: [], check: null, race: [], brief: '', scout_ms: null, scout_cached: false, result: '', error: '', note: '', worktree: null, diff: '', duration_ms: null, scout: false, task: 'hacer', criteria: 'ok' }
    const orch: OrchestrationState = {
      orchestrator: 'agy',
      orchestrator_model: 'gemini-4-hydrogen-high',
      goal: 'Producir contenido',
      summary: '',
      phase: 'delegating',
      parent_id: null,
      synthesis: '',
      cap: { calls: 7, minutes: 60 }, calls: 1, capped: '',
      subtasks: [
        { ...baseSub, id: 's1', task_id: 12, title: 'Auditar fuente', agent: 'opencode', model: 'opencode/glm-5.3-flash-free', mode: 'readonly', state: 'running', elapsed_ms: 1000 },
        { ...baseSub, id: 's2', task_id: 13, title: 'Hacer pass 2', agent: 'opencode', model: 'opencode/glm-5.3-flash-free', mode: 'readonly', state: 'queued', elapsed_ms: 0 },
        { ...baseSub, id: 's3', task_id: 14, title: 'Redactar cierre', agent: 'agy', model: 'gemini-4-hydrogen-high', mode: 'isolated', depends_on: ['s1'], state: 'queued', elapsed_ms: 0 },
      ],
    }

    render(<OrchestrationLive orch={orch} live onOpenTask={() => undefined} onStop={() => undefined} />)

    expect(screen.getByText('Subagentes 0/3')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('tool · grep metrics')).toBeInTheDocument())
    expect(screen.getByText(/En cola: opencode está con s1 y hace una subtarea a la vez/)).toBeInTheDocument()
    expect(screen.getByText(/Espera a s1 \(opencode\)/)).toBeInTheDocument()
  })
})

describe('Room side quiet mode & RunView embedded', () => {
  beforeEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('detects quiet overview, collapses empty panels, and marks .view.room data-side-quiet="true"', async () => {
    const quiet = blankOverview()
    expect(isRoomSideQuiet(quiet)).toBe(true)
    expect(isRoomSideQuiet(blankOverview({
      stations: [{ ...quiet.stations[0], running: true }],
    }))).toBe(false)

    vi.spyOn(api, 'getRunOverview').mockResolvedValue(quiet)

    const { container } = render(
      <div className="view room pane-talk">
        <div className="room-main" />
        <aside className="room-side" aria-label="Verificación">
          <RunDeck />
          <RunView embedded />
        </aside>
      </div>,
    )

    await waitFor(() => {
      expect(screen.getByText('sin novedades')).toBeInTheDocument()
      expect(screen.getByText(/Nada que verificar todavía/)).toBeInTheDocument()
      const room = container.querySelector('.view.room') as HTMLElement
      expect(room.dataset.sideQuiet).toBe('true')
    })
    expect(screen.queryByRole('tablist', { name: 'Secciones de verificación' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Pulso de actividad en vivo')).not.toBeInTheDocument()
  })

  it('expands .view.room data-side-quiet="false" and reveals populated tabs when a cycle exists', async () => {
    const active = blankOverview({
      cycles: [{
        id: 'c1',
        key: 'wt-1',
        at: 1700000000,
        author: 'agy',
        status: 'ready',
        reason: 'ok',
        target: 'branch',
        tasks: [1],
        returned: false,
        review: { verifier: 'opencode', verdict: 'approve', reason: 'ok', seconds: 1, files: ['a.ts'], checked: ['a.ts'], findings: [] },
        landing: { status: 'merged', reason: 'clean', files: ['a.ts'], verify: null, commit: 'abcdef12', tree: '12345678' },
      }],
    })
    expect(isRoomSideQuiet(active)).toBe(false)
    vi.spyOn(api, 'getRunOverview').mockResolvedValue(active)

    const { container } = render(
      <div className="view room pane-talk">
        <div className="room-main" />
        <aside className="room-side" aria-label="Verificación">
          <RunDeck />
          <RunView embedded />
        </aside>
      </div>,
    )

    await waitFor(() => expect(screen.getByRole('tab', { name: /Ciclos \(1\)/ })).toBeInTheDocument())
    const room = container.querySelector('.view.room') as HTMLElement
    expect(room.dataset.sideQuiet).toBe('false')
    expect(screen.queryByRole('tab', { name: 'Revisores' })).not.toBeInTheDocument()
  })
})

describe('OrchestrateBar collapsible drawer', () => {
  beforeEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('collapses the orchestration bar to a single-line summary and expands back on toggle', () => {
    const toggle = vi.fn()
    const props = {
      options: sampleOptions,
      orchestrator: 'agy',
      orchestratorModel: 'gemini-4-hydrogen-high',
      pool: ['opencode'],
      agentModels: {},
      onOrchestrator: () => undefined,
      onOrchestratorModel: () => undefined,
      onPool: () => undefined,
      onAgentModel: () => undefined,
      scout: 'auto',
      onScout: () => undefined,
      onAdd: () => undefined,
      adding: null,
      onToggleCollapse: toggle,
    }

    const { rerender } = render(<OrchestrateBar {...props} collapsed={false} />)
    expect(screen.getByLabelText('Orquestador')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Ocultar/ }))
    expect(toggle).toHaveBeenCalledTimes(1)

    rerender(<OrchestrateBar {...props} collapsed />)
    expect(screen.queryByLabelText('Orquestador')).not.toBeInTheDocument()
    expect(screen.getByText(/1 subagentes \(opencode\)/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Configurar/ }))
    expect(toggle).toHaveBeenCalledTimes(2)
  })
})
