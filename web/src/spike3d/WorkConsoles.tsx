import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { Agent, ModelDetail, ProvidersResponse, SkillInfo, Task, TaskDetail, WorkspaceDiffResponse } from '../api'
import { api, readerSeat, seatOptions } from './seats'
import { cast, type Queue } from './Cast'
import { age, agentName, compareText, digest, isReadOnly, taskTitle, tookSeconds, trials, type Trial } from './labData'
import type { LocalServerState } from './localState'
import { useKept } from './kept'
import { ExpertSelect, readOnlyNote } from './ExpertSelect'

const STATE: Record<Task['state'], string> = {
  pending: 'Queued', person: 'Waits for a person', sending: 'Running', sent: 'Sent', to_review: 'To review',
  ok: 'Accepted', redo: 'Returned', verify: 'To verify', superseded: 'No longer applies', discarded: 'Discarded',
}
const when = (ts: number) => new Date(ts * 1000).toLocaleString('en-US', {
  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
})

/** Loads a delivery once and keeps it: reopening a task never asks the server again. */
function useDetails() {
  const cache = useRef(new Map<number, TaskDetail>())
  const [, bump] = useState(0)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  return {
    get: (id: number) => cache.current.get(id) ?? null,
    async load(id: number, fresh = false) {
      if (!fresh && cache.current.has(id)) return
      const detail = await api.getTask(id)
      cache.current.set(id, detail)
      if (alive.current) bump(n => n + 1)
    },
  }
}

// --- Decision tray -----------------------------------------------------------------------

type Verdict = 'ok' | 'redo' | 'verify' | 'superseded'
const VERDICT: Record<Verdict, { label: string; done: string; key: string }> = {
  ok: { label: 'Accept', done: 'accepted', key: 'A' },
  redo: { label: 'Return', done: 'returned', key: 'R' },
  verify: { label: 'Ask for proof', done: 'kept open until it is proved', key: 'V' },
  superseded: { label: 'No longer applies', done: 'closed as not applicable', key: 'X' },
}

export function TrayConsole({ tasks, blocked, initialId, onDecided }: {
  tasks: readonly Task[]
  blocked: string | null
  initialId: number | null
  onDecided: () => Promise<void>
}) {
  const [agent, setAgent] = useKept('bandeja:agente', 'all')
  const [picked, setPicked] = useKept<number | null>('bandeja:entrega', initialId)
  const [armed, setArmed] = useState<Verdict | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [diff, setDiff] = useState<WorkspaceDiffResponse | null>(null)
  const details = useDetails()
  const root = useRef<HTMLDivElement>(null)
  const agents = [...new Set(tasks.map(t => t.queue))]
  const list = tasks.filter(t => agent === 'all' || !agents.includes(agent) || t.queue === agent)
  const current = list.find(t => t.id === picked) ?? list[0] ?? null
  const detail = current ? details.get(current.id) : null
  const id = current?.id ?? null

  useEffect(() => { if (initialId !== null) setPicked(initialId) }, [initialId])
  useEffect(() => {
    setArmed(null)
    setNote('')
    setDiff(null)
    setLoadError(false)
    if (id === null) return
    let alive = true
    details.load(id).catch(() => { if (alive) setLoadError(true) })
    api.getTaskDiff(id).then(d => { if (alive) setDiff(d) }, () => undefined)
    return () => { alive = false }
  }, [id])

  async function decide(verdict: Verdict) {
    if (!current || busy || blocked) return
    if (verdict === 'redo' && !note.trim()) return setSaid({ ok: false, text: 'Write what is missing: the agent receives it.' })
    const next = list[list.indexOf(current) + 1] ?? list[list.indexOf(current) - 1] ?? null
    setBusy(true)
    setSaid(null)
    try {
      await api.reviewTask(current.id, verdict, note.trim() || undefined)
      setSaid({ ok: true, text: `Delivery #${current.id} ${VERDICT[verdict].done}.` })
      setPicked(next?.id ?? null)
      setArmed(null)
      // The verdict is saved: a board that does not refresh is another problem and never undoes it
      await onDecided().catch(() => setSaid({ ok: true, text: `Delivery #${current.id} ${VERDICT[verdict].done}. The board did not refresh.` }))
    } catch (error) {
      setSaid({ ok: false, text: `The decision on #${current.id} was not saved${error instanceof Error && error.message ? `: ${error.message}` : ''}. It is still pending.` })
    } finally {
      setBusy(false)
    }
  }

  // Two steps on purpose: one key arms the verdict, Enter confirms it
  function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, .lab-settings, .spike-header, .lab-equipment-bar, .spike-cast')) return
    if (e.key === 'Escape' && armed) {   // the first Escape only withdraws the verdict
      e.preventDefault()
      e.stopImmediatePropagation()
      setArmed(null)
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat && e.key === 'Enter' || !current) return
    const step = e.key === 'j' || e.key === 'ArrowDown' ? 1 : e.key === 'k' || e.key === 'ArrowUp' ? -1 : 0
    if (step) {
      e.preventDefault()
      const to = list[list.indexOf(current) + step]
      if (to) setPicked(to.id)
      return
    }
    const verdict = (Object.keys(VERDICT) as Verdict[]).find(v => VERDICT[v].key === e.key.toUpperCase())
    if (verdict && !blocked && current.state !== 'person') {
      e.preventDefault()
      setArmed(verdict)
    } else if (e.key === 'Enter' && armed && !(e.target instanceof HTMLElement && e.target.closest('.lab-actions button, summary'))) {
      e.preventDefault()
      void decide(armed)
    }
  }

  // Listens on the window: opening the panel focuses the panel itself, and deciding removes the focused button
  const onKeyRef = useRef(onKey)
  onKeyRef.current = onKey
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKeyRef.current(e)
    window.addEventListener('keydown', listen, true)
    return () => window.removeEventListener('keydown', listen, true)
  }, [])

  useEffect(() => {
    root.current?.querySelector('[data-picked="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [id])

  if (!tasks.length) return <p className="lab-empty">The inbox is empty: nothing to decide.</p>
  return (
    <div className="lab-tray" ref={root} data-testid="tray-console">
      <div className="lab-tray-list">
        <select value={agent} onChange={e => setAgent(e.target.value)} aria-label="Filter by agent">
          <option value="all">All ({tasks.length})</option>
          {agents.map(a => <option key={a} value={a}>{agentName(a)} ({tasks.filter(t => t.queue === a).length})</option>)}
        </select>
        <ul>
          {list.map(t => (
            <li key={t.id}>
              <button type="button" data-picked={current?.id === t.id} aria-current={current?.id === t.id} onClick={() => setPicked(t.id)}>
                <small>#{t.id} · {agentName(t.queue)}</small>
                {taskTitle(t.text, 64)}
              </button>
            </li>
          ))}
        </ul>
      </div>
      {current && (
        <article className="lab-tray-detail">
          <header>
            <small>#{current.id} · {agentName(current.queue)} · {STATE[current.state]}{current.sent_at ? ` · ${when(current.sent_at)}` : ''}</small>
            <h3>{taskTitle(current.text, 140)}</h3>
          </header>
          {loadError
            ? <p className="lab-empty">Could not read the delivery. Check the local engine.</p>
            : detail
              ? <p className="lab-digest">{digest(detail.result) || 'The agent returned no text.'}</p>
              : <p className="lab-empty">Reading the delivery…</p>}
          {current.criteria && <p className="lab-criteria"><b>Must prove:</b> {current.criteria}</p>}
          <details>
            <summary>Full delivery</summary>
            <pre>{detail?.result || '—'}</pre>
          </details>
          <details>
            <summary>Evidence {diff?.diff ? '· file changes' : '· no file changes'}</summary>
            {diff?.diff && <pre>{diff.diff.slice(0, 6000)}</pre>}
            {detail && <ol>{detail.timeline.slice(-10).map(ev => <li key={ev.seq}>{when(ev.ts)} · {ev.kind} · {ev.status}{ev.reason ? ` · ${ev.reason}` : ''}</li>)}</ol>}
          </details>
          <details>
            <summary>Original task</summary>
            <pre>{current.text}</pre>
          </details>
          <footer className="lab-actions">
            {said && <p role="status" data-ok={said.ok}>{said.text}</p>}
            {blocked ? (
              <p className="lab-empty">{blocked}</p>
            ) : current.state === 'person' ? (
              <p className="lab-empty">This task waits for something you do outside the lab. Close it from the board.</p>
            ) : armed ? (
              <>
                {armed === 'redo' && (
                  <input type="text" value={note} autoFocus onChange={e => setNote(e.target.value)} placeholder="What is missing (the agent receives it)"
                    aria-label="Return note" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void decide('redo') } }} />
                )}
                <button type="button" className="btn-accept" disabled={busy || (armed === 'redo' && !note.trim())} onClick={() => void decide(armed)}>
                  {busy ? 'Saving…' : `Confirm: ${VERDICT[armed].label.toLowerCase()}`}
                </button>
                <button type="button" disabled={busy} onClick={() => setArmed(null)}>Cancel</button>
              </>
            ) : (
              (Object.keys(VERDICT) as Verdict[]).map(v => (
                <button key={v} type="button" className={v === 'ok' ? 'btn-accept' : undefined} onClick={() => setArmed(v)}>
                  {VERDICT[v].label} <kbd>{VERDICT[v].key}</kbd>
                </button>
              ))
            )}
          </footer>
        </article>
      )}
    </div>
  )
}

// --- Stalled work ------------------------------------------------------------------------

export function StalledConsole({ tasks, onOpen }: { tasks: readonly Task[]; onOpen: (task: Task) => void }) {
  const now = Date.now() / 1000
  return (
    <div className="spike-rd-module" data-testid="stalled-console">
      <p className="lab-digest">
        These tasks were sent and nothing is running them. They do not count as work in the lab. This view only shows them: it does not change the board.
      </p>
      <ul className="spike-rd-list">
        {tasks.map(t => (
          <li key={t.id}>
            <span className="spike-mono-id">#{t.id} · {agentName(t.agent ?? t.queue)} · sent {age(now - (t.sent_at ?? t.created))} ago</span>
            <strong>{taskTitle(t.text, 110)}</strong>
            <button type="button" onClick={() => onOpen(t)}>View its trace</button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// --- A/B table ---------------------------------------------------------------------------

function Side({ label, task, detail, stalled, shared }: {
  label: 'A' | 'B'
  task: Task
  detail: TaskDetail | null
  stalled: boolean
  shared: ReturnType<typeof compareText>['a'] | null
}) {
  const took = tookSeconds(task.sent_at, detail?.timeline)
  return (
    <div className="lab-side" style={{ ['--hue' as string]: cast[task.queue as Queue]?.accent ?? '#EBD3BB' }}>
      <header><b>{label} · {agentName(task.queue)}</b><small>#{task.id} · {stalled ? 'No response' : STATE[task.state]}</small></header>
      <small>{took === null ? 'no measured time' : took < 120 ? `${took.toFixed(0)} s` : `${(took / 60).toFixed(1)} min`}{detail?.result ? ` · ${detail.result.length.toLocaleString('en-US')} characters` : ''}</small>
      {task.delivered
        ? shared
          ? <pre>{shared.map((l, i) => <span key={i} data-shared={l.shared}>{l.text}{'\n'}</span>)}</pre>
          : <pre>{detail ? detail.result || 'No text.' : 'Reading…'}</pre>
        : <p className="lab-empty">{stalled ? 'Nobody is running it.' : task.status === 'pending' ? 'Not started yet.' : 'Waiting for the delivery.'}</p>}
    </div>
  )
}

export function MatchConsole({ tasks, agents, roster = [], skills = [], stalled, blocked, prompt, onPrompt, onLaunched, onTray }: {
  tasks: readonly Task[]
  agents: ReadonlySet<string>
  roster?: readonly Agent[]
  skills?: readonly SkillInfo[]
  stalled: ReadonlySet<number>
  blocked: string | null
  prompt: string
  onPrompt: (text: string) => void
  onLaunched: (queues: [string, string]) => Promise<void>
  onTray: (id: number) => void
}) {
  const options = seatOptions(agents)
  const [keptA, setA] = useKept<string>('ab:a', 'claude')
  const [keptB, setB] = useKept<string>('ab:b', 'codex')
  const a = options.includes(keptA) ? keptA : options[0] ?? ''
  const b = options.includes(keptB) && keptB !== a ? keptB : options.find(o => o !== a) ?? ''
  const [readOnly, setReadOnly] = useKept('ab:lectura', true)
  const [expert, setExpert] = useKept('ab:experto', '')
  const skill = skills.some(s => s.name === expert) ? { skill: expert } : {}
  const asked = readOnly ? readOnlyNote(roster, [a, b], agentName) : null
  const [runs, setRuns] = useKept('ab:rondas', 1)
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [round, setRound] = useState(0)
  const details = useDetails()
  const found = useMemo(() => trials(tasks), [tasks])
  const trial: Trial | null = found.find(t => t.prompt === open) ?? found[0] ?? null
  const rounds = trial ? Math.max(trial.a.length, trial.b.length) : 0
  const pick = Math.min(round, Math.max(0, rounds - 1))
  const current = trial ? { a: trial.a[pick] ?? null, b: trial.b[pick] ?? null } : null
  const same = !a || !b || a === b

  useEffect(() => {
    if (!current) return
    for (const side of [current.a, current.b]) if (side?.delivered) void details.load(side.id).catch(() => undefined)
  }, [current?.a?.id, current?.b?.id, current?.a?.delivered, current?.b?.delivered])

  async function launch(event: FormEvent) {
    event.preventDefault()
    const text = prompt.trim()
    if (!text || same || busy || blocked) return
    if (!armed) return setArmed(true)
    setArmed(false)
    setBusy(true)
    setSaid(null)
    const made: { id: number; started: boolean }[] = []
    try {
      for (let i = 0; i < runs; i++) {
        for (const [side, queue] of [['A', a], ['B', b]] as const) {
          const task = await api.addTask({ text: `[A/B MATCH · SIDE ${side}] ${text}`, queue, research: readOnly, ...skill })
          const started = await api.runTask(task.id).then(() => true, () => false)
          made.push({ id: task.id, started })
        }
      }
      setOpen(text)
      setRound(0)
      const idle = made.filter(t => !t.started)
      const ids = made.map(t => `#${t.id}`).join(', ')
      setSaid(idle.length
        ? { ok: false, text: `${ids} created, but ${idle.map(t => `#${t.id}`).join(', ')} did not start: still queued.` }
        : { ok: true, text: `${ids} started. Results appear here as they arrive.` })
    } catch {
      setSaid({ ok: false, text: made.length ? `The engine stopped answering after ${made.map(t => `#${t.id}`).join(', ')}. Those runs exist; the rest were not created.` : 'No task was created. Check the local engine.' })
    } finally {
      await onLaunched([a, b]).catch(() => undefined)
      setBusy(false)
    }
  }

  const da = current?.a ? details.get(current.a.id) : null
  const db = current?.b ? details.get(current.b.id) : null
  const tally = (list: readonly Task[]) => ({ ok: list.filter(t => t.state === 'ok').length, decided: list.filter(t => t.state === 'ok' || t.state === 'redo' || t.state === 'superseded').length, all: list.length })
  const toDecide = trial ? [...trial.a, ...trial.b].find(t => t.state === 'to_review') : undefined
  const compared = da?.result && db?.result ? compareText(da.result, db.result) : null
  return (
    <div className="spike-rd-module" data-testid="ab-experiment-module">
      {trial && <div className="lab-versus">
        {([['A', trial.a], ['B', trial.b]] as const).map(([side, list]) => {
          const t = tally(list)
          return (
            <div key={side} style={{ ['--hue' as string]: cast[list[0].queue as Queue]?.accent ?? '#EBD3BB' }}>
              <strong>{t.decided ? t.ok : '—'}<i> of {t.decided || t.all}</i></strong>
              <span>{agentName(list[0].queue)}{list[0].skill ? ` as ${list[0].skill}` : ''}<small>{t.decided ? 'accepted' : 'nothing decided'}{t.all > t.decided ? ` · ${t.all - t.decided} open` : ''}</small></span>
              <p aria-hidden="true">{list.map(x => <i key={x.id} data-state={x.state === 'ok' ? 'ok' : x.state === 'redo' || x.state === 'superseded' ? 'redo' : 'open'} />)}</p>
            </div>
          )
        })}
      </div>}
      <form onSubmit={e => void launch(e)} data-testid="ab-experiment-form">
        {options.length < 2 && <p className="lab-empty" role="status">A match needs two agents; this project has {options.length}. Add another one to harness.toml.</p>}
        <label>The same task for both
          <textarea data-testid="ab-hypothesis-input" value={prompt} onChange={e => onPrompt(e.target.value)} required />
        </label>
        <div className="spike-rd-grid2">
          <label>Side A
            <select data-testid="ab-agent-a" value={a} onChange={e => setA(e.target.value)}>
              {options.map(q => <option key={q} value={q}>{agentName(q)}</option>)}
            </select>
          </label>
          <label>Side B
            <select data-testid="ab-agent-b" value={b} onChange={e => setB(e.target.value)}>
              {options.map(q => <option key={q} value={q}>{agentName(q)}</option>)}
            </select>
          </label>
        </div>
        <fieldset className="lab-steps" data-testid="ab-runs">
          <legend>Runs per side</legend>
          {[1, 2, 3, 4, 5].map(n => <button key={n} type="button" aria-pressed={runs === n} onClick={() => { setArmed(false); setRuns(n) }}>{n}</button>)}
        </fieldset>
        <label className="tech-check"><input type="checkbox" checked={readOnly} onChange={e => setReadOnly(e.target.checked)} /> Read-only: they touch no files</label>
        {asked && <small className="lab-note">{asked}</small>}
        <ExpertSelect skills={skills} value={expert} onChange={setExpert} label="Both work as" />
        <div className="lab-actions">
          {same && <p role="status" data-ok={false}>Pick two different agents.</p>}
          {said && <p role="status" data-ok={said.ok}>{said.text}</p>}
          {armed && <p>This creates and starts {runs * 2} real tasks, {runs} for {agentName(a)} and {runs} for {agentName(b)}, {readOnly ? (asked ? 'asked not to write' : 'read-only') : 'with write access'}. It spends quota.</p>}
          <button type="submit" className="btn-accept" data-testid="ab-launch-btn" disabled={busy || same || Boolean(blocked) || !prompt.trim()}>
            {busy ? 'Creating…' : armed ? `Confirm ${runs * 2} tasks` : 'Run the calibration…'}
          </button>
          {armed && <button type="button" onClick={() => setArmed(false)}>Cancel</button>}
          {blocked && <small className="lab-note">{blocked}</small>}
        </div>
      </form>
      {!trial || !current ? <p className="lab-empty">No calibration on this board yet.</p> : (
        <div className="lab-match" data-testid="ab-results">
          {found.length > 1 && (
            <select value={trial.prompt} onChange={e => { setOpen(e.target.value); setRound(0) }} aria-label="Calibration">
              {found.map(m => <option key={m.prompt} value={m.prompt}>{m.prompt.slice(0, 60)}</option>)}
            </select>
          )}
          {rounds > 1 && (
            <div className="tech-sheet-actions" role="group" aria-label="Run">
              {Array.from({ length: rounds }, (_, i) => <button key={i} type="button" aria-pressed={pick === i} onClick={() => setRound(i)}>Run {i + 1}</button>)}
            </div>
          )}
          {compared && <p className="lab-digest">They share {(compared.shared * 100).toFixed(0)} % of the lines. What only one of them says is highlighted.</p>}
          <div className="lab-sides">
            {current.a && <Side label="A" task={current.a} detail={da} stalled={stalled.has(current.a.id)} shared={compared?.a ?? null} />}
            {current.b && <Side label="B" task={current.b} detail={db} stalled={stalled.has(current.b.id)} shared={compared?.b ?? null} />}
          </div>
          {toDecide && <button type="button" onClick={() => onTray(toDecide.id)}>Decide in the office</button>}
        </div>
      )}
    </div>
  )
}

// --- Archive -----------------------------------------------------------------------------

/** How many recent deliveries are read in full for the search; older ones are searched by their title. */
const SEARCHED = 80

export function ArchiveConsole({ tasks, agents, roster = [], blocked, onAsked, onCompare }: {
  tasks: readonly Task[]
  agents: ReadonlySet<string>
  roster?: readonly Agent[]
  blocked: string | null
  onAsked: () => Promise<void>
  onCompare: (text: string) => void
}) {
  const [query, setQuery] = useKept('archivo:busca', '')
  const [onlyRead, setOnlyRead] = useKept('archivo:lectura', false)
  const [open, setOpen] = useKept<number | null>('archivo:abierta', null)
  const [question, setQuestion] = useKept('archivo:pregunta', '')
  // A reader that is really held to reading, if the project has one
  const reader = seatOptions(agents).find(o => roster.find(r => r.name === o)?.readonly_enforced) ?? readerSeat(agents)
  const asked = reader ? readOnlyNote(roster, [reader], agentName) : null
  const readerName = reader ? agentName(reader) : 'an agent'
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const [read, setRead] = useState(0)
  const details = useDetails()
  const delivered = useMemo(() => tasks.filter(t => t.delivered).sort((x, y) => y.id - x.id), [tasks])
  const key = delivered.map(t => t.id).join()

  // Deliveries are read once, four at a time, so the search covers what they say and not only their titles
  useEffect(() => {
    let alive = true
    const queue = delivered.slice(0, SEARCHED)
    const worker = async () => {
      for (let task = queue.shift(); task && alive; task = queue.shift()) {
        await details.load(task.id).catch(() => undefined)
        if (alive) setRead(n => n + 1)
      }
    }
    setRead(0)
    void Promise.all([worker(), worker(), worker(), worker()])
    return () => { alive = false }
  }, [key])

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const hits = delivered.filter(t => {
    if (onlyRead && !isReadOnly(t)) return false
    if (!words.length) return true
    const hay = `#${t.id} ${agentName(t.queue)} ${t.text} ${details.get(t.id)?.result ?? ''}`.toLowerCase()
    return words.every(w => hay.includes(w))
  })
  const excerpt = (t: Task) => {
    const text = details.get(t.id)?.result ?? ''
    const at = words.length ? text.toLowerCase().indexOf(words[0]) : -1
    return at > 60 ? `…${digest(text.slice(at - 60, at + 220), 200)}` : digest(text, 200)
  }

  async function ask(event: FormEvent) {
    event.preventDefault()
    const text = question.trim()
    if (!text || busy || blocked || !reader) return
    if (!armed) return setArmed(true)
    setArmed(false)
    setBusy(true)
    setSaid(null)
    try {
      const created = await api.addTask({ text, queue: reader, research: true })
      const started = await api.runTask(created.id).then(() => true, () => false)
      setQuestion('')
      setSaid({ ok: started, text: started ? `${readerName} started task #${created.id}.` : `Task #${created.id} created, but it did not start: still queued.` })
      await onAsked()
    } catch {
      setSaid({ ok: false, text: 'The task was not created. Your question is still here.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="spike-rd-module" data-testid="archive-memory">
      <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search what the agents delivered"
        aria-label="Search the archive" data-testid="archive-search" />
      <div className="tech-form-head">
        <label className="tech-check"><input type="checkbox" checked={onlyRead} onChange={e => setOnlyRead(e.target.checked)} /> Read-only</label>
        <span className="spike-mono-id" role="status">
          {hits.length} of {delivered.length}{read < Math.min(SEARCHED, delivered.length) ? ` · reading ${read}` : delivered.length > SEARCHED ? ` · full text of the latest ${SEARCHED}` : ''}
        </span>
      </div>
      {hits.length === 0 && <p className="lab-empty">{delivered.length ? 'Nothing matches the search.' : 'No agent has delivered yet.'}</p>}
      <ul className="spike-rd-list lab-archive" data-testid="archive-cartridges">
        {hits.map(t => (
          <li key={t.id} data-testid="archive-cartridge-item" data-selected={open === t.id}>
            <button type="button" className="lab-row" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>
              <small>#{t.id} · {agentName(t.queue)} · {STATE[t.state]}{t.sent_at ? ` · ${when(t.sent_at)}` : ''}</small>
              <strong>{taskTitle(t.text)}</strong>
              <span>{details.get(t.id) ? excerpt(t) || 'Delivery with no text' : 'Reading…'}</span>
            </button>
            {open === t.id && (
              <>
                <pre>{details.get(t.id)?.result || 'Reading…'}</pre>
                <button type="button" onClick={() => onCompare(taskTitle(t.text, 400))}>Take to Calibration</button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={e => void ask(e)} data-testid="archive-quick-research">
        <label>New question for {readerName}
          <input type="text" value={question} onChange={e => setQuestion(e.target.value)} required />
        </label>
        <div className="lab-actions">
          {said && <p role="status" data-ok={said.ok}>{said.text}</p>}
          {armed && <p>{readerName} will receive a real task, {asked ? 'asked not to write' : 'read-only'}, and start now. It spends quota.</p>}
          <button type="submit" className="btn-accept" disabled={busy || Boolean(blocked) || !reader || !question.trim()}>{busy ? 'Sending…' : armed ? 'Confirm' : `Ask ${readerName}…`}</button>
          {armed && <button type="button" onClick={() => setArmed(false)}>Cancel</button>}
          {blocked && <small className="lab-note">{blocked}</small>}
        </div>
      </form>
    </div>
  )
}

// --- Local room --------------------------------------------------------------------------

type Answer = { model: string; ms: number | null; tps: number | null; text: string; ok: boolean }

const gib = (bytes: number | null) => bytes ? `${(bytes / 1073741824).toFixed(1)} GB` : ''

export function LocalConsole({ providers, servers, simulated, onSimulate, onAsked }: {
  providers: ProvidersResponse | null
  servers: readonly LocalServerState[]
  simulated: boolean
  onSimulate: () => void
  onAsked: () => void
}) {
  const ollama = providers?.providers.find(p => p.id === 'ollama')
  const online = ollama?.status === 'online' || Boolean(providers?.ollama_hosts?.some(h => h.online))
  const info = new Map<string, ModelDetail>((ollama?.model_details ?? []).map(m => [m.name, m]))
  // Embedding models cannot chat
  const models = (online ? ollama?.models ?? [] : []).filter(m => !/embed/i.test(m))
  const loaded = (ollama?.running_models ?? []).map(m => (typeof m === 'string' ? m : m.name))
  const [a, setA] = useKept('local:a', '')
  const [b, setB] = useKept('local:b', '')
  const [prompt, setPrompt] = useKept('local:pregunta', 'Summarize in one sentence what mutation testing is.')
  const [busy, setBusy] = useState(false)
  const [answers, setAnswers] = useState<Answer[]>([])
  const [failed, setFailed] = useState('')
  const modelA = models.includes(a) ? a : models[0] ?? ''

  async function ask(event: FormEvent) {
    event.preventDefault()
    const sides = [modelA, models.includes(b) ? b : ''].filter((m, i, all) => m && all.indexOf(m) === i)
    if (!sides.length || !prompt.trim() || busy || simulated) return
    setBusy(true)
    setFailed('')
    setAnswers([])
    onAsked()
    try {
      const out = await api.compareProviders({ prompt: prompt.trim(), sides: sides.map(model => ({ provider: 'ollama', model })) })
      setAnswers((out.results ?? []).map(r => ({
        model: r.model,
        ok: r.ok,
        text: r.ok ? r.answer || 'The model returned an empty answer.' : `No answer: ${r.error || 'no detail'}`,
        ms: r.ok ? Math.round(r.latency_ms) : null,
        tps: r.ok && r.completion_tokens && r.latency_ms > 0 ? Math.round((r.completion_tokens * 1000) / r.latency_ms) : null,
      })))
    } catch (error) {
      setFailed(`Could not ask${error instanceof Error && error.message ? `: ${error.message}` : ''}. Check that Ollama is running.`)
    } finally {
      setBusy(false)
    }
  }

  const label = (m: string) => [m, info.get(m)?.parameter_size, gib(info.get(m)?.size ?? null)].filter(Boolean).join(' · ')
  return (
    <div className="spike-rd-module" data-testid="local-scratchpad">
      <div className="lab-status" data-on={online}>
        <b>{simulated ? 'Simulation' : providers === null ? 'Not read' : online ? 'Ollama is on' : 'Ollama is off'}</b>
        <span>{online ? `${models.length} chat models · ${loaded.length ? `in memory: ${loaded.join(', ')}` : 'none in memory'}` : 'Start it on this machine to ask.'}</span>
      </div>
      {servers.length > 0 && (
        <ul className="lab-people">
          {servers.map(s => (
            <li key={s.name} data-pose={s.needsYou ? 'attention' : s.working ? 'working' : 'idle'} style={{ ['--hue' as string]: '#A78BFA' }}>
              <b>{agentName(s.name)} · {s.model ?? 'no model'}</b>
              <small>{s.simulated ? 'Simulated' : s.needsYou ? 'Needs you' : `${s.working} running · ${s.pending} queued`}</small>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={e => void ask(e)}>
        <label>Question
          <textarea data-testid="local-scratchpad-input" value={prompt} onChange={e => setPrompt(e.target.value)} required />
        </label>
        <div className="spike-rd-grid2" data-testid="local-tower-select">
          <label>Model
            <select value={modelA} onChange={e => setA(e.target.value)} disabled={!models.length}>
              {models.length === 0 && <option value="">No models</option>}
              {models.map(m => <option key={m} value={m}>{label(m)}</option>)}
            </select>
          </label>
          <label>Compare with
            <select value={b} onChange={e => setB(e.target.value)} disabled={!models.length}>
              <option value="">Nobody</option>
              {models.filter(m => m !== modelA).map(m => <option key={m} value={m}>{label(m)}</option>)}
            </select>
          </label>
        </div>
        <div className="lab-actions">
          {failed && <p role="status" data-ok={false}>{failed}</p>}
          <button type="submit" className="btn-accept" data-testid="local-scratchpad-btn" disabled={busy || !modelA || simulated}>
            {busy ? 'Thinking…' : models.includes(b) ? 'Compare' : 'Ask'}
          </button>
          <button type="button" onClick={onSimulate}>{simulated ? 'Leave the simulation' : 'Simulate the room'}</button>
        </div>
      </form>
      {answers.length > 0 && (
        <div className="lab-sides" data-testid="local-scratchpad-result">
          {answers.map(r => (
            <div className="lab-side" key={r.model} style={{ ['--hue' as string]: '#A78BFA' }}>
              <header><b>{r.model}</b><small>{r.ms === null ? 'not measured' : `${(r.ms / 1000).toFixed(1)} s`}{r.tps === null ? '' : ` · ${r.tps} tok/s`}</small></header>
              <pre data-ok={r.ok}>{r.text}</pre>
            </div>
          ))}
        </div>
      )}
      <small className="lab-note">The question never leaves this machine. The lab keeps only time and tokens.</small>
    </div>
  )
}
