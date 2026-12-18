import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CameraPreset } from './Camera'
import { getLang, setLang } from '../i18n'
import { chime, setSound, soundOn } from './Sound'
import type { QualityLevel, QualityStatus } from './Quality'
import type { DayPhase } from './Period'

export type Ambience = 'auto' | DayPhase

const AMBIENCE: readonly [Ambience, string][] = [
  ['auto', 'Time of day'], ['noche', 'Night'], ['amanecer', 'Dawn'], ['día', 'Day'], ['atardecer', 'Dusk'],
]
const CAMERAS: readonly [CameraPreset, string][] = [
  ['laboratorio', 'Console'], ['planta', 'Plan view'], ['racks', 'Racks'], ['ciudad', 'City'], ['balcon', 'Balcony'], ['rotulo', 'Sign'],
]
const EFFECTS: readonly [CameraPreset, string][] = [
  ['efecto-encargo', 'New task'], ['efecto-aterrizaje', 'Change landed'], ['tuberia', 'Pipeline'], ['interaccion', 'Handoff'],
]

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="lab-set-row" role="group" aria-label={label}><span>{label}</span><div>{children}</div></div>
}

/** Everything that is not navigating or deciding lives here, so the lab keeps one menu. */
export function SettingsMenu(p: {
  ambience: Ambience
  onAmbience: (a: Ambience) => void
  fps: number | null
  quality: QualityStatus
  onQuality: (q: QualityLevel) => void
  camera: CameraPreset
  onCamera: (c: CameraPreset) => void
  rain: boolean
  onRain: () => void
  labels: boolean
  onLabels: () => void
  perf: boolean
  onPerf: () => void
  simLocal: boolean
  onSimLocal: () => void
  sim: boolean
  onSim: () => void
  onPublic: () => void
  onBrowser: () => void
  browserError: boolean
}) {
  const [open, setOpen] = useState(false)
  const [sound, setSoundState] = useState(soundOn)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      setOpen(false)
      root.current?.querySelector('button')?.focus()
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', esc, true)
    return () => { window.removeEventListener('pointerdown', outside); window.removeEventListener('keydown', esc, true) }
  }, [open])
  return (
    <div className="lab-settings" ref={root}>
      <button type="button" data-testid="settings-toggle" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(v => !v)}>Settings</button>
      {open && (
        <div className="lab-settings-pop" data-testid="settings-menu">
          <Row label="Language">
            <button type="button" data-lang="en" aria-pressed={getLang() === 'en'} onClick={() => getLang() !== 'en' && setLang('en')}>English</button>
            <button type="button" data-lang="es" aria-pressed={getLang() === 'es'} onClick={() => getLang() !== 'es' && setLang('es')}>Español</button>
          </Row>
          <Row label="Light">
            {AMBIENCE.map(([id, label]) => <button key={id} type="button" data-ambience={id} aria-pressed={p.ambience === id} onClick={() => p.onAmbience(id)}>{label}</button>)}
          </Row>
          <Row label="Camera">
            {CAMERAS.map(([id, label]) => <button key={id} type="button" data-vista={id} aria-pressed={p.camera === id} onClick={() => p.onCamera(id)}>{label}</button>)}
          </Row>
          <Row label="Quality">
            {(['alta', 'media', 'baja'] as const).map(q => (
              <button key={q} type="button" data-quality-btn={q} aria-pressed={p.quality.level === q} onClick={() => p.onQuality(q)}>
                {{ alta: 'High', media: 'Medium', baja: 'Low' }[q]}{p.quality.autoDropped && p.quality.level === q ? ' (auto)' : ''}
              </button>
            ))}
          </Row>
          <Row label="Show">
            <button type="button" aria-pressed={p.labels} onClick={p.onLabels} data-testid="labels-toggle">Labels <kbd>L</kbd></button>
            <button type="button" aria-pressed={p.rain} onClick={p.onRain} data-testid="rain-toggle">Rain</button>
            <button type="button" aria-pressed={sound} data-testid="sound-toggle" onClick={() => { setSound(!sound); setSoundState(!sound); if (!sound) chime('arrived') }}>Sound</button>
            <button type="button" aria-pressed={p.perf} onClick={p.onPerf}>Performance {p.fps ?? '—'} FPS <kbd>P</kbd></button>
            <button type="button" onClick={p.onBrowser}>Open in browser</button>
          </Row>
          {p.browserError && <p role="status">Could not open the local session.</p>}
          <Row label="Share">
            <button type="button" data-testid="public-enter" onClick={() => { setOpen(false); p.onPublic() }}>Public view</button>
            <small>Hides menus and task text, keeps the numbers, and lets you record.</small>
          </Row>
          <Row label="Simulation">
            <button type="button" aria-pressed={p.sim} onClick={p.onSim} data-testid="sim-toggle">{p.sim ? 'Back to live data' : 'Simulate the team'}</button>
            <button type="button" aria-pressed={p.simLocal} onClick={p.onSimLocal} data-testid="sim-local-toggle">Simulate Local room</button>
          </Row>
          {p.sim && (
            <Row label="Effects">
              {EFFECTS.map(([id, label]) => <button key={id} type="button" data-vista={id} aria-pressed={p.camera === id} onClick={() => p.onCamera(id)}>{label}</button>)}
            </Row>
          )}
          <small>Wheel: zoom · Drag: move · Double-click an agent: focus · Home: overview</small>
        </div>
      )}
    </div>
  )
}
