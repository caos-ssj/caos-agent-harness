import { describe, expect, it } from 'vitest'
import { choosePose } from './Spike'
import { detectHandoffPairs, participantsFor } from './Meeting'
import { resolveLocalServers } from './localState'
import type { api, OfficeOrchestration, ProvidersResponse, RunOverview, StateResponse } from '../api'

type Presence = Awaited<ReturnType<typeof api.getOfficePresence>>

describe('Estado real de Kira', () => {
  it('solo va al ventanal con una investigación en ejecución', () => {
    expect(choosePose('trabajando', true)).toBe('research')
    expect(choosePose('trabajando', false)).toBe('working')
    expect(choosePose('libre', true)).toBe('idle')
  })
  it('prioriza las señales de atención, cuota y ausencia', () => {
    expect(choosePose('te_necesita', true)).toBe('attention')
    expect(choosePose('sin_cuota', true)).toBe('sleep')
    expect(choosePose('sin_senal', true)).toBe('absent')
    expect(choosePose(undefined, false)).toBe('absent')
  })
})

describe('Detección de traspasos e interacciones', () => {
  it('detecta pares reales de delegación desde orquestaciones activas', () => {
    const runs: OfficeOrchestration[] = [
      {
        id: 'run-1',
        phase: 'delegating',
        orchestrator: 'claude',
        subtasks: [
          { id: 's1', title: 'Verificar mutaciones', agent: 'pickle', state: 'running', task_id: 12 },
        ],
      },
    ]
    const pairs = detectHandoffPairs(runs, null)
    expect(pairs).toHaveLength(1)
    expect(pairs[0]).toMatchObject({ from: 'claude', to: 'pickle', kind: 'delegation' })
    expect(participantsFor(runs).has('pickle')).toBe(true)
  })

  it('detecta pares de revisión cruzada desde cycles en RunOverview', () => {
    const overview = {
      cycles: [
        {
          id: 'c1',
          at: 1763596900,
          key: 'wt-1',
          status: 'done',
          reason: 'ok',
          author: 'codex',
          target: 'main',
          tasks: [1],
          returned: false,
          review: {
            verifier: 'haiku',
            verdict: 'ok',
            reason: 'aprobado',
            seconds: 12,
            files: [],
            checked: [],
            findings: [],
          },
          landing: { status: 'landed', reason: 'ok', verify: null },
        },
      ],
    } as unknown as RunOverview

    const pairs = detectHandoffPairs([], overview)
    expect(pairs).toHaveLength(1)
    expect(pairs[0]).toMatchObject({ from: 'codex', to: 'haiku', kind: 'review', label: 'wt-1' })
  })
})

describe('resolveLocalServers (Sala Local · Ollama)', () => {
  const baseData = {
    project: 'test',
    now: 1,
    agents: [
      { name: 'qwen', system: null, model: 'qwen2.5:7b', family: 'local', command: 'ollama run qwen2.5:7b', timeout: 60, pending: 0, working: 0 },
      { name: 'llama', system: null, model: 'llama3.2:3b', family: 'local', command: 'ollama run llama3.2:3b', timeout: 60, pending: 0, working: 0 },
      { name: 'echo', system: null, model: null, family: null, command: 'cat', timeout: 10, pending: 0, working: 0 },
    ],
    tasks: [],
    stats: { tasks: 0, by_status: {}, review: {}, returned_at_least_once: 0, by_agent: {} },
    running: false,
    last_run: [],
    skills: [],
    tiers: [],
  } as unknown as StateResponse

  it('mantiene las torres en espera sin Ollama y no cuenta echo, que no tiene modelo', () => {
    const res = resolveLocalServers({
      data: baseData,
      presence: { queues: { qwen: { status: 'sin_senal', source: null, since: null, processes: 0, history: null }, llama: { status: 'sin_senal', source: null, since: null, processes: 0, history: null }, echo: { status: 'sin_senal', source: null, since: null, processes: 0, history: null } }, herdr: 'sin conexión', observed_at: 1, history: [] } as unknown as Presence,
      providers: { providers: [{ id: 'ollama', name: 'Ollama', type: 'local', status: 'offline', quota: '0/1', cost_per_m: 'local', models: [], running_models: [], default_model: '', description: '' }], active_failover: { enabled: false, strategy: 'sequential', fallback_target: 'ollama', fallback_model: '', description: '' } } as unknown as ProvidersResponse,
      overview: null,
      runs: [],
      simLocalMode: false,
    })
    expect(res.map(s => s.name)).toEqual(['qwen', 'llama'])
    expect(res.every(s => !s.online && s.working === 0 && !s.needsYou)).toBe(true)
  })

  it('refleja running_models (/api/ps), stations, te_necesita y agentes locales dinámicos', () => {
    const dynData = {
      ...baseData,
      agents: [
        ...baseData.agents,
        { name: 'gemma', system: null, model: 'gemma4:latest', family: 'local', command: 'ollama run gemma4:latest', timeout: 60, pending: 1, working: 0 },
      ],
    } as unknown as StateResponse
    const res = resolveLocalServers({
      data: dynData,
      presence: {
        queues: {
          qwen: { status: 'trabajando', source: 'consola en curso', since: null, processes: 1, history: null },
          llama: { status: 'te_necesita', source: 'herdr blocked', since: null, processes: 1, history: null },
        },
        herdr: 'sin conexión',
        observed_at: 1,
        history: [],
      } as unknown as Presence,
      providers: {
        providers: [{ id: 'ollama', name: 'Ollama', type: 'local', status: 'online', quota: '1/1', cost_per_m: 'local', models: ['qwen2.5:7b'], running_models: ['gemma4:latest'], default_model: 'qwen2.5:7b', description: '' }],
        active_failover: { enabled: false, strategy: 'sequential', fallback_target: 'ollama', fallback_model: '', description: '' },
      } as unknown as ProvidersResponse,
      overview: { stations: [{ name: 'gemma', family: 'local', model: 'gemma4:latest', running: true }] } as unknown as RunOverview,
      runs: [],
      simLocalMode: false,
    })
    expect(res.map(s => s.name)).toEqual(['qwen', 'llama', 'gemma'])
    expect(res[0]).toMatchObject({ name: 'qwen', online: true, working: 1, needsYou: false })
    expect(res[1]).toMatchObject({ name: 'llama', online: true, needsYou: true, statusLabel: 'NEEDS YOU' })
    expect(res[2]).toMatchObject({ name: 'gemma', online: true, working: 1, pending: 1 })
  })

  it('una entrega por decidir no pone a nadie en ámbar: solo quien espera una respuesta', () => {
    const at = (source: string) => resolveLocalServers({
      data: baseData, runs: null, overview: null, simLocalMode: false, providers: null,
      presence: { queues: { llama: { status: 'te_necesita', source, since: null, processes: 1, history: null } }, herdr: 'sin conexión' } as never,
    }).find(x => x.name === 'llama')!.needsYou
    expect(at('herdr · entregas por decidir en el tablero')).toBe(false)
    expect(at('herdr blocked')).toBe(true)
  })

  it('activa simulación aislada en simLocalMode sin inventar te_necesita', () => {
    const res = resolveLocalServers({
      data: baseData,
      presence: null,
      providers: null,
      overview: null,
      runs: null,
      simLocalMode: true,
    })
    expect(res).toHaveLength(3)
    expect(res.every(s => s.online && s.simulated === true && s.working >= 1 && !s.needsYou && s.statusLabel === 'SIMULATED')).toBe(true)
  })
})
