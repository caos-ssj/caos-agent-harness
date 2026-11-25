import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Agent, SkillInfo } from '../api'
import { cast, type Queue } from './Cast'
import { ExpertSelect, readOnlyNote } from './ExpertSelect'
import { agentName } from './labData'
import { useKept } from './kept'
import { api, seatOptions } from './seats'

/** Something asked from another console: who should do it and the text to start from. `n` makes every request new. */
export interface Ask { n: number; target?: string; text?: string; expert?: string }

const PLAN = '#plan'

/** Give work from anywhere in the room: one agent, or a plan for several. Nothing starts without a second, explicit yes. */
export function CommandBar({ agents, roster, skills, blocked, ask, onPlan, onCreated, onOpen }: {
  agents: ReadonlySet<string>
  roster: readonly Agent[]
  skills: readonly SkillInfo[]
  blocked: string | null
  ask: Ask | null
  onPlan: (goal: string) => void
  onCreated: (id: number, queue: string) => Promise<unknown>
  onOpen: (queue: string) => void
}) {
  const options = seatOptions(agents)
  const [keptTarget, setTarget] = useKept('orden:destino', options[0] ?? PLAN)
  const target = keptTarget === PLAN || options.includes(keptTarget) ? keptTarget : options[0] ?? PLAN
  const [text, setText] = useKept('orden:texto', '')
  const [expert, setExpert] = useKept('orden:experto', '')
  const [readOnly, setReadOnly] = useKept('orden:lectura', true)
  const [open, setOpen] = useState(false)
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ ok: boolean; text: string; queue?: string } | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const root = useRef<HTMLFormElement>(null)
  const skill = skills.some(s => s.name === expert) ? expert : ''
  const asked = readOnly && target !== PLAN ? readOnlyNote(roster, [target], agentName) : null
  const ready = Boolean(text.trim()) && !busy && !blocked

  useEffect(() => {
    if (!ask) return
    if (ask.target && (ask.target === PLAN || options.includes(ask.target))) setTarget(ask.target)
    if (ask.text !== undefined) setText(ask.text)
    if (ask.expert !== undefined) setExpert(ask.expert)
    setArmed(false)
    setOpen(true)
    input.current?.focus()
  }, [ask?.n])
  useEffect(() => { if (blocked) setArmed(false) }, [blocked])
  // Good news leaves by itself; a problem stays until it is read
  useEffect(() => {
    if (!said?.ok) return
    const id = window.setTimeout(() => setSaid(null), 8000)
    return () => window.clearTimeout(id)
  }, [said])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]')
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault()
        setOpen(true)
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  async function send(run: boolean) {
    const words = text.trim()
    if (!words || busy || blocked) return
    if (target === PLAN) {
      onPlan(words)
      setText('')
      setOpen(false)
      input.current?.blur()
      return
    }
    if (run && !armed) return setArmed(true)
    setArmed(false)
    setBusy(true)
    setSaid(null)
    try {
      const out = await api.addTask({ text: words, queue: target, research: readOnly, ...(skill ? { skill } : {}) })
      setText('')
      const why = run ? await api.runTask(out.id).then(r => (r.started === false ? 'it did not start' : null), e => (e instanceof Error && e.message ? e.message : 'it did not start')) : null
      setSaid(!run
        ? { ok: true, text: `#${out.id} waits in ${agentName(target)}'s queue.`, queue: target }
        : why === null ? { ok: true, text: `${agentName(target)} started #${out.id}.`, queue: target }
          : { ok: false, text: `#${out.id} was created and waits: ${why}.`, queue: target })
      setOpen(false)
      input.current?.blur()
      await onCreated(out.id, target).catch(() => undefined)
    } catch (error) {
      setSaid({ ok: false, text: `The task was not created${error instanceof Error && error.message ? `: ${error.message}` : ''}. Your text is still here.` })
    } finally {
      setBusy(false)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    void send(true)
  }

  return (
    <form className="lab-command" ref={root} data-open={open} data-testid="command-bar" onSubmit={submit}
      onFocus={() => setOpen(true)}
      onBlur={e => { if (!root.current?.contains(e.relatedTarget as Node | null) && !text.trim() && !armed) setOpen(false) }}
      onKeyDown={e => {
        if (e.key !== 'Escape') return
        // One step back at a time, and the room behind does not hear it
        e.stopPropagation()
        e.nativeEvent.stopImmediatePropagation()
        if (armed) setArmed(false)
        else { setOpen(false); (document.activeElement as HTMLElement | null)?.blur() }
      }}>
      <div className="lab-command-line">
        <select aria-label="Who does it" data-testid="command-target" value={target} onChange={e => { setArmed(false); setTarget(e.target.value) }}
          style={{ ['--hue' as string]: target === PLAN ? '#5CE1E6' : cast[target as Queue]?.accent ?? '#B4C8DA' }}>
          {options.map(q => <option key={q} value={q}>{agentName(q)}</option>)}
          <option value={PLAN}>Plan for several</option>
        </select>
        <textarea ref={input} rows={1} data-testid="command-input" aria-label="Task" value={text}
          placeholder={target === PLAN ? 'Write a goal: it opens as a plan you can edit' : `Give ${agentName(target)} a task`}
          onChange={e => { setArmed(false); setText(e.target.value) }}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(true) }
          }} />
        {!open && <kbd aria-hidden="true">/</kbd>}
        <button type="submit" className="btn-accept" data-testid="command-run" disabled={!ready}>
          {busy ? 'Sending…' : target === PLAN ? 'Open plan' : armed ? 'Confirm' : 'Run…'}
        </button>
        {target !== PLAN && open && (armed
          ? <button type="button" onClick={() => setArmed(false)}>Cancel</button>
          : <button type="button" data-testid="command-queue" disabled={!ready} onClick={() => void send(false)}>Queue</button>)}
      </div>
      {open && target !== PLAN && (
        <div className="lab-command-more">
          <label className="tech-check"><input type="checkbox" checked={readOnly} onChange={e => { setArmed(false); setReadOnly(e.target.checked) }} /> Read-only</label>
          <ExpertSelect skills={skills} value={skill} onChange={name => { setArmed(false); setExpert(name) }} label="Works as" />
          <small>{armed
            ? `${agentName(target)} starts now${skill ? ` as ${skill}` : ''}, ${readOnly ? (asked ? 'asked not to write' : 'read-only') : 'and may write files'}. It spends quota.`
            : asked ?? ''}</small>
        </div>
      )}
      {(said || (open && blocked)) && (
        <p className="lab-command-said" role="status" data-ok={blocked ? false : said!.ok}>
          {blocked && open ? blocked : said!.text}
          {said?.queue && !blocked && <button type="button" onClick={() => { onOpen(said.queue!); setSaid(null) }}>Open</button>}
          {said && <button type="button" aria-label="Dismiss" onClick={() => setSaid(null)}>×</button>}
        </p>
      )}
    </form>
  )
}
