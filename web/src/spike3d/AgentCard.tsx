import { useState, type FormEvent } from 'react'
import type { Agent, AgentLive, SkillInfo, Task } from '../api'
import { api, toAgent } from './seats'
import { cast, poses, type FigureState, type Queue } from './Cast'
import { agentName, titleOf, type AgentLink } from './labData'
import { useKept } from './kept'
import { LiveWork } from './LiveWork'
import { ExpertSelect, readOnlyNote } from './ExpertSelect'

/** What you can decide about an agent: its state, what it owes you, what it is doing and what to ask next. */
export function AgentCard({ queue, state, model, tasks, running, stalled, links, blocked, simulated, skills = [], agents = [], onFocus, onTray, onStalled, onTask, onCreated, live, liveBlocked = null }: {
  live?: AgentLive
  liveBlocked?: string | null
  queue: Queue
  state: FigureState
  model: string | null
  tasks: readonly Task[]
  running: ReadonlySet<number>
  stalled: readonly Task[]
  links: readonly AgentLink[]
  blocked: string | null
  simulated: boolean
  skills?: readonly SkillInfo[]
  agents?: readonly Agent[]
  onFocus: () => void
  onTray: (id: number | null) => void
  onStalled: () => void
  onTask?: (id: number) => void
  onCreated: (id: number) => Promise<void>
}) {
  const member = cast[queue]
  const mine = tasks.filter(t => (t.agent ?? t.queue) === queue || t.queue === queue)
  const hanging = new Set(stalled.map(t => t.id))
  const doing = mine.filter(t => running.has(t.id))
  const waiting = mine.filter(t => t.status === 'pending' && t.state !== 'person')
  const review = mine.filter(t => t.state === 'to_review' || t.state === 'verify' || t.state === 'person')
  const stuck = mine.filter(t => hanging.has(t.id))
  const gave = links.filter(l => l.from === queue)
  const got = links.filter(l => l.to === queue)
  const [draft, setDraft] = useKept(`agent:${queue}`, '')
  const [expert, setExpert] = useKept(`experto:${queue}`, '')
  const [readOnly, setReadOnly] = useState(true)
  const [next, setNext] = useState(false)
  const [busy, setBusy] = useState(false)
  const [armed, setArmed] = useState(false)
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const asked = readOnly ? readOnlyNote(agents, [queue], agentName) : null
  const skill = skills.some(s => s.name === expert) ? expert : ''
  const first = waiting[0] ? waiting.reduce((a, b) => ((b.position ?? b.id) < (a.position ?? a.id) ? b : a)) : null

  async function runNext() {
    if (!first || busy || blocked) return
    if (!next) return setNext(true)
    setNext(false)
    setBusy(true)
    const started = await api.runTask(first.id).then(r => r.started !== false, () => false)
    setSaid({ ok: started, text: started ? `${member.name} started task #${first.id}.` : `Task #${first.id} did not start: still queued.` })
    await onCreated(first.id).catch(() => undefined)
    setBusy(false)
  }

  const color = state.pose === 'attention' ? '#FFB000' : member.accent

  async function send(event: FormEvent, run = false) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || busy || blocked) return
    if (run && !armed) return setArmed(true)
    setArmed(false)
    setBusy(true)
    setSaid(null)
    try {
      const out = await api.addTask({ text, queue, research: readOnly, ...(skill ? { skill } : {}) })
      setDraft('')
      const started = run && await api.runTask(out.id).then(r => r.started !== false, () => false)
      setSaid(run
        ? { ok: started, text: started ? `${member.name} started task #${out.id}.` : `Task #${out.id} created, but it did not start: still queued.` }
        : { ok: true, text: `Task #${out.id} is in ${member.name}'s queue. It does not start by itself.` })
      await onCreated(out.id).catch(() => undefined)
    } catch {
      setSaid({ ok: false, text: 'The task was not created. Your text is still here.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="spike-tech-sheet" data-testid="agent-tech-sheet">
      <div className="lab-agent" style={{ ['--hue' as string]: color }}>
        <b aria-hidden="true">{member.name[0]}</b>
        <div>
          <strong>{simulated ? `${poses[state.pose]} (simulated)` : poses[state.pose]}</strong>
          <small>{queue === 'person' ? 'you decide' : `${toAgent(queue)}${model ? ` · ${model}` : ''}`}</small>
        </div>
      </div>
      {live && <LiveWork agent={toAgent(queue)} name={member.name} live={live} blocked={liveBlocked} />}
      <dl className="lab-counts">
        <div><dt>Running</dt><dd>{doing.length}</dd></div>
        <div><dt>Queued</dt><dd>{waiting.length}</dd></div>
        <div><dt>To decide</dt><dd>{review.length}</dd></div>
        <div data-warn={stuck.length > 0}><dt>No response</dt><dd>{stuck.length}</dd></div>
      </dl>
      {[...doing, ...waiting, ...review].length > 0 && (
        <ul className="lab-lines" data-testid="agent-tasks">
          {[...doing.map(t => [t, 'running'] as const), ...waiting.map(t => [t, 'queued'] as const), ...review.map(t => [t, t.state === 'person' ? 'waits for you' : t.state === 'verify' ? 'waits for proof' : 'to decide'] as const)].slice(0, 6).map(([t, what]) => (
            <li key={t.id}><button type="button" className="lab-line-btn" onClick={() => (what === 'running' || what === 'queued' ? onTask?.(t.id) : onTray(t.id))}><small>#{t.id} · {what}</small><strong>{titleOf(t, 80)}</strong></button></li>
          ))}
        </ul>
      )}
      {(gave.length > 0 || got.length > 0) && (
        <p className="lab-empty">
          {[...gave.map(l => `delegated ${l.count} to ${agentName(l.to)}`), ...got.map(l => `received ${l.count} from ${agentName(l.from)}`)].join(' · ')}
        </p>
      )}
      <div className="tech-sheet-actions">
        {review.length > 0 && <button type="button" className="btn-accept" onClick={() => onTray(review[0].id)}>Decide {review.length}</button>}
        {first && queue !== 'person' && (
          <button type="button" data-testid="run-next" disabled={busy || Boolean(blocked)} onClick={() => void runNext()}
            title={titleOf(first)}>{next ? `Confirm: run #${first.id}` : `Run next (#${first.id})…`}</button>
        )}
        {stuck.length > 0 && <button type="button" onClick={onStalled}>View no response</button>}
        <button type="button" onClick={onFocus}>Go to desk</button>
      </div>
      {queue !== 'person' && (
        <form className="tech-sheet-form" onSubmit={e => void send(e)}>
          <label>New task for {member.name}
            <textarea value={draft} onChange={e => setDraft(e.target.value)} required />
          </label>
          <ExpertSelect skills={skills} value={skill} onChange={setExpert} label={`${member.name} works as`} />
          <label className="tech-check"><input type="checkbox" checked={readOnly} onChange={e => setReadOnly(e.target.checked)} /> Read-only research</label>
          {asked && <small className="lab-note" data-testid="readonly-asked">{asked}</small>}
          <div className="lab-actions">
            {(blocked || said) && <p role="status" data-ok={blocked ? false : said!.ok}>{blocked ?? said!.text}</p>}
            {armed && <p>{member.name} will start now{skill ? ` as ${skill}` : ''}{readOnly ? (asked ? ', asked not to write' : ', read-only') : ' and may write files'}. It spends quota.</p>}
            <button type="button" className="btn-accept" disabled={busy || Boolean(blocked) || !draft.trim()} onClick={e => void send(e as unknown as FormEvent, true)}>{busy ? 'Sending…' : armed ? 'Confirm run' : 'Run now…'}</button>
            {armed
              ? <button type="button" onClick={() => setArmed(false)}>Cancel</button>
              : <button type="submit" disabled={busy || Boolean(blocked) || !draft.trim()}>Add to queue</button>}
          </div>
        </form>
      )}
    </div>
  )
}
