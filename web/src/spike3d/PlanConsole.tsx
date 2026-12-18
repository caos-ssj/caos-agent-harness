import { useEffect, useState } from 'react'
import type { AgentSuggestion, LiveState, OfficeOrchestration, OrchestrationPlan, OrchestrationSubtask, SkillInfo } from '../api'
import { ExpertSelect } from './ExpertSelect'
import { Spent } from './LiveWork'
import { cast, type Queue } from './Cast'
import { agentName } from './labData'
import { Example, Hero, More, Now, Proof, Says } from './Panel'
import { routeOf, type Route } from './route'
import { RouteView, type PartHandlers } from './RouteView'
import { api, seatOptions, toSeat } from './seats'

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

type Draft = Pick<OrchestrationSubtask, 'title' | 'task' | 'criteria' | 'mode'> & { after?: readonly number[]; skill?: string }
const TEMPLATES: readonly { id: string; name: string; parts: (goal: string) => readonly Draft[] }[] = [
  { id: 'audit', name: 'Audit', parts: g => [
    { title: 'List what there is', task: `Read everything that bears on this and list it with file and line. Goal: ${g}`, criteria: 'every item names its file and line', mode: 'readonly' },
    { title: 'Look for problems', task: `Look for what is wrong, with evidence. Goal: ${g}`, criteria: 'each problem has a quoted line and why it matters', mode: 'readonly', skill: 'qa' },
    { title: 'Check every problem', task: `Open each problem reported before at its file and line and mark it confirmed, wrong or unclear. Goal: ${g}`, criteria: 'no problem is left unmarked', mode: 'readonly', after: [0, 1], skill: 'qa' },
  ] },
  { id: 'research', name: 'Research', parts: g => [
    { title: 'Search first sources', task: `Find first-hand sources with their date and link. Question: ${g}`, criteria: 'every claim has a link and a date', mode: 'readonly', skill: 'source-research' },
    { title: 'Search against it', task: `Find what contradicts the expected answer, with sources. Question: ${g}`, criteria: 'at least one contrary source, or a statement that none was found', mode: 'readonly', skill: 'source-research' },
    { title: 'Cross the sources', task: `Compare both deliveries, drop what has no source and say what stays unknown. Question: ${g}`, criteria: 'each conclusion names the sources it rests on', mode: 'readonly', after: [0, 1] },
  ] },
  { id: 'change', name: 'Checked change', parts: g => [
    { title: 'Read the code', task: `Read what has to change and write the smallest way to do it. Change wanted: ${g}`, criteria: 'names the files and the test that will prove it', mode: 'readonly' },
    { title: 'Write it', task: `Make the smallest change, with its test. Change wanted: ${g}`, criteria: 'the test fails before the change and passes after it', mode: 'isolated', after: [0], skill: 'coder' },
    { title: 'Check it', task: `Read the change and run the tests. Say what is wrong, if anything. Change wanted: ${g}`, criteria: 'the output of the tests is quoted', mode: 'readonly', after: [1], skill: 'qa' },
  ] },
]

/** Parts from a template: each with another agent while there are, and the skill only if this project has it. */
export function fromTemplate(id: string, goal: string, options: readonly string[], leader: string, skills: readonly { name: string }[]): OrchestrationSubtask[] {
  const order = [...options.filter(o => o !== leader), ...options.filter(o => o === leader)]
  const parts = TEMPLATES.find(t => t.id === id)?.parts(goal.trim()) ?? []
  return parts.map((p, i) => ({
    id: `s${i + 1}`, title: p.title, agent: order[i % Math.max(1, order.length)] ?? leader, mode: p.mode, skill: p.skill && skills.some(s => s.name === p.skill) ? p.skill : null,
    depends_on: (p.after ?? []).map(k => `s${k + 1}`), task: p.task, criteria: p.criteria, scout: false,
  }))
}

export function PlanConsole({ runs = [], finished = [], route: given, handlers, onCancel, onResult, plan, onPlan, agents, skills = [], blocked, busy, message, onPropose, onLaunch, spent = null, canSuggest = false, canRace = false, canCheck = false, families }: {
  families?: Readonly<Record<string, string>>
  canRace?: boolean
  canCheck?: boolean
  spent?: LiveState['plans'][number] | null
  canSuggest?: boolean
  /** Plans running now, and the ones that ended and wait for a decision. */
  runs?: readonly OfficeOrchestration[]
  finished?: readonly OfficeOrchestration[]
  route?: Route
  handlers?: PartHandlers
  onCancel?: (run: string) => Promise<unknown>
  onResult?: (task: number) => void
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
  const [replace, setReplace] = useState<string | null>(null)
  const [stopping, setStopping] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const options = seatOptions(agents)
  const lead = options.includes(plan.orchestrator) ? plan.orchestrator : options[0] ?? plan.orchestrator
  useEffect(() => { if (lead !== plan.orchestrator) onPlan({ ...plan, orchestrator: lead }) }, [lead, plan.orchestrator])
  const problems = planProblems(plan, options)
  const edit = (patch: Partial<OrchestrationPlan>) => { setArmed(false); onPlan({ ...plan, ...patch, source: 'edited' }) }
  const editSub = (id: string, patch: Partial<OrchestrationSubtask>) =>
    edit({ subtasks: plan.subtasks.map(s => (s.id === id ? { ...s, ...patch } : s)) })
  /** Who can be given the same part at once: an agent that writes files. Local models and plain APIs do not. */
  const coder = (seat: string) => !families || !['api', 'local'].includes(families[seat] ?? '')
  const writers = plan.subtasks.filter(s => s.mode === 'isolated')
  const here = given ?? routeOf(runs, finished, null, [], false)
  const live = here.kind === 'running' || here.kind === 'finished'
  const draft = routeOf([], [], plan, [], false)
  const rivals = plan.subtasks.reduce((n, s) => n + (s.mode === 'isolated' ? s.rivals?.length ?? 0 : 0), 0)
  const calls = plan.subtasks.length + rivals + 1
  const cap = plan.cap ?? { calls: Math.min(80, 2 * plan.subtasks.length + rivals + 1), minutes: 60 }
  const [offers, setOffers] = useState<Record<string, AgentSuggestion[]>>({})
  const asked = plan.subtasks.map(s => `${s.mode}|${s.skill ?? ''}`)
  useEffect(() => {
    if (!canSuggest) return
    for (const key of new Set(asked)) {
      if (offers[key]) continue
      const [mode, skill] = key.split('|')
      void api.suggestAgents(mode, skill || null).then(r => setOffers(o => ({ ...o, [key]: r.agents })), () => undefined)
    }
  }, [asked.join(','), canSuggest])
  const offerFor = (s: OrchestrationSubtask) => (offers[`${s.mode}|${s.skill ?? ''}`] ?? []).map(o => ({ ...o, seat: toSeat(o.agent) })).find(o => options.includes(o.seat))
  const fill = (id: string) => {
    if (plan.subtasks.length && replace !== id) return setReplace(id)
    setReplace(null)
    edit({ subtasks: fromTemplate(id, plan.goal, options, plan.orchestrator, skills) })
  }
  return (
    <div className="spike-plan-editor spike-tech-sheet lab-frame" data-testid="plan-console">
      {live && (
        <Says>
          <div data-testid="plan-running">
            <Hero value={here.done} of={` / ${here.nodes.length}`} tone={here.failed || (here.kind === 'finished' && !here.done) ? 'bad' : here.kind === 'finished' ? 'ok' : undefined}
              label={here.kind === 'finished' ? (here.done ? 'parts ready, the result waits for you' : 'parts arrived: close this plan') : 'parts ready'} sub={`led by ${agentName(here.leader)}${here.failed ? ` · ${here.failed} did not arrive` : ''}`} />
          </div>
          <RouteView route={here} h={handlers} />
          {spent && <Spent plan={spent} />}
          <div className="tech-sheet-actions">
            {here.kind === 'finished' && here.resultTask !== null && onResult && <button type="button" className="btn-accept" onClick={() => onResult(here.resultTask!)}>{here.done ? 'Decide the result' : 'Close it'}</button>}
            {here.kind === 'running' && here.id && onCancel && (stopping
              ? <><button type="button" className="btn-accept" disabled={Boolean(blocked)} onClick={() => { setFailed(null); void onCancel(here.id!).catch(e => setFailed(e instanceof Error ? e.message : 'The engine did not answer.')).finally(() => setStopping(false)) }}>Confirm: stop the whole plan</button><button type="button" onClick={() => setStopping(false)}>Keep going</button></>
              : <button type="button" disabled={Boolean(blocked)} onClick={() => setStopping(true)}>Stop the whole plan…</button>)}
          </div>
          {failed && <p className="spike-rd-stamp" data-ok={false} role="status">{failed}</p>}
        </Says>
      )}
      <Now title={live ? 'Prepare the next plan' : undefined}>
        <label>Goal
          <textarea value={plan.goal} rows={2} onChange={e => edit({ goal: e.target.value })} data-testid="plan-goal" placeholder="What you want to have at the end" />
        </label>
        <label>Who leads
          <select value={plan.orchestrator} onChange={e => edit({ orchestrator: e.target.value })}>
            {options.map(q => <option key={q} value={q}>{agentName(q)}</option>)}
          </select>
        </label>
        <div className="tech-sheet-actions" role="group" aria-label="Parts">
          <button type="button" className={plan.subtasks.length ? undefined : 'btn-accept'} data-testid="plan-propose" disabled={busy || Boolean(blocked) || !plan.goal.trim()}
            onClick={() => { if (plan.subtasks.length && replace !== 'ask') return setReplace('ask'); setReplace(null); onPropose() }}>{busy ? 'Thinking…' : replace === 'ask' ? `Replace ${plan.subtasks.length} parts` : `Ask ${agentName(plan.orchestrator)} for the parts`}</button>
          {TEMPLATES.map(t => <button key={t.id} type="button" data-testid={`plan-template-${t.id}`} disabled={!plan.goal.trim() || !options.length} onClick={() => fill(t.id)}>{replace === t.id ? `Replace ${plan.subtasks.length} parts` : t.name}</button>)}
        </div>
        {!plan.subtasks.length && !live && (
          <Example first="Write the goal, then ask for the parts or start from Audit, Research or Checked change.">
            <RouteView route={routeOf([], [], null, [], true)} />
          </Example>
        )}
        {plan.subtasks.length > 0 && <RouteView route={draft} />}
        {plan.subtasks.map((sub, i) => (
          <details key={sub.id} className="spike-subtask-row" data-testid="plan-subtask" style={{ ['--row' as string]: cast[sub.agent as Queue]?.accent ?? '#ebd3bb' }}
            open={editing === sub.id || !sub.title.trim() || !sub.task.trim()} onToggle={e => { if (e.currentTarget.open) setEditing(sub.id); else if (editing === sub.id) setEditing(null) }}>
            <summary><b>{sub.title || `Part ${i + 1}`}</b><small>{agentName(sub.agent)} · {sub.mode === 'isolated' ? 'writes in its own copy' : 'only reads'}{sub.depends_on.length ? ` · after ${sub.depends_on.map(d => plan.subtasks.find(s => s.id === d)?.title || d).join(', ')}` : ''}</small></summary>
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
                    {' '}{before.title || `Part ${j + 1}`}
                  </label>
                ))}
              </fieldset>
            )}
            <div className="spike-subtask-meta">
              <select value={sub.agent} onChange={e => editSub(sub.id, { agent: e.target.value, ...(sub.rivals ? { rivals: sub.rivals.filter(r => r !== e.target.value) } : {}) })} aria-label={`Agent of subtask ${i + 1}`}>
                {!options.includes(sub.agent) && <option value={sub.agent}>{agentName(sub.agent)} (not here)</option>}
                {options.map(q => <option key={q} value={q}>{agentName(q)}</option>)}
              </select>
              <select value={sub.mode} onChange={e => editSub(sub.id, { mode: e.target.value as OrchestrationSubtask['mode'], ...(sub.rivals ? { rivals: [] } : {}) })} aria-label={`Mode of subtask ${i + 1}`}>
                <option value="readonly">Only reads</option>
                <option value="isolated">Writes in its own copy</option>
              </select>
              {(() => { const o = offerFor(sub); return o ? <small className="lab-offer" data-testid="part-offer">{o.seat === sub.agent ? `${agentName(o.seat)} is the one this lab would pick: ${o.why}.` : <>This lab would pick {agentName(o.seat)}: {o.why}. <button type="button" onClick={() => editSub(sub.id, { agent: o.seat })}>Use {agentName(o.seat)}</button></>}</small> : null })()}
              <button type="button" onClick={() => edit({ subtasks: withoutSubtask(plan.subtasks, sub.id) })} aria-label={`Remove subtask ${i + 1}`}>Remove</button>
            </div>
            {canRace && sub.mode === 'isolated' && (
              <fieldset className="lab-waits" data-testid="part-rivals">
                <legend>Also try it with</legend>
                {options.filter(o => o !== sub.agent && coder(o)).map(o => {
                  const on = sub.rivals?.includes(o) ?? false
                  return <label key={o} className="tech-check"><input type="checkbox" checked={on} disabled={!on && (sub.rivals?.length ?? 0) >= 2}
                    onChange={e => editSub(sub.id, { rivals: e.target.checked ? [...(sub.rivals ?? []), o] : (sub.rivals ?? []).filter(r => r !== o) })} /> {agentName(o)}</label>
                })}
                <small>Each works in its own copy, without knowing of the others. Of those that pass the check, the one that changes least is kept. Every one is a call.</small>
              </fieldset>
            )}
          </details>
        ))}
        <div className="tech-sheet-actions">
          <button type="button" onClick={() => edit({ subtasks: [...plan.subtasks, nextSubtask(plan.subtasks, options[0] ?? 'claude')] })}>Add a part by hand</button>
          {(plan.goal || plan.subtasks.length > 0) && <More><button type="button" onClick={() => { setReplace(null); edit(EMPTY_PLAN) }}>Clear</button></More>}
        </div>
        {plan.subtasks.length > 0 && (
          <fieldset className="lab-cap">
            <legend>Limits</legend>
            <label>Calls at most<input type="number" min={1} max={80} value={cap.calls} aria-label="Calls at most" onChange={e => edit({ cap: { ...cap, calls: Math.max(1, Math.min(80, Math.round(Number(e.target.value) || 1))) } })} /></label>
            <label>Minutes at most<input type="number" min={1} max={480} value={cap.minutes} aria-label="Minutes at most" onChange={e => edit({ cap: { ...cap, minutes: Math.max(1, Math.min(480, Math.round(Number(e.target.value) || 1))) } })} /></label>
            <label className="tech-check"><input type="checkbox" checked={plan.again !== false} onChange={e => edit({ again: e.target.checked })} /> If a part fails, try again and then give it to another agent</label>
            {canCheck && <label className="tech-check"><input type="checkbox" checked={plan.check !== false} onChange={e => edit({ check: e.target.checked })} /> Run the check of the project on every change, and give it back to its author if it fails</label>}
          </fieldset>
        )}
        <div className="lab-actions">
          {message && <p role="status" data-ok={message.ok}>{message.text}</p>}
          {blocked
            ? <p role="status" data-ok={false}>{blocked}</p>
            : problems.length > 0 && plan.subtasks.length + plan.goal.length > 0 && <p data-ok={false} data-testid="plan-problems">{problems[0]}{problems.length > 1 ? ` And ${problems.length - 1} more.` : ''}</p>}
          {armed && !problems.length && !blocked ? (
            <>
              <div data-testid="plan-summary" className="lab-summary">
                <p>This creates {plan.subtasks.length} real {plan.subtasks.length === 1 ? 'task' : 'tasks'} led by {cast[plan.orchestrator as Queue]?.name ?? plan.orchestrator} and makes {calls} calls: one per part{rivals ? `, ${rivals} more for the parts that several try` : ''} and one to join them{plan.again !== false ? `, and more if a part fails, never above ${cap.calls}` : ''}. It spends quota and stops after {cap.minutes} minutes.</p>
                <p>Agents: {[...new Set(plan.subtasks.map(s => s.agent))].map(agentName).join(', ')}.</p>
                <p>{writers.length ? `${writers.map(s => `${agentName(s.agent)} (${s.title})`).join(', ')} may write, in their own copy.` : 'Nobody may write.'}</p>
              </div>
              <button type="button" className="btn-accept" data-testid="plan-confirm" disabled={busy} onClick={() => { setArmed(false); onLaunch() }}>Confirm launch</button>
              <button type="button" onClick={() => setArmed(false)}>Cancel</button>
            </>
          ) : (
            <button type="button" className={plan.subtasks.length ? 'btn-accept' : undefined} data-testid="plan-launch" disabled={busy || Boolean(blocked) || problems.length > 0} onClick={() => setArmed(true)}>Launch plan…</button>
          )}
        </div>
      </Now>
      {live && <Proof title="Deliveries"><p className="lab-empty">Open a part on the route to read what it delivered.</p></Proof>}
    </div>
  )
}
