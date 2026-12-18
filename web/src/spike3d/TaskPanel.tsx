import type { TaskDetail } from '../api'
import { agentName, digest, titleOf } from './labData'
import { Now, Proof, Says } from './Panel'
import { TaskName } from './WorkConsoles'

const STATE: Record<string, string> = {
  pending: 'waits in its queue', person: 'waits for you', sending: 'being done', sent: 'sent', to_review: 'delivered, waits for your decision',
  ok: 'accepted', redo: 'returned', verify: 'waits for proof', superseded: 'closed', discarded: 'discarded',
}

/** One task, whole: what came back, what can be done with it, and everything that happened to it. */
export function TaskPanel({ task, blocked, onDecide, onAgain, onSaved }: {
  task: TaskDetail
  blocked: string | null
  onDecide: (id: number) => void
  onAgain: (text: string) => void
  onSaved: () => Promise<void>
}) {
  const open = task.state === 'to_review' || task.state === 'verify'
  return (
    <div className="spike-rd-module lab-frame" data-testid="task-panel">
      <header className="lab-task-head"><small>#{task.id} · {agentName(task.agent ?? task.queue)} · {STATE[task.state] ?? task.state}</small><TaskName task={task} blocked={blocked} onSaved={onSaved} /></header>
      <Says>
        {task.result ? ((task.result.length <= 900) ? <pre className="lab-whole">{task.result}</pre> : <p className="lab-digest">{digest(task.result, 520)}</p>) : <p className="lab-empty">{task.delivered ? 'The agent returned no text.' : 'Nothing has come back yet.'}</p>}
        {task.criteria && <p className="lab-criteria"><b>Must prove:</b> {task.criteria}</p>}
      </Says>
      <Now>
        <div className="tech-sheet-actions">
          {open && <button type="button" className="btn-accept" onClick={() => onDecide(task.id)}>Decide it</button>}
          <button type="button" className={open ? undefined : 'btn-accept'} onClick={() => onAgain(titleOf(task, 400))}>Ask something like it</button>
        </div>
      </Now>
      <Proof>
        {(task.result ?? '').length > 900 && <details><summary>Full delivery · {task.result!.length.toLocaleString('en-US')} characters</summary><pre>{task.result}</pre></details>}
        <details open={!task.result}>
          <summary>What happened to it</summary>
          {task.timeline.length ? <ol>{task.timeline.map(ev => <li key={ev.seq}>{new Date(ev.ts * 1000).toLocaleString('en-US')} · {ev.kind} · {ev.status}{ev.reason ? ` · ${ev.reason}` : ''}</li>)}</ol> : <p className="lab-empty">Nothing recorded yet.</p>}
        </details>
        <details><summary>Original task</summary><pre>{task.text}</pre></details>
      </Proof>
    </div>
  )
}
