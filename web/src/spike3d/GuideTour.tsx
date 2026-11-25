import { useEffect, useState } from 'react'
import { TOOL, type ToolId } from './names'

export interface Stop { id: ToolId | 'open' | 'close'; zone: string; name: string; what: string; gets: string }
const of = (id: ToolId, zone: string): Stop => ({ id, zone, name: TOOL[id].name, what: TOOL[id].use, gets: TOOL[id].gets })

/** The lab in the order work goes through it. */
export const STOPS: readonly Stop[] = [
  { id: 'open', zone: '', name: 'A lab for AI agents', what: 'Several AI agents work here. Their changes are read and tested, and you have the last word.', gets: 'Work you can judge, with its proof.' },
  of('whiteboard', 'run'), of('agents', 'team'), of('connections', 'team'), of('supercomputador', 'run'), of('mutacion', 'test'), of('tray', 'review'), of('osciloscopio', 'test'),
  of('mesa-holografica', 'test'), of('local', 'run'), of('archivo', 'review'), of('memory', 'team'), of('muro-curvo', 'review'),
  { id: 'close', zone: '', name: 'Ask, check, decide', what: 'Every verdict of yours measures an agent, so you know who to give the next task.', gets: 'A team you know by its results.' },
]
export const STOP_MS = 6500

/** One caption per stop. It moves by itself; the arrows, the space bar and Esc drive it. */
export function GuideTour({ at, playing, onGo, onPlay, onEnd }: { at: number; playing: boolean; onGo: (i: number) => void; onPlay: (on: boolean) => void; onEnd: () => void }) {
  const stop = STOPS[at]
  const [, tick] = useState(0)
  useEffect(() => {
    if (!playing) return
    const t = window.setTimeout(() => (at + 1 < STOPS.length ? onGo(at + 1) : onEnd()), STOP_MS)
    return () => window.clearTimeout(t)
  }, [at, playing])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onEnd()
      else if (e.key === 'ArrowRight') { if (at + 1 < STOPS.length) onGo(at + 1); else onEnd() }
      else if (e.key === 'ArrowLeft') onGo(Math.max(0, at - 1))
      else if (e.key === ' ') { e.preventDefault(); onPlay(!playing); tick(n => n + 1) }
      else return
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [at, playing])
  return (
    <section className="lab-tour" data-zone={stop.zone} data-testid="guide-tour" aria-label="Guided tour" aria-live="polite">
      <div key={stop.id} className="lab-tour-text">
        <small>{at + 1} of {STOPS.length}</small>
        <h2>{stop.name}</h2>
        <p>{stop.what}</p>
        <p className="lab-tour-gets"><b>You get</b> {stop.gets}</p>
      </div>
      <footer>
        <div className="lab-tour-bar" aria-hidden="true">{STOPS.map((s, i) => <i key={s.id} data-done={i < at} data-now={i === at} style={{ ['--ms' as string]: `${STOP_MS}ms`, animationPlayState: playing ? 'running' : 'paused' }} />)}</div>
        <button type="button" onClick={() => onGo(Math.max(0, at - 1))} disabled={at === 0}>Back</button>
        <button type="button" onClick={() => onPlay(!playing)}>{playing ? 'Pause' : 'Play'}</button>
        <button type="button" onClick={() => (at + 1 < STOPS.length ? onGo(at + 1) : onEnd())}>{at + 1 < STOPS.length ? 'Next' : 'Finish'}</button>
        <button type="button" aria-label="Close the tour" onClick={onEnd}>×</button>
      </footer>
    </section>
  )
}
