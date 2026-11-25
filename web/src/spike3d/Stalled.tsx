import { useState } from 'react'
import type { Task } from '../api'
import { age, agentName, titleOf } from './labData'

const HOW = {
  retry: { label: 'Try again', what: 'goes back to its queue. It does not start by itself.' },
  fail: { label: 'It failed', what: 'is closed with no delivery.' },
  discard: { label: 'Discard', what: 'leaves the board.' },
} as const
type How = keyof typeof HOW

/** Tasks that were sent and nobody is running: each one can be closed, after a second yes. */
export function StalledList({ tasks, blocked, onOpen, onClose }: {
  tasks: readonly Task[]
  blocked: string | null
  onOpen: (id: number) => void
  onClose: (id: number, how: How) => Promise<unknown>
}) {
  const [armed, setArmed] = useState<{ id: number; how: How } | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const now = Date.now() / 1000
  async function close() {
    if (!armed || busy || blocked) return
    setBusy(true)
    setSaid(null)
    try { await onClose(armed.id, armed.how) } catch (e) { setSaid(e instanceof Error && e.message ? e.message : 'The engine did not answer.') } finally { setBusy(false); setArmed(null) }
  }
  return (
    <ul className="lab-lines" data-testid="stalled-list">
      {tasks.map(t => (
        <li key={t.id} data-bad="true">
          <button type="button" className="lab-line-btn" onClick={() => onOpen(t.id)}>
            <small>#{t.id} · {agentName(t.agent ?? t.queue)} · no answer for {age(now - (t.sent_at ?? t.created))}</small>
            <strong>{titleOf(t, 100)}</strong>
          </button>
          {armed?.id === t.id ? (
            <div className="lab-confirm" role="alertdialog" aria-label="Confirm"><p>#{t.id} {HOW[armed.how].what}</p>
              <button type="button" className="btn-accept" disabled={busy || Boolean(blocked)} onClick={() => void close()}>{busy ? 'Closing…' : `Confirm: ${HOW[armed.how].label.toLowerCase()}`}</button>
              <button type="button" disabled={busy} onClick={() => setArmed(null)}>Cancel</button>
            </div>
          ) : (
            <div className="tech-sheet-actions">{(Object.keys(HOW) as How[]).map(h => <button key={h} type="button" disabled={Boolean(blocked)} onClick={() => setArmed({ id: t.id, how: h })}>{HOW[h].label}…</button>)}</div>
          )}
        </li>
      ))}
      {(said || blocked) && <li><small role="status" data-ok={false}>{said ?? blocked}</small></li>}
    </ul>
  )
}
