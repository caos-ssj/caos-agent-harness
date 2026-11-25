import { useEffect, useRef, useState } from 'react'
import { api, type RunOverview, type Task } from '../api'
import { agentName } from './labData'
import { lockReading } from './LivingRun'
import { Hero } from './Panel'
import { toAgent } from './seats'

/** The statuses of cycle.py. What the stored status of a check cycle means, in the words of the lab. */
export const CYCLE: Record<string, { text: string; tone: 'ok' | 'bad' | 'wait' }> = {
  landed: { text: 'landed', tone: 'ok' }, ready: { text: 'passed, ready to land', tone: 'ok' }, empty: { text: 'nothing to land', tone: 'wait' },
  rejected: { text: 'returned by the reviewer', tone: 'bad' }, verify_failed: { text: 'tests failed', tone: 'bad' }, conflict: { text: 'conflicts with the branch', tone: 'bad' },
  refused: { text: 'refused', tone: 'bad' }, drifted: { text: 'the branch moved while it was checked', tone: 'bad' }, rolled_back: { text: 'rolled back', tone: 'bad' },
}
const said = (status: string) => CYCLE[status] ?? { text: status.replace(/_/g, ' '), tone: 'bad' as const }
const short = (sha: string) => sha.slice(0, 8)
const when = (ts: number) => new Intl.DateTimeFormat('en-US', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ts * 1000)

type Armed = { what: 'check' | 'land' | 'discard'; key: string } | { what: 'undo'; commit: string } | null

export function LockConsole({ tasks, running, queued, overview, blocked, onChanged }: {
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
    return { ok: said(c.status).tone === 'ok', text: `${key}: ${said(c.status).text}${c.reason ? `. ${c.reason}` : ''}` }
  })
  const undo = (commit: string) => act(async () => {
    const u = await api.undoLanded(commit)
    return { ok: u.ok, text: u.ok ? `${short(commit)} left ${overview?.landed.branch}. The commit is kept.` : u.reason }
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
    <div className="spike-rd-module" data-testid="lock-console">
      <Hero value={r.waiting} label={r.waiting === 1 ? 'change waits to be checked' : 'changes wait to be checked'} tone={r.blocked.length ? 'bad' : undefined}
        sub={verify ? `nothing lands before ${verify.join(' ')} passes` : 'no check command in harness.toml: nothing can land'} />
      <ol className="lab-gates">
        <li data-on={r.running > 0}><b>{r.running}</b><span>Isolated</span><small>{r.queued === null ? 'queue not read' : `${r.queued} queued`}</small></li>
        <li data-on={r.waiting > 0} data-bad={r.blocked.length > 0}><b>{r.waiting}</b><span>Checked</span><small>{r.blocked.length ? `${r.blocked.length} blocked` : 'blind review and tests'}</small></li>
        <li data-on={r.landed > 0}><b>{r.landed}</b><span>Landed</span><small>{overview.landed.branch}</small></li>
      </ol>
      {!overview.git_repo && <p className="lab-empty">This project is not a git repository, so agents cannot work isolated.</p>}

      {overview.waiting.length > 0 && overview.agents.length < 2 && <p className="lab-empty">A blind review needs two AI agents in harness.toml; this project has {overview.agents.length}.</p>}
      {overview.waiting.length > 0 && <h4>Waiting</h4>}
      <ul className="lab-lines">
        {overview.waiting.map(w => (
          <li key={w.key}>
            <span className="spike-mono-id">{w.key}{w.last ? ` · last check: ${said(w.last).text}` : ''}</span>
            <div className="lab-inline">
              <select aria-label={`Who made ${w.key}`} value={authorOf(w.key)} onChange={e => { setArmed(null); setAuthors(v => ({ ...v, [w.key]: e.target.value })) }}>
                <option value="">Who made it?</option>
                {overview.agents.map(a => <option key={a} value={a}>{agentName(a)}</option>)}
              </select>
              <button type="button" className="btn-accept" disabled={busy || Boolean(blocked) || !verify || !authorOf(w.key)} onClick={() => setArmed({ what: w.last === 'ready' && !overview.config.autonomous ? 'land' : 'check', key: w.key })}>{w.last === 'ready' && !overview.config.autonomous ? 'Land…' : 'Check…'}</button>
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
            ? `${short(armed.commit)} leaves ${overview.landed.branch}. The commit is kept in git.`
            : armed.what === 'discard'
              ? `The worktree ${armed.key} is deleted with everything in it that has not landed. This cannot be undone.`
              : `Another agent reviews ${armed.key} without knowing who made it, then the tests run.${armed.what === 'land' || overview.config.autonomous ? ` If both pass it lands on ${overview.landed.branch}.` : ' It does not land by itself.'} It spends quota.`}</p>
          <button type="button" className="btn-accept" disabled={busy || Boolean(blocked)} onClick={() => void (armed.what === 'undo' ? undo(armed.commit) : armed.what === 'discard' ? discard(armed.key) : check(armed.key, armed.what === 'land'))}>{busy ? 'Working…' : 'Confirm'}</button>
          <button type="button" disabled={busy} onClick={() => setArmed(null)}>Cancel</button>
        </div>
      )}
      {out && <p className="spike-rd-stamp" role="status" data-ok={out.ok}>{out.text}</p>}
      {blocked && <small className="lab-note">{blocked}</small>}

      <h4>Landed on {overview.landed.branch}</h4>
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
              onClick={() => setArmed({ what: 'undo', commit: tip.commit })}>Undo {short(tip.commit)}…</button>
          </div>
          {diff?.key === 'landed' && <pre>{diff.text}</pre>}
        </>
      ) : <p className="lab-empty">Nothing has landed yet.</p>}

      {cycles.length > 0 && (
        <details className="lab-more">
          <summary>{cycles.length} {cycles.length === 1 ? 'check' : 'checks'} so far</summary>
          <ul className="lab-lines">
            {cycles.slice(0, 8).map(c => (
              <li key={c.id} data-bad={said(c.status).tone === 'bad'}>
                <span className="spike-mono-id">{when(c.at)} · {c.key} · {agentName(c.author)}, read by {agentName(c.review.verifier)}</span>
                <strong>{said(c.status).text}</strong>
                {c.reason && <p>{c.reason}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
