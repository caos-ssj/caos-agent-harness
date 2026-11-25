import { useState } from 'react'
import type { AgentLive, LiveState } from '../api'
import { api } from './seats'

/** What is said of a working agent in one line. A tool that does not report its steps is not given invented ones. */
export const liveLine = (v: AgentLive | undefined): string | null => (!v ? null : v.reports ? v.now : 'Working, it does not report its steps')
export const minutes = (from: number, now = Date.now() / 1000) => { const m = Math.max(0, Math.floor((now - from) / 60)); return m ? `${m} min` : 'less than a minute' }

/** What an agent is doing now, the files it named and the way to stop it. */
export function LiveWork({ agent, name, live, blocked, onStopped }: { agent: string; name: string; live: AgentLive; blocked: string | null; onStopped?: () => void }) {
  const [armed, setArmed] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const tokens = live.tokens_in !== null || live.tokens_out !== null
  return (
    <div className="lab-live" data-testid="live-work">
      <p><i aria-hidden="true" /><strong>{liveLine(live)}</strong></p>
      <small>{minutes(live.started)}{live.steps ? ` · ${live.steps} steps` : ''}{tokens ? ` · ${((live.tokens_in ?? 0) + (live.tokens_out ?? 0)).toLocaleString('en-US')} tokens` : ''}</small>
      {live.files.length > 0 && <ul>{live.files.slice(-8).map(f => <li key={f}>{f}</li>)}</ul>}
      <div className="tech-sheet-actions">
        {armed
          ? <><button type="button" disabled={Boolean(blocked)} onClick={() => { setArmed(false); void api.stopAgent(agent).then(() => { setSaid(`${name} was stopped.`); onStopped?.() }, e => setSaid(e instanceof Error && e.message ? e.message : 'The engine did not answer.')) }}>Confirm: stop {name}</button><button type="button" onClick={() => setArmed(false)}>Keep going</button></>
          : <button type="button" disabled={Boolean(blocked)} onClick={() => setArmed(true)}>Stop {name}…</button>}
      </div>
      {said && <small role="status">{said}</small>}
    </div>
  )
}

/** What a plan spent of what it was allowed. */
export function Spent({ plan }: { plan: LiveState['plans'][number] }) {
  const share = Math.min(1, plan.calls / Math.max(1, plan.cap.calls))
  return (
    <div className="lab-spent" data-testid="plan-spent" data-full={Boolean(plan.capped)}>
      <div className="lab-bar"><i style={{ width: `${share * 100}%` }} /></div>
      <small>{plan.calls} of {plan.cap.calls} calls{plan.minutes !== null ? ` · ${Math.floor(plan.minutes)} of ${plan.cap.minutes} minutes` : ''}{plan.capped ? ` · ${plan.capped}` : ''}</small>
    </div>
  )
}
