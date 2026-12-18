import { useState, type ReactNode } from 'react'

/** One reading, large: what this instrument says right now. */
export function Hero({ value, of, label, sub, tone }: { value: ReactNode; of?: ReactNode; label: string; sub?: ReactNode; tone?: 'ok' | 'bad' | 'needs' }) {
  return (
    <div className="lab-hero" data-tone={tone}>
      <strong>{value}{of !== undefined && <i>{of}</i>}</strong>
      <span>{label}{sub !== undefined && sub !== null && <small>{sub}</small>}</span>
    </div>
  )
}

/** Every panel has the same three parts, in the same order. */
const part = (kind: string, title: string) => function Part({ children, title: own }: { children: ReactNode; title?: string }) {
  return <section className="lab-sec" data-kind={kind}><h4>{own ?? title}</h4>{children}</section>
}
export const Says = part('says', 'What it says')
export const Now = part('now', 'What to do now')
export const Proof = part('proof', 'Evidence')

/** What is not the main thing to do waits here. */
export function More({ children }: { children: ReactNode }) {
  return <details className="lab-more lab-others"><summary>More</summary><div className="tech-sheet-actions">{children}</div></details>
}

/** Shown where there is nothing yet, so it can be seen what there will be. It always says it is an example. */
export function Example({ children, first }: { children: ReactNode; first: ReactNode }) {
  return <div className="lab-example" data-testid="example"><b>EXAMPLE</b><div aria-hidden="true">{children}</div><p>{first}</p></div>
}

const seen = (id: string) => { try { return localStorage.getItem(`lab-guide:${id}`) === '1' } catch { return false } }
/** Three steps the first time an instrument is opened; afterwards only when asked for. */
export function Guide({ id, steps, open, onClose }: { id: string; steps: readonly string[]; open: boolean; onClose: () => void }) {
  const [done, setDone] = useState(() => seen(id))
  if (done && !open) return null
  return (
    <div className="lab-guide" data-testid="guide">
      <ol>{steps.map(s => <li key={s}>{s}</li>)}</ol>
      <button type="button" onClick={() => { try { localStorage.setItem(`lab-guide:${id}`, '1') } catch { /* private window: shown again next time */ } setDone(true); onClose() }}>Got it</button>
    </div>
  )
}

/** An interval on a 0-100 line: the bar is what is plausible, the mark is what was measured. */
export function Interval({ lower, rate, upper, color }: { lower: number; rate: number; upper: number; color: string }) {
  const pct = (v: number) => `${(Math.max(0, Math.min(1, v)) * 100).toFixed(1)}%`
  return (
    <div className="lab-interval" role="img" aria-label={`${Math.round(rate * 100)} percent, between ${Math.round(lower * 100)} and ${Math.round(upper * 100)}`} style={{ ['--hue' as string]: color }}>
      <i style={{ left: pct(lower), width: pct(upper - lower) }} />
      <b style={{ left: pct(rate) }} />
    </div>
  )
}

export function Keys({ children }: { children: ReactNode }) {
  return <footer className="lab-keys">{children}</footer>
}
