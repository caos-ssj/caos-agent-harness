import { useEffect, useRef, useState } from 'react'
import { FORMATS, type Format } from './Recorder'

/** Only appears while the pointer moves, and never inside the picture: the recorder copies the canvas, not the page. */
export function PublicControls({ format, onFormat, touring, recording, message, onGuide, onTour, onRecord, onPhoto, onExit }: {
  format: Format
  onFormat: (f: Format) => void
  touring: boolean
  recording: boolean
  message: string
  onGuide: () => void
  onTour: () => void
  onRecord: () => void
  onPhoto: () => void
  onExit: () => void
}) {
  const [awake, setAwake] = useState(true)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => {
    const wake = () => {
      setAwake(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setAwake(false), 2600)
    }
    wake()
    window.addEventListener('pointermove', wake)
    window.addEventListener('keydown', wake)
    return () => {
      window.clearTimeout(timer.current)
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('keydown', wake)
    }
  }, [])
  return (
    <div className="lab-public-controls" data-awake={awake || recording} data-testid="public-controls" role="toolbar" aria-label="Public view">
      {(Object.keys(FORMATS) as Format[]).map(f => (
        <button key={f} type="button" data-format={f} aria-pressed={format === f} disabled={recording} onClick={() => onFormat(f)}>{FORMATS[f].label}</button>
      ))}
      <button type="button" data-testid="public-tour" aria-pressed={touring} onClick={onTour}>{touring ? 'Stop tour' : 'Tour'}</button>
      <button type="button" data-testid="public-guide" disabled={recording} onClick={onGuide}>Record explained tour</button>
      <button type="button" data-testid="public-record" aria-pressed={recording} onClick={onRecord}>{recording ? 'Stop recording' : 'Record tour'}</button>
      <button type="button" data-testid="public-photo" disabled={recording} onClick={onPhoto}>Photo</button>
      <button type="button" data-testid="public-exit" onClick={onExit}>Exit <kbd>Esc</kbd></button>
      {message && <span role="status">{message}</span>}
    </div>
  )
}
