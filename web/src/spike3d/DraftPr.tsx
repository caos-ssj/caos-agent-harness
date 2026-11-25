import { useState } from 'react'
import { api, type PrPreview } from '../api'

/** From what was saved to a draft on GitHub. Looking publishes nothing; publishing sends exactly what was looked at. */
export function DraftPr({ blocked }: { blocked: string | null }) {
  const [p, setP] = useState<PrPreview | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ ok: boolean; text: string; url?: string | null } | null>(null)
  const fail = (e: unknown) => setSaid({ ok: false, text: e instanceof Error && e.message ? e.message : 'The engine did not answer.' })
  const look = () => { setBusy(true); setSaid(null); setArmed(false); void api.previewPr().then(x => { setP(x); setTitle(x.title); setBody(x.body) }, fail).finally(() => setBusy(false)) }
  if (!p) return <div className="lab-pr"><div className="tech-sheet-actions"><button type="button" disabled={busy || Boolean(blocked)} onClick={look}>Prepare a draft pull request…</button></div>{said && <small role="status">{said.text}</small>}</div>
  return (
    <div className="lab-pr" data-testid="draft-pr">
      {!p.ready && <p className="lab-empty">{`Not possible now: ${p.why}.`}</p>}
      {p.ready && !said?.ok && (
        <>
          <p className="lab-digest">{p.commits.length} {p.commits.length === 1 ? 'commit' : 'commits'} and {p.files.length} {p.files.length === 1 ? 'file' : 'files'} go to {p.remote?.url}, as a draft over {p.base}.</p>
          <ul className="lab-lines">{p.commits.slice(0, 8).map(c => <li key={c.sha}><span className="spike-mono-id">{c.sha}</span><strong>{c.title}</strong></li>)}</ul>
          <label>Title<input type="text" value={title} onChange={e => { setArmed(false); setTitle(e.target.value) }} /></label>
          <label>Text<textarea rows={5} value={body} onChange={e => { setArmed(false); setBody(e.target.value) }} /></label>
          <div className="tech-sheet-actions">
            {armed
              ? <><button type="button" className="btn-accept" disabled={busy || Boolean(blocked)} onClick={() => { setBusy(true); void api.publishPr(p.tip!, title, body).then(r => setSaid({ ok: true, text: r.existed ? 'The branch was updated; the draft already existed.' : 'The draft is open.', url: r.url }), fail).finally(() => { setBusy(false); setArmed(false) }) }}>Confirm: publish this draft</button><button type="button" onClick={() => setArmed(false)}>Cancel</button></>
              : <button type="button" className="btn-accept" disabled={busy || Boolean(blocked) || !title.trim()} onClick={() => setArmed(true)}>Publish the draft…</button>}
            <button type="button" disabled={busy} onClick={look}>Look again</button>
          </div>
          {armed && <small>It leaves this machine: the branch is pushed and a draft pull request is opened.</small>}
        </>
      )}
      {said && <p className="spike-rd-stamp" role="status" data-ok={said.ok}>{said.text} {said.url && <a href={said.url} target="_blank" rel="noreferrer">Open it</a>}</p>}
    </div>
  )
}
