import { useEffect, useState } from 'react'
import type { OfficeOrchestration, OrchestrationPlan, OrchestrationSubtask, SkillInfo } from '../api'
import { ExpertSelect } from './ExpertSelect'
import { cast, type Queue } from './Cast'
import { Explainer, PlanGraph } from './InstrumentConsole'
import { agentName } from './labData'
import { subtaskLabels } from './Meeting'
import { Hero } from './Panel'
import { seatOptions } from './seats'

export const EMPTY_PLAN: OrchestrationPlan = {
  goal: '', orchestrator: 'claude', pool: [], scout: null, summary: '', recommended_orchestrator: 'claude', subtasks: [], source: 'edited', note: '',
}

/** Everything that stops a plan from being launched, in words the person can act on. */
export function planProblems(plan: OrchestrationPlan, options?: readonly string[]): string[] {
  const out: string[] = []
  if (!plan.goal.trim()) out.push('Write the goal.')
  if (!plan.subtasks.length) out.push('Add at least one subtask.')
  if (options && !options.includes(plan.orchestrator)) out.push('Pick who leads the plan.')
  plan.subtasks.forEach((s, i) => {
    if (!s.title.trim()) out.push(`Subtask ${i + 1}: the title is missing.`)
    if (options && !options.includes(s.agent)) out.push(`Subtask ${i + 1}: ${agentName(s.agent)} is not in this project, pick another agent.`)
    if (!s.task.trim()) out.push(`Subtask ${i + 1}: the instruction the agent receives is missing.`)
  })
  return out
}

/** Never reuses the id of a removed subtask. */
export function nextSubtask(subtasks: readonly OrchestrationSubtask[], agent: string): OrchestrationSubtask {
  const used = new Set(subtasks.map(s => s.id))
  let n = subtasks.length + 1
  while (used.has(`s${n}`)) n++
  return { id: `s${n}`, title: '', agent, mode: 'readonly', skill: null, depends_on: [], task: '', criteria: '', scout: false }
}

/** Removing a subtask also removes the dependencies that pointed at it. */
export function withoutSubtask(subtasks: readonly OrchestrationSubtask[], id: string): OrchestrationSubtask[] {
  return subtasks.filter(s => s.id !== id).map(s => ({ ...s, depends_on: s.depends_on.filter(d => d !== id) }))
}

export function PlanConsole({ runs = [], onTask, plan, onPlan, agents, skills = [], blocked, busy, message, onPropose, onLaunch }: {
  /** Plans running now. */
  runs?: readonly OfficeOrchestration[]
  onTask?: (id: number) => void
  plan: OrchestrationPlan
  onPlan: (next: OrchestrationPlan) => void
  agents: ReadonlySet<string>
  skills?: readonly SkillInfo[]
  /** Why nothing can be sent right now, or null. */
  blocked: string | null
  busy: boolean
  message: { ok: boolean; text: string } | null
  onPropose: () => void
  onLaunch: () => void
}) {
  const [armed, setArmed] = useState(false)
  const [replace, setReplace] = useState(false)
  const options = seatOptions(agents)
  const lead = options.includes(plan.orchestrator) ? plan.orchestrator : options[0] ?? plan.orchestrator
  useEffect(() => { if (lead !== plan.orchestrator) onPlan({ ...plan, orchestrator: lead }) }, [lead, plan.orchestrator])
  const problems = planProblems(plan, options)
  const edit = (patch: Partial<OrchestrationPlan>) => { setArmed(false); onPlan({ ...plan, ...patch, source: 'edited' }) }
  const editSub = (id: string, patch: Partial<OrchestrationSubtask>) =>
    edit({ subtasks: plan.subtasks.map(s => (s.id === id ? { ...s, ...patch } : s)) })
  const writers = plan.subtasks.filter(s => s.mode === 'isolated').length
  return (
    <div className="spike-plan-editor spike-tech-sheet" data-testid="plan-console">
      {runs.map(run => {
        const done = run.subtasks.filter(x => x.state === 'delivered').length
        return (
          <section key={run.id} className="lab-run" data-testid="plan-running">
            <Hero value={done} of={` / ${run.subtasks.length}`} label={run.phase === 'synthesizing' ? 'delivered, writing the synthesis' : 'subtasks delivered'} sub={`led by ${agentName(run.orchestrator)}`} />
            <ul className="lab-lines">
              {run.subtasks.map(x => (
                <li key={x.id} data-bad={x.state === 'failed'}>
                  <button type="button" className="lab-line-btn" disabled={x.task_id === null} onClick={() => x.task_id !== null && onTask?.(x.task_id)}>
                    <small style={{ color: cast[x.agent as Queue]?.accent }}>{agentName(x.agent)} · {subtaskLabels[x.state].toLowerCase()}</small><strong>{x.title}</strong>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      <Explainer
        what="Build a plan and split it across agents."
        takes="A goal and, per subtask, the exact instruction each agent receives."
        gives="A real orchestration once you confirm the launch."
      />
      {plan.subtasks.length > 0 && <PlanGraph orchestrator={plan.orchestrator} subtasks={plan.subtasks} />}
      <label>Goal
        <textarea value={plan.goal} rows={2} onChange={e => edit({ goal: e.target.value })} data-testid="plan-goal" />
      </label>
      <label>Orchestrator
        <select value={plan.orchestrator} onChange={e => edit({ orchestrator: e.target.value })}>
          {options.map(q => <option key={q} value={q}>{agentName(q)}</option>)}
        </select>
      </label>
      <div className="spike-plan-subhead">
        <strong>Subtasks ({plan.subtasks.length})</strong>
        <button type="button" onClick={() => edit({ subtasks: [...plan.subtasks, nextSubtask(plan.subtasks, options[0] ?? 'claude')] })}>Add</button>
      </div>
      {plan.subtasks.map((sub, i) => (
        <div key={sub.id} className="spike-subtask-row" data-testid="plan-subtask" style={{ ['--row' as string]: cast[sub.agent as Queue]?.accent ?? '#ebd3bb' }}>
          <label>Title
            <input type="text" value={sub.title} onChange={e => editSub(sub.id, { title: e.target.value })} aria-label={`Title of subtask ${i + 1}`} />
          </label>
          <label>Instruction the agent receives
            <textarea value={sub.task} rows={3} onChange={e => editSub(sub.id, { task: e.target.value })} aria-label={`Instruction of subtask ${i + 1}`} />
          </label>
          <label>What it must prove
            <input type="text" value={sub.criteria} onChange={e => editSub(sub.id, { criteria: e.target.value })} aria-label={`Criteria of subtask ${i + 1}`} />
          </label>
          <ExpertSelect skills={skills} value={sub.skill ?? ''} onChange={name => editSub(sub.id, { skill: name || null })} label="Works as" />
          {i > 0 && (
            <fieldset className="lab-waits">
              <legend>Waits for</legend>
              {plan.subtasks.slice(0, i).map((before, j) => (
                <label key={before.id} className="tech-check">
                  <input type="checkbox" checked={sub.depends_on.includes(before.id)}
                    onChange={e => editSub(sub.id, { depends_on: e.target.checked ? [...sub.depends_on, before.id] : sub.depends_on.filter(d => d !== before.id) })} />
                  {' '}{before.title || `Subtask ${j + 1}`}
                </label>
              ))}
            </fieldset>
          )}
          <div className="spike-subtask-meta">
            <select value={sub.agent} onChange={e => editSub(sub.id, { agent: e.target.value })} aria-label={`Agent of subtask ${i + 1}`}>
              {!options.includes(sub.agent) && <option value={sub.agent}>{agentName(sub.agent)} (not here)</option>}
              {options.map(q => <option key={q} value={q}>{agentName(q)}</option>)}
            </select>
            <select value={sub.mode} onChange={e => editSub(sub.id, { mode: e.target.value as OrchestrationSubtask['mode'] })} aria-label={`Mode of subtask ${i + 1}`}>
              <option value="readonly">Read-only</option>
              <option value="isolated">Writes in a worktree</option>
            </select>
            <button type="button" onClick={() => edit({ subtasks: withoutSubtask(plan.subtasks, sub.id) })} aria-label={`Remove subtask ${i + 1}`}>×</button>
          </div>
        </div>
      ))}
      <div className="lab-actions">
        {message && <p role="status" data-ok={message.ok}>{message.text}</p>}
        {blocked
          ? <p role="status" data-ok={false}>{blocked}</p>
          : problems.length > 0 && plan.subtasks.length + plan.goal.length > 0 && <p data-ok={false} data-testid="plan-problems">{problems[0]}{problems.length > 1 ? ` And ${problems.length - 1} more.` : ''}</p>}
        {armed && !problems.length && !blocked ? (
          <>
            <p data-testid="plan-summary">
              {plan.subtasks.length === 1 ? 'This creates 1 real task led by' : `This creates ${plan.subtasks.length} real tasks led by`} {cast[plan.orchestrator as Queue]?.name ?? plan.orchestrator}
              {writers ? `; ${writers} may write in their worktree` : '; read-only'}. It spends quota.
            </p>
            <button type="button" className="btn-accept" data-testid="plan-confirm" disabled={busy} onClick={() => { setArmed(false); onLaunch() }}>Confirm launch</button>
            <button type="button" onClick={() => setArmed(false)}>Cancel</button>
          </>
        ) : (
          <>
            <button type="button" className="btn-accept" data-testid="plan-launch" disabled={busy || Boolean(blocked) || problems.length > 0} onClick={() => setArmed(true)}>Launch plan…</button>
            <button type="button" data-testid="plan-propose" disabled={busy || Boolean(blocked) || !plan.goal.trim()} onClick={() => { if (plan.subtasks.length && !replace) return setReplace(true); setReplace(false); onPropose() }}>{busy ? 'Thinking…' : replace ? `Replace ${plan.subtasks.length} subtasks` : 'Suggest subtasks'}</button>
            {(plan.goal || plan.subtasks.length > 0) && <button type="button" onClick={() => { setReplace(false); edit(EMPTY_PLAN) }}>Clear</button>}
          </>
        )}
      </div>
    </div>
  )
}
