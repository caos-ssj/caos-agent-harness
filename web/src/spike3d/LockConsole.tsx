import { useEffect, useRef, useState } from 'react'
import { api, type CycleRecord, type RunOverview, type Task } from '../api'
import { agentName } from './labData'
import { lockReading } from './LivingRun'
import { DraftPr } from './DraftPr'
import { Hero, Now, Proof, Says } from './Panel'
import { toAgent } from './seats'

/** The statuses of cycle.py. What the stored status of a check cycle means, in the words of the lab. */
export const CYCLE: Record<string, { text: string; tone: 'ok' | 'bad' | 'wait' }> = {
  landed: { text: 'saved', tone: 'ok' }, ready: { text: 'passed, ready to save', tone: 'ok' }, empty: { text: 'nothing to save', tone: 'wait' },
  rejected: { text: 'returned by the reviewer', tone: 'bad' }, verify_failed: { text: 'tests failed', tone: 'bad' }, conflict: { text: 'clashes with what was saved', tone: 'bad' },
  refused: { text: 'refused', tone: 'bad' }, drifted: { text: 'the branch moved while it was checked', tone: 'bad' }, rolled_back: { text: 'rolled back', tone: 'bad' },
}
const said = (status: string) => CYCLE[status] ?? { text: status.replace(/_/g, ' '), tone: 'bad' as const }
/** What the reviewer found, in its own words, before the stored summary. */
const why = (c: CycleRecord) => c.review?.findings?.[0]?.problem ?? c.reason
const short = (sha: string) => sha.slice(0, 8)
const when = (ts: number) => new Intl.DateTimeFormat('en-US', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ts * 1000)

type Armed = { what: 'check' | 'land' | 'discard'; key: string } | { what: 'undo'; commit: string } | null

export function LockConsole({ tasks, running, queued, overview, blocked, onChanged, canPr = false }: {
  canPr?: boolean
  tasks: readonly Task[]
  running: ReadonlySet<number>
  queued: number | null
  overview: RunOverview | null
  blocked: string | null
  onChanged: () => Promise<unknown>
}) {
  const [armed, setArmed] = useState<Armed>(null)
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<{ ok: boolean; text: string } | null>(null)
  const [authors, setAuthors] = useState<Record<string, string>>({})
  /** The board knows who worked in a worktree; a person only says it when it does not. */
  const authorOf = (key: string) => authors[key] ?? [...tasks].reverse().filter(t => t.worktree_key === key).map(t => toAgent(t.agent ?? t.queue)).find(a => overview?.agents.includes(a)) ?? ''
  const [diff, setDiff] = useState<{ key: string; text: string } | null>(null)
  const reading = useRef(0)
  const r = lockReading(tasks, running, queued, overview)
  const entries = [...(overview?.landed.entries ?? [])].sort((a, b) => b.at - a.at)
  const tip = entries.find(e => e.commit === overview?.landed.tip) ?? entries[0]
  const cycles = [...(overview?.cycles ?? [])].sort((a, b) => b.at - a.at)
  const verify = overview?.config.verify ?? null

  async function act(run: () => Promise<{ ok: boolean; text: string }>) {
    if (busy || blocked) return
    setBusy(true)
    setOut(null)
    try {
      setOut(await run())
    } catch (error) {
      setOut({ ok: false, text: error instanceof Error && error.message ? error.message : 'The engine did not answer.' })
    } finally {
      setArmed(null)
      reading.current++
      setDiff(null)
      setBusy(false)
      await onChanged().catch(() => undefined)
    }
  }
  useEffect(() => { if (blocked) setArmed(null) }, [blocked])
  const check = (key: string, land = false) => act(async () => {
    const c = await api.runCycle(key, authorOf(key), land)
    return { ok: said(c.status).tone === 'ok', text: `${key}: ${said(c.status).text}${why(c) ? `. ${why(c)}` : ''}` }
  })
  const undo = (commit: string) => act(async () => {
    const u = await api.undoLanded(commit)
    return { ok: u.ok, text: u.ok ? `${short(commit)} was taken back. Git keeps it.` : u.reason }
  })
  const discard = (key: string) => act(async () => {
    const d = await api.discardWorktree(key)
    return { ok: true, text: `${d.key} and its branch were removed.` }
  })
  async function show(key: string | null) {
    const id = key ?? 'landed'
    const turn = ++reading.current   // the last one asked for wins, and closing it counts
    if (diff?.key === id) return setDiff(null)
    setDiff({ key: id, text: 'Reading…' })
    try {
      const text = key ? (await api.getWorkspaceDiff(key)).diff : (await api.getLandedDiff()).diff
      if (turn === reading.current) setDiff({ key: id, text: text || 'No changes.' })
    } catch {
      if (turn === reading.current) setDiff({ key: id, text: 'The diff could not be read.' })
    }
  }

  if (!overview) return <div className="spike-rd-module" data-testid="lock-console"><Hero value="—" label="Not read" sub="the engine has not reported its worktrees" /></div>
  return (
    <div className="spike-rd-module lab-frame" data-testid="lock-console">
      <Says>
      <Hero value={r.waiting} label={r.waiting === 1 ? 'change waits to be checked' : 'changes wait to be checked'} tone={r.blocked.length ? 'bad' : undefined}
        sub={verify ? 'nothing is saved before another agent reads it and the tests pass' : 'this project has no test command, so nothing can be saved'} />
      <ol className="lab-gates">
        <li data-on={r.running > 0}><b>{r.running}</b><span>In its own copy</span><small>{r.queued === null ? 'queue not read' : `${r.queued} queued`}</small></li>
        <li data-on={r.waiting > 0} data-bad={r.blocked.length > 0}><b>{r.waiting}</b><span>To check</span><small>{r.blocked.length ? `${r.blocked.length} stopped` : 'review and tests'}</small></li>
        <li data-on={r.landed > 0}><b>{r.landed}</b><span>Saved</span><small>on a branch apart</small></li>
      </ol>
      </Says>
      <Now>
      {!overview.git_repo && <p className="lab-empty">Agents work in a copy of your last commit, and this project has none yet. Run git init if it is not a repository, then make a first commit.</p>}
      {!verify && <p className="lab-empty">Say how this project checks itself: add this to harness.toml and nothing else is needed. <code>[landing] verify = ["python3", "-m", "pytest", "-q"]</code></p>}
      {overview.git_repo && !overview.waiting.length && <p className="lab-empty">Give an agent a task that may write: its change arrives here.</p>}
      {overview.waiting.length > 0 && overview.agents.length < 2 && <p className="lab-empty">A blind review needs two AI agents in harness.toml; this project has {overview.agents.length}.</p>}
      <ul className="lab-lines">
        {overview.waiting.map(w => (
          <li key={w.key}>
            <span className="spike-mono-id">{w.key}{w.last ? ` · last check: ${said(w.last).text}` : ''}</span>
            <div className="lab-inline">
              <select aria-label={`Who made ${w.key}`} value={authorOf(w.key)} onChange={e => { setArmed(null); setAuthors(v => ({ ...v, [w.key]: e.target.value })) }}>
                <option value="">Who made it?</option>
                {overview.agents.map(a => <option key={a} value={a}>{agentName(a)}</option>)}
              </select>
              <button type="button" className="btn-accept" disabled={busy || Boolean(blocked) || !verify || !authorOf(w.key)} onClick={() => setArmed({ what: w.last === 'ready' && !overview.config.autonomous ? 'land' : 'check', key: w.key })}>{w.last === 'ready' && !overview.config.autonomous ? 'Approve and save…' : 'Check it…'}</button>
              <button type="button" aria-pressed={diff?.key === w.key} onClick={() => void show(w.key)}>Diff</button>
              <button type="button" disabled={busy || Boolean(blocked)} onClick={() => setArmed({ what: 'discard', key: w.key })}>Discard…</button>
            </div>
            {diff?.key === w.key && <pre>{diff.text}</pre>}
          </li>
        ))}
      </ul>

      {armed && (
        <div className="lab-confirm" role="alertdialog" aria-label="Confirm">
          <p>{armed.what === 'undo'
            ? `${short(armed.commit)} is taken back. Git keeps it.`
            : armed.what === 'discard'
              ? `The worktree ${armed.key} is deleted with everything in it that has not been saved. This cannot be undone.`
              : `Another agent reviews ${armed.key} without knowing who made it, then the tests run.${armed.what === 'land' || overview.config.autonomous ? ` If both pass it is saved on its own branch.` : ' It is not saved by itself.'} It spends quota.`}</p>
          <button type="button" className="btn-accept" disabled={busy || Boolean(blocked)} onClick={() => void (armed.what === 'undo' ? undo(armed.commit) : armed.what === 'discard' ? discard(armed.key) : check(armed.key, armed.what === 'land'))}>{busy ? 'Working…' : 'Confirm'}</button>
          <button type="button" disabled={busy} onClick={() => setArmed(null)}>Cancel</button>
        </div>
      )}
      {out && <p className="spike-rd-stamp" role="status" data-ok={out.ok}>{out.text}</p>}
      {blocked && <small className="lab-note">{blocked}</small>}
      </Now>
      <Proof title="Saved and checks">
      {tip ? (
        <>
          <ul className="lab-lines">
            {entries.slice(0, 5).map(e => (
              <li key={e.commit} data-bad={!e.intact || e.foreign}>
                <span className="spike-mono-id">{short(e.commit)} · {when(e.at)}</span>
                <strong>{e.foreign ? 'Committed outside the lock' : !e.intact ? 'Its content no longer matches what was checked' : e.reviewed_by ? `Reviewed by ${agentName(e.reviewed_by)}` : 'No reviewer recorded'}</strong>
              </li>
            ))}
          </ul>
          <div className="tech-sheet-actions">
            <button type="button" aria-pressed={diff?.key === 'landed'} onClick={() => void show(null)}>What it changes</button>
            <button type="button" disabled={busy || Boolean(blocked) || overview.landed.checked_out} title={overview.landed.checked_out ? 'The branch is open in a folder: switch that folder to another branch first' : undefined}
              onClick={() => setArmed({ what: 'undo', commit: tip.commit })}>Take back the last one…</button>
          </div>
          {diff?.key === 'landed' && <pre>{diff.text}</pre>}
          {canPr && <DraftPr blocked={blocked} />}
        </>
      ) : <p className="lab-empty">Nothing has been saved yet.</p>}

      {cycles.length > 0 && (
        <details className="lab-more">
          <summary>{cycles.length} {cycles.length === 1 ? 'check' : 'checks'} so far</summary>
          <ul className="lab-lines">
            {cycles.slice(0, 8).map(c => (
              <li key={c.id} data-bad={said(c.status).tone === 'bad'}>
                <span className="spike-mono-id">{when(c.at)} · {c.key} · {agentName(c.author)}, read by {agentName(c.review.verifier)}</span>
                <strong>{said(c.status).text}{c.landing?.verify && c.landing.verify.exit !== 0 ? ', and the tests fail' : ''}</strong>
                {(c.review.findings ?? []).length ? c.review.findings.map(f => <p key={f.file + f.problem}><b>{f.file}</b> {f.problem}</p>) : c.reason && <p>{c.reason}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
        <details className="lab-more"><summary>Technical details</summary>
          <p className="lab-kv"><b>{overview.landed.branch}</b><span>branch where what is approved is saved; your own branch and folder are not touched</span></p>
          {verify && <p className="lab-kv"><b>{verify.map(v => v.replace('{project}/', '')).join(' ')}</b><span>command that must pass</span></p>}
        </details>
      </Proof>
    </div>
  )
}
