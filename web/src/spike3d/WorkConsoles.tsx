import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { Agent, ModelDetail, ProvidersResponse, SkillInfo, Task, TaskDetail, WorkspaceDiffResponse } from '../api'
import { api, seatOptions } from './seats'
import { cast, type Queue } from './Cast'
import { agentName, compareText, digest, isReadOnly, titleOf, tally, tookSeconds, trials, type Trial } from './labData'
import type { LocalServerState } from './localState'
import { useKept } from './kept'
import { Example, Hero, More, Now, Proof, Says } from './Panel'
import { ExpertSelect, readOnlyNote } from './ExpertSelect'

const STATE: Record<Task['state'], string> = {
  pending: 'Queued', person: 'Waits for a person', sending: 'Running', sent: 'Sent', to_review: 'To review',
  ok: 'Accepted', redo: 'Returned', verify: 'To verify', superseded: 'No longer applies', discarded: 'Discarded',
}
const when = (ts: number) => new Date(ts * 1000).toLocaleString('en-US', {
  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
})

/** Loads a delivery once per version of it: a task delivered again, or reviewed again, is read again. */
function useDetails() {
  const cache = useRef(new Map<number, TaskDetail>())
  const versions = useRef(new Map<number, string>())
  const failed = useRef(new Set<number>())
  const [, bump] = useState(0)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  return {
    get: (id: number) => cache.current.get(id) ?? null,
    failed: (id: number) => failed.current.has(id),
    async load(id: number, version = '') {
      if (cache.current.has(id) && versions.current.get(id) === version) return
      try {
        const detail = await api.getTask(id)
        cache.current.set(id, detail)
        versions.current.set(id, version)
        failed.current.delete(id)
      } catch (error) {
        failed.current.add(id)
        throw error
      } finally {
        if (alive.current) bump(n => n + 1)
      }
    },
  }
}

/** The name of a task, editable: only people see it, the agent always receives its text. */
export function TaskName({ task, blocked, onSaved }: { task: Task; blocked: string | null; onSaved: () => Promise<void> }) {
  const [edit, setEdit] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => { setEdit(null); setFailed(false) }, [task.id])
  if (edit === null) return <h3>{titleOf(task, 140)} {!blocked && <button type="button" className="lab-rename" aria-label="Rename" title="Rename: only people see it" onClick={() => setEdit(titleOf(task, 80))}>Rename</button>}</h3>
  return (
    <form className="lab-inline" onSubmit={e => { e.preventDefault(); void api.renameTask(task.id, edit).then(async () => { setEdit(null); await onSaved() }, () => setFailed(true)) }}>
      <input type="text" autoFocus maxLength={80} value={edit} aria-label="Name of the task" onChange={e => setEdit(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setEdit(null) } }} />
      <button type="submit" className="btn-accept">Save</button>
      <button type="button" onClick={() => setEdit(null)}>Cancel</button>
      {failed && <small data-ok={false}>It was not saved.</small>}
    </form>
  )
}

// --- Decision tray -----------------------------------------------------------------------

const lines = (diff: string, sign: '+' | '-') => diff.split('\n').filter(l => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).length
const versionOf = (t: Task) => `${t.sent_at ?? ''}:${t.state}`

type Verdict = 'ok' | 'redo' | 'verify' | 'superseded'
const VERDICT: Record<Verdict, { label: string; done: string; key: string }> = {
  ok: { label: 'Accept', done: 'accepted', key: 'A' },
  redo: { label: 'Return', done: 'returned', key: 'R' },
  verify: { label: 'Ask for proof', done: 'kept open until it is proved', key: 'V' },
  superseded: { label: 'No longer applies', done: 'closed as not applicable', key: 'X' },
}

export function TrayConsole({ tasks, blocked, initialId, onSelect, onDecided }: {
  tasks: readonly Task[]
  blocked: string | null
  initialId: number | null
  onSelect?: (id: number) => void
  onDecided: () => Promise<void>
}) {
  const [agent, setAgent] = useKept('bandeja:agente', 'all')
  const [picked, setPicked] = useKept<number | null>('bandeja:entrega', initialId)
  const [armed, setArmed] = useState<Verdict | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [diff, setDiff] = useState<WorkspaceDiffResponse | 'unread' | null>(null)
  const details = useDetails()
  const root = useRef<HTMLDivElement>(null)
  const agents = [...new Set(tasks.map(t => t.queue))]
  const list = tasks.filter(t => agent === 'all' || !agents.includes(agent) || t.queue === agent)
  const current = list.find(t => t.id === picked) ?? list[0] ?? null
  const detail = current ? details.get(current.id) : null
  const id = current?.id ?? null

  useEffect(() => {
    if (initialId === null) return
    setPicked(initialId)
    // The delivery asked for wins over a filter kept from before
    const asked = tasks.find(t => t.id === initialId)
    if (asked && agent !== 'all' && asked.queue !== agent) setAgent('all')
  }, [initialId])
  useEffect(() => { if (id !== null) onSelect?.(id) }, [id])
  useEffect(() => {
    setArmed(null)
    setNote('')
    setDiff(null)
    setLoadError(false)
    if (id === null) return
    let alive = true
    details.load(id, versionOf(current!)).catch(() => { if (alive) setLoadError(true) })
    api.getTaskDiff(id).then(d => { if (alive) setDiff(d) }, () => { if (alive) setDiff('unread') })
    return () => { alive = false }
  }, [id, current ? versionOf(current) : ''])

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
    if (busy || e.ctrlKey || e.metaKey || e.altKey || e.repeat && e.key === 'Enter' || !current) return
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

  if (!tasks.length) return <Example first="Nothing waits for you. Give a task: what comes back is decided here."><p className="lab-criteria"><b>Must prove:</b> the retry test fails before the fix and passes after it.</p><p>Changed files: +12 −3 lines.</p></Example>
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
                <small>#{t.id} · {agentName(t.queue)}{t.empty ? ' · came back empty' : ''}</small>
                {titleOf(t, 64)}
              </button>
            </li>
          ))}
        </ul>
      </div>
      {current && (
        <article className="lab-tray-detail">
          <header>
            <small>#{current.id} · {agentName(current.queue)} · {STATE[current.state]}{current.sent_at ? ` · ${when(current.sent_at)}` : ''}</small>
            <TaskName task={current} blocked={blocked} onSaved={onDecided} />
          </header>
          <Says>
          {loadError
            ? <p className="lab-empty">Could not read the delivery. Check the local engine.</p>
            : detail
              ? (detail.result ?? '').length <= 900 ? <pre className="lab-whole">{detail.result || 'The agent returned no text.'}</pre> : <p className="lab-digest">{digest(detail.result, 520)}</p>
              : <p className="lab-empty">Reading the delivery…</p>}
          {current.criteria && <p className="lab-criteria"><b>Must prove:</b> {current.criteria}</p>}
          <p className="lab-changes">{diff === null ? 'Reading what it changed…' : diff === 'unread' ? 'What it changed could not be read.' : diff.diff ? `Changed files: +${lines(diff.diff, '+')} −${lines(diff.diff, '-')} lines.` : 'It changed no files.'}</p>
          </Says>
          <Proof>
          {(detail?.result ?? '').length > 900 && (
            <details>
              <summary>Full delivery · {detail!.result!.length.toLocaleString('en-US')} characters</summary>
              <pre>{detail!.result}</pre>
            </details>
          )}
          {diff && diff !== 'unread' && diff.diff && <details><summary>Changes</summary><pre>{diff.diff.slice(0, 6000)}</pre></details>}
          <details>
            <summary>What happened to it</summary>
            {detail && <ol>{detail.timeline.slice(-10).map(ev => <li key={ev.seq}>{when(ev.ts)} · {ev.kind} · {ev.status}{ev.reason ? ` · ${ev.reason}` : ''}</li>)}</ol>}
          </details>
          <details>
            <summary>Original task</summary>
            <pre>{current.text}</pre>
          </details>
          </Proof>
          <Now>
          <footer className="lab-actions">
            {said && <p role="status" data-ok={said.ok}>{said.text}</p>}
            {blocked ? (
              <p className="lab-empty">{blocked}</p>
            ) : current.state === 'person' ? (
              <p className="lab-empty">This task waits for something you do outside the lab. Close it from the board.</p>
            ) : armed ? (
              <>
                {(armed === 'redo' || armed === 'verify') && (
                  <input type="text" value={note} autoFocus onChange={e => setNote(e.target.value)} placeholder={armed === 'redo' ? 'What is missing (the agent receives it)' : 'What must be proved (optional)'}
                    aria-label={armed === 'redo' ? 'Return note' : 'Proof note'} onKeyDown={e => {
                      if (e.key === 'Enter') { e.preventDefault(); void decide(armed) }
                      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setArmed(null) }
                    }} />
                )}
                <button type="button" className="btn-accept" disabled={busy || (armed === 'redo' && !note.trim())} onClick={() => void decide(armed)}>
                  {busy ? 'Saving…' : `Confirm: ${VERDICT[armed].label.toLowerCase()}`}
                </button>
                <button type="button" disabled={busy} onClick={() => setArmed(null)}>Cancel</button>
              </>
            ) : (
              <>
                {(['ok', 'redo'] as const).map(v => <button key={v} type="button" className={v === 'ok' ? 'btn-accept' : undefined} onClick={() => setArmed(v)}>{VERDICT[v].label} <kbd>{VERDICT[v].key}</kbd></button>)}
                <More>{(['verify', 'superseded'] as const).map(v => <button key={v} type="button" onClick={() => setArmed(v)}>{VERDICT[v].label} <kbd>{VERDICT[v].key}</kbd></button>)}</More>
              </>
            )}
          </footer>
          </Now>
        </article>
      )}
    </div>
  )
}

// --- A/B table ---------------------------------------------------------------------------

function Side({ label, task, detail, failed, stalled, shared }: {
  label: 'A' | 'B'
  task: Task
  detail: TaskDetail | null
  failed: boolean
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
          : <pre>{detail ? detail.result || 'No text.' : failed ? 'This delivery could not be read.' : 'Reading…'}</pre>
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
  const [open, setOpen] = useState<number | null>(null)
  const [round, setRound] = useState(0)
  const details = useDetails()
  const found = useMemo(() => trials(tasks), [tasks])
  const trial: Trial | null = found.find(t => t.a[0].id === open) ?? found[0] ?? null
  const rounds = trial ? Math.max(trial.a.length, trial.b.length) : 0
  const pick = Math.min(round, Math.max(0, rounds - 1))
  const current = trial ? { a: trial.a[pick] ?? null, b: trial.b[pick] ?? null } : null
  const same = !a || !b || a === b

  useEffect(() => {
    if (!current) return
    for (const side of [current.a, current.b]) if (side?.delivered) void details.load(side.id, versionOf(side)).catch(() => undefined)
  }, [current?.a ? versionOf(current.a) + current.a.id : '', current?.b ? versionOf(current.b) + current.b.id : ''])

  async function launch(event: FormEvent) {
    event.preventDefault()
    const text = prompt.trim()
    if (!text || same || busy || blocked) return
    if (!armed) return setArmed(true)
    setArmed(false)
    setBusy(true)
    setSaid(null)
    const made: number[] = []
    let asked = false
    try {
      for (let i = 0; i < runs; i++) for (const [side, queue] of [['A', a], ['B', b]] as const) {
        made.push((await api.addTask({ text: `[A/B MATCH · SIDE ${side}] ${text}`, queue, research: readOnly, ...skill })).id)
      }
      asked = true
      await api.runTasks(made)
      setOpen(null)
      setRound(0)
      setSaid({ ok: true, text: `${made.length} tasks created. Each agent does its runs one after the other; results appear here as they arrive.` })
    } catch (error) {
      const why = error instanceof Error && error.message ? ` (${error.message})` : ''
      const ids = made.map(id => `#${id}`).join(', ')
      setSaid({ ok: false, text: asked ? `${ids} created, but they did not start${why}: still queued.` : made.length ? `The engine stopped answering after ${ids}. Those wait in the queue; the rest were not created.` : `No task was created${why}.` })
    } finally {
      await onLaunched([a, b]).catch(() => undefined)
      setBusy(false)
    }
  }

  const da = current?.a ? details.get(current.a.id) : null
  const db = current?.b ? details.get(current.b.id) : null
  const toDecide = trial ? [...trial.a, ...trial.b].find(t => t.state === 'to_review' || t.state === 'verify') : undefined
  const compared = da?.result && db?.result ? compareText(da.result, db.result) : null
  return (
    <div className="spike-rd-module lab-frame" data-testid="ab-experiment-module">
      <Says>
      {!trial && <Example first="Write one task for two agents. The score counts the answers you accept.">
        <div className="lab-versus">{([['Kira', 4, '#00e5ff'], ['Max', 2, '#ec4899']] as const).map(([n, k, hue]) => <div key={n} style={{ ['--hue' as string]: hue }}><strong>{k}<i> of 5</i></strong><span>{n}<small>accepted</small></span></div>)}</div>
      </Example>}
      {trial && <div className="lab-versus">
        {([['A', trial.a], ['B', trial.b]] as const).map(([side, list]) => {
          const t = tally(list)
          return (
            <div key={side} style={{ ['--hue' as string]: cast[list[0].queue as Queue]?.accent ?? '#EBD3BB' }}>
              <strong>{t.decided ? t.accepted : '—'}<i> of {t.decided || t.all}</i></strong>
              <span>{agentName(list[0].queue)}{list[0].skill ? ` as ${list[0].skill}` : ''}<small>{t.decided ? 'accepted' : 'nothing decided'}{t.all > t.decided ? ` · ${t.all - t.decided} open` : ''}</small></span>
              <p aria-hidden="true">{list.map(x => <i key={x.id} data-state={x.state === 'ok' ? 'ok' : x.state === 'redo' || x.state === 'superseded' ? 'redo' : 'open'} />)}</p>
            </div>
          )
        })}
      </div>}
      </Says>
      <Now>
      {toDecide && <div className="tech-sheet-actions"><button type="button" className="btn-accept" onClick={() => onTray(toDecide.id)}>Decide the answers</button></div>}
      <details className="lab-more lab-new" open={!trial || armed || Boolean(said) ? true : undefined}>
      <summary>New comparison</summary>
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
          <button type="submit" className={toDecide ? undefined : 'btn-accept'} data-testid="ab-launch-btn" disabled={busy || same || Boolean(blocked) || !prompt.trim()}>
            {busy ? 'Creating…' : armed ? `Confirm ${runs * 2} tasks` : 'Run the comparison…'}
          </button>
          {armed && <button type="button" onClick={() => setArmed(false)}>Cancel</button>}
          {blocked && <small className="lab-note">{blocked}</small>}
        </div>
      </form>
      </details>
      </Now>
      {trial && current && (
        <Proof title="Both answers">
        <div className="lab-match" data-testid="ab-results">
          {found.length > 1 && (
            <select value={trial.a[0].id} onChange={e => { setOpen(Number(e.target.value)); setRound(0) }} aria-label="Comparison">
              {found.map(m => <option key={m.a[0].id} value={m.a[0].id}>{agentName(m.a[0].queue)} and {agentName(m.b[0].queue)} · {m.prompt.slice(0, 46)}</option>)}
            </select>
          )}
          {rounds > 1 && (
            <div className="tech-sheet-actions" role="group" aria-label="Run">
              {Array.from({ length: rounds }, (_, i) => <button key={i} type="button" aria-pressed={pick === i} onClick={() => setRound(i)}>Run {i + 1}</button>)}
            </div>
          )}
          {compared && <p className="lab-digest">They share {(compared.shared * 100).toFixed(0)} % of the lines. What only one of them says is highlighted.</p>}
          <div className="lab-sides">
            {current.a && <Side label="A" task={current.a} detail={da} failed={details.failed(current.a.id)} stalled={stalled.has(current.a.id)} shared={compared?.a ?? null} />}
            {current.b && <Side label="B" task={current.b} detail={db} failed={details.failed(current.b.id)} stalled={stalled.has(current.b.id)} shared={compared?.b ?? null} />}
          </div>
        </div>
        </Proof>
      )}
    </div>
  )
}

// --- Archive -----------------------------------------------------------------------------

/** How many recent deliveries are read in full for the search; older ones are searched by their title. */
const SEARCHED = 80

export function ArchiveConsole({ tasks, onCompare, onReuse }: {
  tasks: readonly Task[]
  onCompare: (text: string) => void
  /** Starts a new task from this one, in the command bar. */
  onReuse: (text: string) => void
}) {
  const [query, setQuery] = useKept('archivo:busca', '')
  const [onlyRead, setOnlyRead] = useKept('archivo:lectura', false)
  const [open, setOpen] = useKept<number | null>('archivo:abierta', null)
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
        await details.load(task.id, versionOf(task)).catch(() => undefined)
        if (alive) setRead(n => n + 1)
      }
    }
    setRead(0)
    void Promise.all([worker(), worker(), worker(), worker()])
    return () => { alive = false }
  }, [key])

  // The one that is open is always read, however old it is
  const opened = delivered.find(t => t.id === open)
  useEffect(() => { if (opened) void details.load(opened.id, versionOf(opened)).catch(() => undefined) }, [open, key])
  const told = (t: Task, empty: string) => { const d = details.get(t.id); return d ? d.result || empty : details.failed(t.id) ? 'This delivery could not be read.' : 'Reading…' }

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

  return (
    <div className="spike-rd-module lab-frame" data-testid="archive-memory">
      <Now title="Search">
      <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search what the agents delivered"
        aria-label="Search the archive" data-testid="archive-search" />
      <div className="tech-form-head">
        <label className="tech-check"><input type="checkbox" checked={onlyRead} onChange={e => setOnlyRead(e.target.checked)} /> Read-only</label>
        <span className="spike-mono-id" role="status">
          {hits.length} of {delivered.length}{read < Math.min(SEARCHED, delivered.length) ? ` · reading ${read}` : delivered.length > SEARCHED ? ` · full text of the latest ${SEARCHED}` : ''}
        </span>
      </div>
      </Now>
      <Proof title="Deliveries">
      {hits.length === 0 && (delivered.length ? <p className="lab-empty">Nothing matches the search.</p> : <Example first="No agent has delivered yet. Give a task and its answer is kept here."><p>#12 · Kira · Accepted</p><p><b>Why the retry waits twice</b></p></Example>)}
      <ul className="spike-rd-list lab-archive" data-testid="archive-cartridges">
        {hits.map(t => (
          <li key={t.id} data-testid="archive-cartridge-item" data-selected={open === t.id}>
            <button type="button" className="lab-row" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>
              <small>#{t.id} · {agentName(t.queue)} · {STATE[t.state]}{t.sent_at ? ` · ${when(t.sent_at)}` : ''}</small>
              <strong>{titleOf(t)}</strong>
              <span>{details.get(t.id) ? excerpt(t) || 'Delivery with no text' : details.failed(t.id) ? 'Could not be read' : delivered.indexOf(t) >= SEARCHED ? 'Open it to read it' : 'Reading…'}</span>
            </button>
            {open === t.id && (
              <>
                <pre>{told(t, 'Delivery with no text.')}</pre>
                <div className="tech-sheet-actions"><button type="button" className="btn-accept" onClick={() => onReuse(titleOf(t, 400))}>Ask again</button><button type="button" onClick={() => onCompare(titleOf(t, 400))}>Compare agents on it</button></div>
              </>
            )}
          </li>
        ))}
      </ul>
      </Proof>
    </div>
  )
}

// --- Local room --------------------------------------------------------------------------

type Answer = { model: string; ms: number | null; tps: number | null; text: string; ok: boolean }

const gib = (bytes: number | null) => bytes ? `${(bytes / 1073741824).toFixed(1)} GB` : ''

export function LocalConsole({ providers, servers, simulated, blocked = null, onSimulate, onAsked, onStart }: {
  providers: ProvidersResponse | null
  servers: readonly LocalServerState[]
  simulated: boolean
  blocked?: string | null
  onSimulate: () => void
  onAsked: () => void
  /** Turns Ollama on; says how it went. */
  onStart?: () => Promise<{ ok: boolean; text: string }>
}) {
  const [armed, setArmed] = useState(false)
  const [starting, setStarting] = useState(false)
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  async function turnOn() {
    if (!onStart || starting || blocked) return
    setStarting(true)
    setSaid(await onStart())
    setStarting(false)
    setArmed(false)
  }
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
  const modelB = b !== modelA && models.includes(b) ? b : ''

  async function ask(event: FormEvent) {
    event.preventDefault()
    const sides = [modelA, modelB].filter((m, i, all) => m && all.indexOf(m) === i)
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
    <div className="spike-rd-module lab-frame" data-testid="local-scratchpad">
      <Says>
      <Hero value={providers === null ? '—' : online ? models.length : 0} tone={online && models.length ? 'ok' : undefined} label={simulated ? 'Simulation' : providers === null ? 'Not read' : online ? (models.length === 1 ? 'chat model on this machine' : 'chat models on this machine') : 'Ollama is off'}
        sub={online ? (loaded.length ? `in memory: ${loaded.join(', ')}` : 'none in memory') : 'private answers need it on'} />
      {servers.some(s => s.working + s.pending > 0) && (
        <ul className="lab-people">
          {servers.filter(s => s.working + s.pending > 0).map(s => (
            <li key={s.name} data-pose={s.working ? 'working' : 'idle'} style={{ ['--hue' as string]: '#A78BFA' }}><b>{agentName(s.name)} · {s.model ?? 'no model'}</b><small>{s.simulated ? 'Simulated' : `${s.working} running · ${s.pending} queued`}</small></li>
          ))}
        </ul>
      )}
      </Says>
      <Now>
      {!online && !simulated && providers !== null && (
        <>
          {armed ? (
            <div className="lab-confirm" role="alertdialog" aria-label="Confirm"><p>Ollama starts on this machine and uses its memory while a model answers. The system may ask for your password on screen.</p>
              <button type="button" className="btn-accept" disabled={starting || Boolean(blocked)} onClick={() => void turnOn()}>{starting ? 'Starting…' : 'Turn on'}</button>
              <button type="button" disabled={starting} onClick={() => setArmed(false)}>Cancel</button>
            </div>
          ) : <div className="tech-sheet-actions"><button type="button" className="btn-accept" data-testid="ollama-start" disabled={Boolean(blocked)} onClick={() => setArmed(true)}>Turn Ollama on…</button></div>}
          <Example first="Turn it on and ask: the answer appears with the time it took."><p><b>llama3.2:3b</b> · 2.1 s · 34 tok/s</p><p>Mutation testing breaks the code on purpose to see if the tests notice.</p></Example>
        </>
      )}
      {said && <p className="spike-rd-stamp" role="status" data-ok={said.ok}>{said.text}</p>}
      {(online || simulated) && (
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
            <select value={modelB} onChange={e => setB(e.target.value)} disabled={!models.length}>
              <option value="">Nobody</option>
              {models.filter(m => m !== modelA).map(m => <option key={m} value={m}>{label(m)}</option>)}
            </select>
          </label>
        </div>
        <div className="lab-actions">
          {failed && <p role="status" data-ok={false}>{failed}</p>}
          <button type="submit" className="btn-accept" data-testid="local-scratchpad-btn" disabled={busy || !modelA || simulated || !prompt.trim() || Boolean(blocked)}>
            {busy ? 'Thinking…' : modelB ? 'Compare' : 'Ask'}
          </button>
          {simulated && <button type="button" onClick={onSimulate}>Leave the simulation</button>}
          {blocked && <small className="lab-note">{blocked}</small>}
        </div>
      </form>
      )}
      {blocked && !online && <small className="lab-note">{blocked}</small>}
      </Now>
      <Proof title="Answers">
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
      </Proof>
    </div>
  )
}
