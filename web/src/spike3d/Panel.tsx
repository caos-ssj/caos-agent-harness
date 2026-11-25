import type { ReactNode } from 'react'

/** One reading, large: what this instrument says right now. */
export function Hero({ value, of, label, sub, tone }: { value: ReactNode; of?: ReactNode; label: string; sub?: ReactNode; tone?: 'ok' | 'bad' | 'needs' }) {
  return (
    <div className="lab-hero" data-tone={tone}>
      <strong>{value}{of !== undefined && <i>{of}</i>}</strong>
      <span>{label}{sub !== undefined && sub !== null && <small>{sub}</small>}</span>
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
