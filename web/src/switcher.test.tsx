import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import * as sceneMod from './spike3d/Scene'
import { Root } from './Root'
import Spike from './spike3d/Spike'
import { api, setBackendConnection } from './api'

const mockSceneInstance = {
  update: vi.fn(),
  focusPreset: vi.fn(),
  setInset: vi.fn(),
  setQuality: vi.fn(),
  setMeasuring: vi.fn(),
  setReducedMotion: vi.fn(),
  overview: vi.fn(),
  focus: vi.fn(),
  triggerTaskCreated: vi.fn(),
  triggerChangeLanded: vi.fn(),
  dispose: vi.fn(),
}

const baseState = {
  project: 'test-lab',
  root: '/tmp/test-lab',
  now: 1700000100,
  agents: [
    { name: 'claude', system: 'claude', provider: 'claude', model: 'claude', family: 'claude', command: 'claude', timeout: 60, pending: 0, working: 0 },
    { name: 'qwen', system: null, provider: 'ollama', model: 'qwen2.5:7b', family: 'local', command: 'ollama run qwen2.5:7b', timeout: 60, pending: 0, working: 0 },
    { name: 'llama', system: null, provider: 'ollama', model: 'llama3.2:3b', family: 'local', command: 'ollama run llama3.2:3b', timeout: 60, pending: 0, working: 0 },
    { name: 'echo', system: null, provider: null, model: null, family: null, command: 'cat', timeout: 10, pending: 0, working: 0 },
  ],
  tasks: [],
  stats: { tasks: 0, by_status: {}, review: {}, returned_at_least_once: 0, by_agent: {} },
  summary: { tasks: 0, needs_you: 0, to_review: 0, with_person: 0, runnable: 0, agents: 4 },
  running: false,
  running_tasks: [],
  active_local_runs: [],
  last_run: [],
  skills: [],
  tiers: ['low', 'medium', 'high', 'critical'],
}

const baseProviders = {
  providers: [
    {
      id: 'ollama',
      name: 'Ollama',
      type: 'local' as const,
      status: 'offline' as const,
      quota: '0/1 hosts',
      cost_per_m: 'local compute',
      models: ['qwen2.5:7b'],
      running_models: [],
      default_model: 'qwen2.5:7b',
      description: 'Ollama',
    },
  ],
  ollama_hosts: [{ id: 'local', label: 'Local', url: 'http://127.0.0.1:11434', online: false, models: [] }],
  active_failover: { enabled: false, strategy: 'sequential', fallback_target: 'ollama', fallback_model: '', description: '' },
  clis: [],
  api_agents: [],
}

const basePresence = {
  queues: {
    claude: { status: 'libre', source: null, since: null, processes: 0, history: null },
    qwen: { status: 'sin_senal', source: null, since: null, processes: 0, history: null },
    llama: { status: 'sin_senal', source: null, since: null, processes: 0, history: null },
    echo: { status: 'sin_senal', source: null, since: null, processes: 0, history: null },
  },
  herdr: 'sin conexión',
  observed_at: 1700000100,
  history: [],
}

const baseOverview = {
  git_repo: false,
  cycles: [],
  landed: { branch: 'harness/landed', tip: null, base: null, entries: [], files: [], checked_out: false },
  verifiers: [],
  ledger: { agents: [], total_calls: 0, total_seconds: 0 },
  waiting: [],
  config: { verify: null, timeout: 900, autonomous: false, verifier: null, target: 'branch' },
  agents: ['claude', 'qwen', 'llama'],
  stations: [
    { name: 'qwen', family: 'local', tier: 'free', model: 'qwen2.5:7b', roles: [], running: false, live: null, calls: 0, failed: 0, seconds: 0 },
    { name: 'llama', family: 'local', tier: 'free', model: 'llama3.2:3b', roles: [], running: false, live: null, calls: 0, failed: 0, seconds: 0 },
  ],
  activity: [],
  shift: { since: null, landed: 0, failed: 0, rejected: 0, needs_you: 0, calls: 0, paid_calls: 0, seconds: 0 },
  tiers: {},
  families: { claude: 'claude', qwen: 'local', llama: 'local', echo: 'tool' },
}

function installApiMocks(overrides?: {
  state?: unknown
  presence?: unknown
  providers?: unknown
  overview?: unknown
}) {
  vi.spyOn(sceneMod, 'createScene').mockImplementation(() => mockSceneInstance as any)
  vi.spyOn(api, 'getState').mockResolvedValue((overrides?.state ?? baseState) as any)
  vi.spyOn(api, 'getRouter').mockResolvedValue({ tiers: [], profiles: [] } as any)
  vi.spyOn(api, 'getProviders').mockResolvedValue((overrides?.providers ?? baseProviders) as any)
  vi.spyOn(api, 'getWorkspaceStatus').mockResolvedValue({ repo: 'test-lab', git_repo: false, dirty_files: [], ahead: 0, behind: 0, worktrees: [] } as any)
  vi.spyOn(api, 'getWorkspaceFiles').mockResolvedValue({ files: [] } as any)
  vi.spyOn(api, 'getWorkspaceDiff').mockResolvedValue({ diff: '', files: [], worktree: null } as any)
  vi.spyOn(api, 'getWorkspaces').mockResolvedValue({ current: '/tmp/test-lab', items: [] } as any)
  vi.spyOn(api, 'getTools').mockResolvedValue({ tools: [] } as any)
  vi.spyOn(api, 'getSessions').mockResolvedValue([] as any)
  vi.spyOn(api, 'getRepositories').mockResolvedValue([] as any)
  vi.spyOn(api, 'getPreflight').mockResolvedValue({ verdict: 'ok', checks: [] } as any)
  vi.spyOn(api, 'getRunOverview').mockResolvedValue((overrides?.overview ?? baseOverview) as any)
  vi.spyOn(api, 'getOfficePresence').mockResolvedValue((overrides?.presence ?? basePresence) as any)
  vi.spyOn(api, 'getOfficeLab').mockResolvedValue({ mutation: { caught: 26, total: 26, source: 'reports/validation/mutation.md', groups: {}, items: [] }, tests: { pytest_count: 494, vitest_count: 94, source: 'tests/' } } as any)
  vi.spyOn(api, 'getActivity').mockResolvedValue({ events: [] } as any)
  vi.spyOn(api, 'getOfficeOrchestration').mockResolvedValue({ runs: [] } as any)
  vi.spyOn(api, 'addTask').mockResolvedValue({ id: 99 } as any)
}

describe('2D/3D switcher and Sala Local UI integration', () => {
  beforeEach(() => {
    cleanup()
    localStorage.clear()
    vi.restoreAllMocks()
    Object.values(mockSceneInstance).forEach(fn => fn.mockClear())
    setBackendConnection('', null)
    delete (window as any).__TAURI_INTERNALS__
    window.history.replaceState(null, '', '/')
  })

  afterEach(() => {
    cleanup()
    setBackendConnection('', null)
    delete (window as any).__TAURI_INTERNALS__
    vi.restoreAllMocks()
  })

  it('opens the lab by default, and the office when the address names one of its pages', async () => {
    installApiMocks()
    render(<Root />)
    expect(await screen.findByTestId('switch-to-2d')).toBeInTheDocument()
    expect(sceneMod.createScene).toHaveBeenCalledTimes(1)
    cleanup()
    window.history.replaceState(null, '', '/#office')
    render(<Root />)
    expect(await screen.findByTestId('switch-to-3d')).toBeInTheDocument()
    expect(document.querySelector('.spike')).toBeNull()
  })

  it('renders 3D directly with ?prueba3d=1&calidad=media&sim=1&vista=noche', async () => {
    installApiMocks()
    window.history.replaceState(null, '', '/?prueba3d=1&calidad=media&sim=1&vista=noche')
    render(<Root />)
    const backBtn = await screen.findByTestId('switch-to-2d')
    expect(backBtn).toBeInTheDocument()
    const spikeMain = document.querySelector('.spike')
    expect(spikeMain).toHaveAttribute('data-sim-mode', 'true')
    expect(spikeMain).toHaveAttribute('data-vista-active', 'noche')
    expect(sceneMod.createScene).toHaveBeenCalledTimes(1)
    expect(mockSceneInstance.setQuality).toHaveBeenCalledWith('media')
  })

  it('switches cleanly 2D -> 3D -> 2D in-app and calls Scene.dispose()', async () => {
    installApiMocks()
    window.history.replaceState(null, '', '/#office')
    render(<Root />)
    const btn3d = await screen.findByTestId('switch-to-3d')
    fireEvent.click(btn3d)

    const backBtn = await screen.findByTestId('switch-to-2d')
    expect(backBtn).toBeInTheDocument()
    expect(window.location.search).toContain('prueba3d=1')
    expect(sceneMod.createScene).toHaveBeenCalledTimes(1)

    fireEvent.click(backBtn)
    await waitFor(() => expect(screen.getByTestId('switch-to-3d')).toBeInTheDocument())
    expect(mockSceneInstance.dispose).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.spike')).toBeNull()
    expect(window.location.search).not.toContain('prueba3d')
  })

  it('prevents Tauri auto-launch loop on in-app switch while keeping Abrir en navegador working', async () => {
    installApiMocks()
    window.history.replaceState(null, '', '/#office')
    const token = 'b'.repeat(64)
    const opened: string[] = []
    const invoke = vi.fn(async (cmd: string, args?: { url?: string }) => {
      if (cmd === 'wait_for_backend') {
        return { port: 8791, url: 'http://127.0.0.1:8791', token, workspace: null }
      }
      if (cmd === 'open_in_browser' && args?.url) {
        opened.push(args.url)
      }
      return undefined
    })
    ;(window as any).__TAURI_INTERNALS__ = { invoke }

    render(<Root />)
    const btn3d = await screen.findByTestId('switch-to-3d')
    fireEvent.click(btn3d)

    fireEvent.click(await screen.findByTestId('settings-toggle'))
    const openBtn = await screen.findByRole('button', { name: 'Open in browser' })
    expect(opened).toHaveLength(0)

    fireEvent.click(openBtn)
    await waitFor(() => expect(opened).toEqual([`http://127.0.0.1:8791/?prueba3d=1#sesion-laboratorio=${token}`]))
  })

  it('binds live Ollama/local presence and isolates MODO SIMULADO toggle without touching live board', async () => {
    installApiMocks({
      providers: {
        ...baseProviders,
        providers: [{ ...baseProviders.providers[0], status: 'online', running_models: ['qwen2.5:7b'] }],
        ollama_hosts: [{ id: 'local', label: 'Local', url: 'http://127.0.0.1:11434', online: true, models: ['qwen2.5:7b'] }],
      },
      presence: {
        ...basePresence,
        queues: {
          ...basePresence.queues,
          qwen: { status: 'trabajando', source: 'consola en curso', since: null, processes: 1, history: null },
          llama: { status: 'te_necesita', source: 'herdr blocked', since: null, processes: 1, history: null },
        },
      },
    })

    render(<Spike />)
    await waitFor(() => {
      const calls = mockSceneInstance.update.mock.calls
      const lastCall = calls[calls.length - 1]?.[0]
      expect(lastCall?.localServers).toBeDefined()
      const qwen = lastCall.localServers.find((s: any) => s.name === 'qwen')
      const llama = lastCall.localServers.find((s: any) => s.name === 'llama')
      expect(qwen).toMatchObject({ online: true, working: 1 })
      expect(llama).toMatchObject({ needsYou: true })
    })

    const main = document.querySelector('.spike')!
    expect(main).toHaveAttribute('data-sim-mode', 'false')
    expect(main).toHaveAttribute('data-sim-local', 'false')
    expect(screen.queryByTestId('sim-badge')).toBeNull()

    fireEvent.click(screen.getByTestId('settings-toggle'))
    const simToggle = screen.getByTestId('sim-local-toggle')
    fireEvent.click(simToggle)

    expect(simToggle).toHaveAttribute('aria-pressed', 'true')
    expect(main).toHaveAttribute('data-sim-local', 'true')
    expect(main).toHaveAttribute('data-sim-mode', 'false')
    expect(screen.getByTestId('sim-badge')).toHaveTextContent(/SIMULATED/)
    expect(api.addTask).not.toHaveBeenCalled()

    await waitFor(() => {
      const calls = mockSceneInstance.update.mock.calls
      const lastCall = calls[calls.length - 1]?.[0]
      expect(lastCall.localServers.every((s: any) => s.simulated === true && s.online === true)).toBe(true)
    })
  })
})
