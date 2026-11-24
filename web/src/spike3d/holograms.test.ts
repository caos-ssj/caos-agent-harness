import { describe, expect, it } from 'vitest'
import type { OfficeOrchestration } from '../api'
import { resolveHolograms } from './Holograms'

describe('Tarjetas de encargos', () => {
  it('requiere una ejecución observada y descarta una entrega ya registrada', () => {
    const tasks = [
      { id: 1, queue: 'claude', text: '  Validar  la entrega ', delivered: false },
      { id: 2, queue: 'codex', text: 'Cola sin ejecución', delivered: false },
      { id: 3, queue: 'agy', text: 'Entrega anterior', delivered: true },
    ]
    const cards = resolveHolograms(tasks, new Set([1, 3]), [])
    expect([...cards]).toEqual([['claude', { id: 1, title: 'Validar la entrega', progress: null }]])
  })

  it('usa subtareas y entregas del plan activo para el progreso de coordinación', () => {
    const run: OfficeOrchestration = { id: '1', phase: 'delegating', orchestrator: 'claude', subtasks: [
      { id: 's1', title: 'Revisar trazas', task_id: 5, agent: 'agy', state: 'running' },
      { id: 's2', title: 'Validar registros', task_id: 8, agent: 'codex', state: 'delivered' },
      { id: 's3', title: 'Inspección', task_id: 9, agent: 'pickle', state: 'queued' },
    ] }
    const cards = resolveHolograms([], new Set(), [run])
    expect(cards.get('claude')?.progress).toBe('1 / 3 entregadas')
    expect(cards.get('agy')).toEqual({ id: 5, title: 'Revisar trazas', progress: null })
    expect(cards.has('codex')).toBe(false)
    expect(cards.has('pickle')).toBe(false)
  })
})
