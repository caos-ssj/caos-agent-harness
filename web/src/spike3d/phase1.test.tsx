import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { api, type OrchestrationPlan } from '../api'
import { AgentCard } from './AgentCard'
import { EMPTY_PLAN, PlanConsole, nextSubtask, planProblems, withoutSubtask } from './PlanConsole'
import { forgetKept, useKept } from './kept'

beforeEach(() => { forgetKept(); localStorage.clear() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const good: OrchestrationPlan = {
  ...EMPTY_PLAN, goal: 'Objetivo', subtasks: [{ ...nextSubtask([], 'claude'), title: 'T', task: 'Haz X' }],
}

function Harness({ start, blocked = null, onLaunch }: { start: OrchestrationPlan; blocked?: string | null; onLaunch: () => void }) {
  const [plan, setPlan] = useState(start)
  return <PlanConsole plan={plan} onPlan={setPlan} agents={new Set(['claude', 'codex'])} blocked={blocked} busy={false} message={null} onPropose={() => undefined} onLaunch={onLaunch} />
}

describe('pizarra', () => {
  it('arranca vacía y explica qué falta', () => {
    expect(planProblems(EMPTY_PLAN)).toEqual(['Write the goal.', 'Add at least one subtask.'])
    expect(planProblems({ ...good, subtasks: [{ ...good.subtasks[0], task: '  ' }] })).toEqual(['Subtask 1: the instruction the agent receives is missing.'])
    expect(planProblems(good)).toEqual([])
  })
  it('la instrucción que se envía es la que se ve y se edita', () => {
    render(<Harness start={good} onLaunch={() => undefined} />)
    const box = screen.getByLabelText('Instruction of subtask 1') as HTMLTextAreaElement
    expect(box.value).toBe('Haz X')
    fireEvent.change(box, { target: { value: '' } })
    expect(screen.getByTestId('plan-launch')).toBeDisabled()
    expect(screen.getByTestId('plan-problems')).toHaveTextContent('instruction the agent receives is missing')
  })
  it('pide confirmación y editar la cancela', () => {
    const launch = vi.fn()
    render(<Harness start={good} onLaunch={launch} />)
    fireEvent.click(screen.getByTestId('plan-launch'))
    expect(launch).not.toHaveBeenCalled()
    expect(screen.getByTestId('plan-summary')).toHaveTextContent('This creates 1 real task')
    fireEvent.change(screen.getByTestId('plan-goal'), { target: { value: 'Otro' } })
    expect(screen.queryByTestId('plan-confirm')).toBeNull()
    fireEvent.click(screen.getByTestId('plan-launch'))
    fireEvent.click(screen.getByTestId('plan-confirm'))
    expect(launch).toHaveBeenCalledTimes(1)
  })
  it('sin conexión no deja lanzar', () => {
    render(<Harness start={good} blocked="Sin conexión con el motor: no se puede enviar." onLaunch={() => undefined} />)
    expect(screen.getByTestId('plan-launch')).toBeDisabled()
  })
  it('no repite identificadores ni deja dependencias huérfanas', () => {
    const a = nextSubtask([], 'claude'), b = { ...nextSubtask([a], 'codex'), depends_on: [a.id] }
    const rest = withoutSubtask([a, b], a.id)
    expect(rest[0].depends_on).toEqual([])
    expect(nextSubtask(rest, 'claude').id).not.toBe(b.id)
  })
})

describe('ficha de agente', () => {
  const task = (over: object) => ({ id: 1, text: 't', state: 'pending', status: 'pending', queue: 'opencode', agent: null, skill: null, created: 0, sent_at: null, review: null, review_note: null, reviewed_at: null, delivered: false, parent_id: null, criteria: null, worktree_key: null, ...over }) as never
  const card = (extra: object = {}) => (
    <AgentCard queue="opencode" state={{ pose: 'attention', since: null }} model={null}
      tasks={[task({ id: 20 }), task({ id: 19, status: 'sending', state: 'sending' }), task({ id: 31, status: 'sent', state: 'verify' })]}
      running={new Set()} stalled={[task({ id: 19, status: 'sending', state: 'sending' })]} links={[{ from: 'claude', to: 'opencode', count: 20 }]}
      blocked={null} simulated={false} onFocus={() => undefined} onTray={() => undefined} onStalled={() => undefined} onCreated={async () => undefined} {...extra} />
  )
  it('no cuenta las colgadas como cola', () => {
    render(card())
    const read = [...document.querySelectorAll('.lab-counts dd')].map(e => e.textContent)
    expect(read).toEqual(['0', '1', '1', '1'])
    expect(screen.getByText('received 20 from Kira')).toBeInTheDocument()
  })
  it('si falla conserva el texto y no dice que se creó', async () => {
    vi.spyOn(api, 'addTask').mockRejectedValue(new Error('x'))
    render(card())
    fireEvent.change(screen.getByLabelText('New task for Nova'), { target: { value: 'mi encargo' } })
    fireEvent.click(screen.getByText('Add to queue'))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The task was not created'))
    expect((screen.getByLabelText('New task for Nova') as HTMLTextAreaElement).value).toBe('mi encargo')
  })
  it('a ti no te ofrece darte tareas', () => {
    render(card({ queue: 'person' }))
    expect(screen.queryByText('Add to queue')).toBeNull()
  })
})

it('lo escrito sobrevive al cambiar de consola', () => {
  const Box = () => { const [v, set] = useKept('prueba', ''); return <input aria-label="caja" value={v} onChange={e => set(e.target.value)} /> }
  const first = render(<Box />)
  fireEvent.change(screen.getByLabelText('caja'), { target: { value: 'hola' } })
  first.unmount()
  render(<Box />)
  expect((screen.getByLabelText('caja') as HTMLInputElement).value).toBe('hola')
})
