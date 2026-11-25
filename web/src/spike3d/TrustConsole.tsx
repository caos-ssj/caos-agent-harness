import { useEffect, useState } from 'react'
import { api, type OfficeLab, type RouterResponse, type SkillEvidence } from '../api'
import { cast, queues, type Queue } from './Cast'
import { agentName } from './labData'
import { Hero, Interval } from './Panel'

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

export function TrustConsole({ lab, onAgent, onCalibrate }: { lab: OfficeLab | null; onAgent: (queue: Queue) => void; onCalibrate: () => void }) {
  const [router, setRouter] = useState<RouterResponse | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    api.getRouter().then(r => { if (alive) setRouter(r) }, () => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [])
  const rows = lab?.trust ?? []
  const decided = rows.reduce((n, r) => n + r.decided, 0)
  const best = safest(rows)
  const seat = (r: SkillEvidence) => (queues.includes(r.agent as Queue) ? r.agent as Queue : null)
  return (
    <div className="spike-rd-module" data-testid="trust-console">
      {best
        ? <Hero value={pct(best.lower)} of="% at worst" tone="ok" label={`${agentName(best.agent ?? '')} ${best.skill ? `as ${best.skill}` : 'as itself'}`} sub={`accepted at the first try, ${best.first_pass} of ${best.decided} decided`} />
        : <Hero value={lab ? decided : '—'} of=" decided" label={!lab ? 'Not read' : decided ? 'Not enough sample to choose yet' : 'Nothing decided yet'}
            sub={lab && decided ? 'every interval is still wide: decide more deliveries or run a calibration' : undefined} />}
      <div className="tech-sheet-actions">
        {best && seat(best) && <button type="button" className="btn-accept" onClick={() => onAgent(seat(best)!)}>Give {agentName(best.agent ?? '')} a task</button>}
        <button type="button" className={best ? undefined : 'btn-accept'} onClick={onCalibrate}>Run a calibration</button>
      </div>
      {rows.length > 0 ? (
        <ul className="lab-trust" data-testid="trust-rows">
          {rows.map(r => {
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
      ) : <p className="lab-empty">{lab ? 'No delivery has been decided on this board.' : 'The ledger could not be read.'}</p>}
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
    </div>
  )
}
