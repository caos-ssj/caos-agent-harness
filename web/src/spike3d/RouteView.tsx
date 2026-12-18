import { useState } from 'react'
import { cast, type Queue } from './Cast'
import { agentName } from './labData'
import type { TreeNode } from './MachinesRun'
import { stateWord, type Route } from './route'

/** What can be done with one part of a plan. The same buttons beside the part in the room and in the panel. */
export interface PartHandlers {
  /** Why nothing can be changed right now, or null. */
  blocked: string | null
  agents: readonly string[]
  taskOf: (part: string) => number | null
  onTask: (task: number) => void
  onStop: (part: string) => Promise<unknown>
  onAgain: (part: string, agent?: string) => Promise<unknown>
  /** What the agent of a part reports while it works, or null. */
  now?: (agent: string) => string | null
}

export function PartActions({ route, node, h }: { route: Route; node: TreeNode; h: PartHandlers }) {
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const task = h.taskOf(node.id)
  const open = route.kind === 'running'
  const waits = node.parents.map(p => route.nodes.find(n => n.id === p)).filter((n): n is TreeNode => Boolean(n) && n!.state !== 'delivered' && n!.state !== 'empty')
  const act = async (run: () => Promise<unknown>) => {
    setBusy(true)
    setSaid(null)
    try { await run() } catch (e) { setSaid(e instanceof Error && e.message ? e.message : 'The engine did not answer.') } finally { setBusy(false); setArmed(false) }
  }
  const again = open && (node.state === 'failed' || node.state === 'cancelled')
  return (
    <div className="lab-part-actions">
      <p className="lab-part-why">{node.state === 'queued' ? (waits.length ? `waits for ${waits.map(w => w.title).join(' and ')}` : `waits for ${agentName(node.agent)} to be free`)
        : node.state === 'running' ? h.now?.(node.agent) ?? 'being done now' : node.state === 'delivered' ? 'ready' : node.state === 'empty' ? 'it answered with nothing: look at what it changed' : node.state === 'failed' ? 'it did not arrive' : node.state === 'cancelled' ? 'stopped, or ruled out by one that was' : stateWord(node.state)}</p>
      <div className="tech-sheet-actions">
        {task !== null && <button type="button" className="btn-accept" onClick={() => h.onTask(task)}>{node.state === 'delivered' ? 'Read it' : 'Open'}</button>}
        {again && <button type="button" disabled={busy || Boolean(h.blocked)} onClick={() => void act(() => h.onAgain(node.id))}>Give again</button>}
        {open && (node.state === 'queued' || node.state === 'running') && (armed
          ? <><button type="button" disabled={busy || Boolean(h.blocked)} onClick={() => void act(() => h.onStop(node.id))}>Confirm stop</button><button type="button" onClick={() => setArmed(false)}>Keep</button></>
          : <button type="button" disabled={busy || Boolean(h.blocked)} onClick={() => setArmed(true)}>Stop…</button>)}
      </div>
      {open && (again || node.state === 'queued') && (
        <label>Give it to
          <select value="" disabled={busy || Boolean(h.blocked)} onChange={e => { if (e.target.value) void act(() => h.onAgain(node.id, e.target.value)) }}>
            <option value="">{agentName(node.agent)} has it</option>
            {h.agents.filter(a => a !== node.agent).map(a => <option key={a} value={a}>{agentName(a)}</option>)}
          </select>
        </label>
      )}
      {armed && <small>Its work so far is lost and what depends on it does not start.</small>}
      {(said || (open && h.blocked)) && <small role="status" data-ok={false}>{said ?? h.blocked}</small>}
    </div>
  )
}

/** The plan as it is read in the room: the goal, one column per step, the result. */
export function RouteView({ route, h }: { route: Route; h?: PartHandlers }) {
  const [open, setOpen] = useState<string | null>(null)
  const levels = Math.max(1, ...route.nodes.map(n => n.level + 1))
  const all = route.nodes.length
  return (
    <div className="lab-route" data-kind={route.kind} data-testid="route-view" role="group" aria-label="The plan, from the goal to the result">
      <div className="lab-route-end"><b>Goal</b><span>{route.goal || 'Not written yet'}</span></div>
      {Array.from({ length: levels }, (_, l) => (
        <div className="lab-route-step" key={l}>
          <b>{levels === 1 ? (all > 1 ? 'At once' : 'One part') : `Step ${l + 1}`}</b>
          {route.nodes.filter(n => n.level === l).map(n => (
            <div key={n.id} className="lab-route-part" data-state={n.state} style={{ ['--hue' as string]: cast[n.agent as Queue]?.accent ?? '#8fa5ba' }}>
              <button type="button" aria-expanded={h ? open === n.id : undefined} disabled={!h} onClick={() => setOpen(open === n.id ? null : n.id)}>
                <strong>{n.title || 'untitled'}</strong>
                <small><i>{agentName(n.agent)}</i> · {(n.state === 'running' && h?.now?.(n.agent)) || stateWord(n.state)}</small>
                {n.tried ? <small className="lab-tried">{n.tried}</small> : null}
                {n.proof ? <small className="lab-proof" data-ok={String(n.proof.ok)}>{n.proof.text}</small> : null}
              </button>
              {h && open === n.id && <PartActions route={route} node={n} h={h} />}
            </div>
          ))}
        </div>
      ))}
      <div className="lab-route-end" data-end="result"><b>Result</b><span>{route.kind === 'finished' ? (route.done ? 'Ready: decide it' : 'No part arrived: close it') : route.kind === 'running' ? `${route.done} of ${all} ready` : 'Not launched'}</span></div>
    </div>
  )
}
