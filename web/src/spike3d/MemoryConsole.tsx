import { useEffect, useState } from 'react'
import { api, type ProjectNote, type ProjectNotes } from '../api'
import { Hero, Now, Proof, Says } from './Panel'

/** What the next plan will know. Nothing an agent proposed gets there before a person keeps it. */
export function MemoryConsole({ blocked, onNotes }: { blocked: string | null; onNotes?: (n: ProjectNotes) => void }) {
  const [notes, setNotes] = useState<ProjectNotes | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [text, setText] = useState('')
  const why = (e: unknown) => setFailed(e instanceof Error && e.message ? e.message : 'The engine did not answer.')
  useEffect(() => {
    let on = true
    api.getNotes().then(n => { if (on) setNotes(n) }, e => { if (on) why(e) })
    return () => { on = false }
  }, [])
  useEffect(() => { if (notes) onNotes?.(notes) }, [notes])
  const decide = (n: ProjectNote, keep: boolean) => { setFailed(null); void api.decideNote(n.id, keep).then(setNotes, why) }
  const row = (n: ProjectNote, keep: boolean) => (
    <li key={n.id}>
      <strong>{n.text}</strong>
      {n.task !== null && <small>from plan #{n.task}</small>}
      <div className="tech-sheet-actions">
        {keep && <button type="button" className="btn-accept" disabled={Boolean(blocked)} onClick={() => decide(n, true)}>Keep</button>}
        <button type="button" disabled={Boolean(blocked)} onClick={() => decide(n, false)}>{keep ? 'Discard' : 'Let go'}</button>
      </div>
    </li>
  )
  return (
    <div className="lab-frame" data-testid="memory-console">
      <Says><Hero value={notes ? notes.kept.length : '—'} label={notes?.kept.length === 1 ? 'thing every plan knows' : 'things every plan knows'} sub={notes ? `${notes.offered.length} proposed, waiting for you` : failed ?? 'reading…'} tone={notes?.offered.length ? 'needs' : undefined} /></Says>
      <Now title={notes?.offered.length ? 'Proposed by the last plans' : undefined}>
        {notes && notes.offered.length > 0 && <ul className="lab-lines">{notes.offered.map(n => row(n, true))}</ul>}
        <form onSubmit={e => { e.preventDefault(); setFailed(null); void api.addNote(text).then(n => { setNotes(v => ({ offered: v?.offered ?? [], kept: [...(v?.kept ?? []), n] })); setText('') }, why) }}>
          <label>Tell every plan
            <input type="text" value={text} maxLength={240} onChange={e => setText(e.target.value)} placeholder="One sentence nobody could read in the files" />
          </label>
          <div className="tech-sheet-actions"><button type="submit" className="btn-accept" disabled={!text.trim() || Boolean(blocked)}>Keep it</button></div>
        </form>
        {(failed || blocked) && <p className="spike-rd-stamp" data-ok={false} role="status">{failed ?? blocked}</p>}
      </Now>
      <Proof title="What is kept">{notes?.kept.length ? <ul className="lab-lines">{notes.kept.map(n => row(n, false))}</ul> : <p className="lab-empty">Nothing yet. When a plan ends it may propose a sentence, and you decide.</p>}</Proof>
    </div>
  )
}
