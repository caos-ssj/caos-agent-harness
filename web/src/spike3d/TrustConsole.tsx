import { useEffect, useState } from 'react'
import { api, type OfficeLab, type RouterResponse, type SkillEvidence, type Task } from '../api'
import { cast, queues, type Queue } from './Cast'
import { agentName } from './labData'
import { Example, Hero, Interval, More, Now, Proof, Says } from './Panel'

const span = (s: number) => s < 120 ? `${Math.round(s)} s` : s < 7200 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`
const pct = (v: number) => `${Math.round(v * 100)}`
/** An interval wider than this does not separate a good agent from a lucky one. */
export const WIDE = .4

/** The pair whose worst plausible case is the best. Null while every interval is too wide to say. */
export function safest(rows: readonly SkillEvidence[]): SkillEvidence | null {
  const known = rows.filter(r => r.decided > 0 && r.upper - r.lower <= WIDE)
  return known.reduce<SkillEvidence | null>((best, r) => (!best || r.lower > best.lower ? r : best), null)
}

const TIER: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' }

export function TrustConsole({ lab, tasks = [], onAgent, onAsk, onTray, onCalibrate }: {
  lab: OfficeLab | null
  /** Deliveries waiting for a decision: each one decided narrows an interval. */
  tasks?: readonly Task[]
  onAgent: (queue: Queue) => void
  onAsk?: (agent: string) => void
  onTray?: (id: number | null) => void
  onCalibrate: () => void
}) {
  const [all, setAll] = useState(false)
  const [router, setRouter] = useState<RouterResponse | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    api.getRouter().then(r => { if (alive) setRouter(r) }, () => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [])
  const rows = lab?.trust ?? []
  const known = rows.filter(r => r.decided > 0)
  const listed = all || !known.length ? rows : known
  const open = tasks.filter(t => t.state === 'to_review' || t.state === 'verify')
  const decided = rows.reduce((n, r) => n + r.decided, 0)
  const best = safest(rows)
  const seat = (r: SkillEvidence) => (queues.includes(r.agent as Queue) ? r.agent as Queue : null)
  return (
    <div className="spike-rd-module lab-frame" data-testid="trust-console">
      <Says>
        {best
          ? <Hero value={pct(best.lower)} of="% at worst" tone="ok" label={`${agentName(best.agent ?? '')} ${best.skill ? `as ${best.skill}` : 'as itself'}`} sub={`accepted at the first try, ${best.first_pass} of ${best.decided} decided`} />
          : <Hero value={lab ? decided : '—'} of=" decided" label={!lab ? 'Not read' : decided ? 'Not enough sample to choose yet' : 'Nothing decided yet'}
              sub={lab && decided ? 'every interval is still wide' : undefined} />}
      </Says>
      <Now>
        <div className="tech-sheet-actions">
          {best && seat(best)
            ? <button type="button" className="btn-accept" onClick={() => (onAsk ? onAsk(seat(best)!) : onAgent(seat(best)!))}>Give {agentName(best.agent ?? '')} a task</button>
            : open.length > 0 && onTray
              ? <button type="button" className="btn-accept" onClick={() => onTray(open[0].id)}>Decide {open.length} waiting</button>
              : <button type="button" className="btn-accept" onClick={onCalibrate}>Compare two agents</button>}
          {(best || open.length > 0) && <More><button type="button" onClick={onCalibrate}>Compare two agents</button></More>}
        </div>
      </Now>
      <Proof>
      {lab && !known.length && (
        <Example first="Accept or return a delivery and its agent appears here.">
          {([['Kira', 91, .72, .97, '#00e5ff'], ['Nova', 71, .45, .88, '#a855f7']] as const).map(([n, r, lo, hi, hue]) => (
            <div key={n} className="lab-example-row"><b style={{ color: hue }}>{n}</b><em>{r}%</em><Interval lower={lo} rate={r / 100} upper={hi} color={hue} /></div>
          ))}
        </Example>
      )}
      {rows.length > 0 ? (
        <ul className="lab-trust" data-testid="trust-rows">
          {listed.map(r => {
            const q = seat(r)
            const hue = q ? cast[q].accent : '#8fa5ba'
            return (
              <li key={`${r.agent}|${r.skill}`}>
                <button type="button" disabled={!q} onClick={() => q && onAgent(q)} title={q ? 'Open the card' : 'This agent has no desk'}>
                  <span><b style={{ color: hue }}>{agentName(r.agent ?? '')}</b><small>{r.skill || 'as itself'}</small></span>
                  <em>{r.decided ? `${pct(r.rate)}%` : '—'}</em>
                  {r.decided ? <Interval lower={r.lower} rate={r.rate} upper={r.upper} color={hue} /> : <div className="lab-interval" data-empty="true" />}
                  <small>{r.decided
                    ? `${pct(r.lower)} to ${pct(r.upper)} % · ${r.first_pass} of ${r.decided} at first try${r.redos ? ` · ${r.redos} returned` : ''}${r.median_seconds !== null ? ` · ${span(r.median_seconds)} median` : ''}`
                    : `nothing decided${r.open ? ` · ${r.open} open` : ''}`}</small>
                </button>
              </li>
            )
          })}
        </ul>
      ) : !lab && <p className="lab-empty">The ledger could not be read.</p>}
      {known.length > 0 && rows.length > known.length && <button type="button" onClick={() => setAll(v => !v)}>{all ? 'Hide the ones with no sample' : `Show ${rows.length - known.length} with no sample`}</button>}
      <small className="lab-note">Bar: the 95% interval. Mark: what was measured. Each row is an agent working as one expert, counted from what you accepted or returned.</small>
      <details className="lab-more" data-testid="trust-router">
        <summary>Model router{router?.source === 'reference' ? ' · reference, not measured here' : ''}</summary>
        {failed && <p className="lab-empty">The router did not answer.</p>}
        {router?.profiles.filter(p => p.precision_lo != null).map(p => (
          <p key={p.system} className="lab-kv"><b>{p.system}</b><span>{((p.precision_lo ?? 0) * 100).toFixed(1)} % lower bound · answers {(p.coverage * 100).toFixed(0)} % · {p.n ?? '—'} measured</span></p>
        ))}
        {router && router.tiers.length > 0 && (
          <ul className="lab-tiers">
            {router.tiers.map(t => (
              <li key={t.tier} data-action={t.action}>
                <b>{TIER[t.tier] ?? t.tier}</b>
                <span className="lab-bar"><i style={{ width: `${t.needs * 100}%` }} /></span>
                <small>needs {(t.needs * 100).toFixed(0)} %, goes to {t.action === 'route' ? t.system : 'human review'}</small>
              </li>
            ))}
          </ul>
        )}
      </details>
      </Proof>
    </div>
  )
}
