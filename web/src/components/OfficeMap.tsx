import { OfficeRoom } from './OfficeRoom'
import { useEffect, useMemo, useState } from 'react'
import { Agent, api, OfficePresenceItem, Task } from '../api'

export function officeTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return 'Encargo sin descripción'
  if (/^\d+$/.test(clean)) return `Texto del encargo: ${clean}`
  const url = clean.match(/\bfetch\s+(https?:\/\/\S+)/i)?.[1]
  if (url) { try { return `Consultar ${new URL(url.replace(/[),.;]+$/, '')).hostname}` } catch { /* keep source text */ } }
  let substantive = clean.replace(/^(?:(?:read[- ]only(?:\s+(?:research|audit))?|do not edit(?: any file| anything)?|sin modificar)[.:]?\s*)+/i, '').trim()
  substantive = substantive.replace(/^1\)\s*/, '') || clean
  if (/^run exactly:\s*(?:grep|rg|find|python|bash|sh)\b/i.test(substantive)) return 'Ejecutar el comando indicado'
  const sentence = substantive.split(/(?<=[.!?])\s/)[0] || substantive
  return sentence.length > 76 ? `${sentence.slice(0, 73).trimEnd()}…` : sentence
}
export function colombiaNight(date = new Date()): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Bogota', hour: 'numeric', hourCycle: 'h23' }).format(date))
  return hour < 6 || hour >= 18
}
const CAST = ['Kira', 'Nova', 'Lía', 'Teo', 'Max', 'Orión', 'Qwen', 'Llama', 'Echo']
const LABEL: Record<string,string> = { libre:'Libre', trabajando:'Trabajando', te_necesita:'Te necesita', sin_cuota:'Sin cuota', sin_senal:'Sin señal actual', proceso:'Actividad sin confirmar', indeterminado:'Estado desconocido' }
const PRESENCE_MESSAGE: Record<OfficePresenceItem['status'], string> = {
  trabajando: 'Hay trabajo en curso.',
  proceso: 'Hay actividad, pero aún no sabemos si corresponde a este puesto.',
  sin_cuota: 'El servicio indica que se agotó la cuota.',
  te_necesita: 'Hay algo en este puesto que requiere tu atención.',
  libre: 'Este puesto está disponible.',
  sin_senal: 'No hay una señal reciente de este puesto.',
  indeterminado: 'No hay una señal reciente de este puesto.',
}
const SYMBOL: Record<string,string> = { libre:'●', trabajando:'▶', te_necesita:'◆', sin_cuota:'■', sin_senal:'○', proceso:'◇', indeterminado:'?' }
const historyLabel = (s: string) => ({idle:'en espera', working:'trabajando', finished:'terminado', done:'terminado', blocked:'bloqueado', closed:'cerrado', unknown:'desconocido'} as Record<string,string>)[s] || s
const elapsed = (since: number, now: number) => { const n = Math.max(0, Math.floor(now - since)); return n < 60 ? `${n} s` : n < 3600 ? `${Math.floor(n/60)} min` : `${Math.floor(n/3600)} h ${Math.floor((n%3600)/60)} min` }

export function OfficeMap({ agents, tasks, selected, onSelect, onOpenTask = () => {}, onCompose = () => {}, onReview = () => {}, runningIds = [], project = '' }: { agents: Agent[]; tasks: Task[]; selected: string; onSelect: (queue: string) => void; onOpenTask?: (id:number) => void; onCompose?: (queue: string) => void; onReview?: () => void; runningIds?: number[]; project?: string }) {
  const [night, setNight] = useState(() => colombiaNight())
  const [now, setNow] = useState(() => Date.now()/1000)
  const [hovered, setHovered] = useState<string | null>(null)
  const [presence, setPresence] = useState<Record<string,OfficePresenceItem>>({})
  const [history, setHistory] = useState<Array<{name: string; status: string; at: number; stay?: {room:string; start:number; end:number}}>>([])
  const [events, setEvents] = useState<Array<{at:number}>>([])
  const [detailOpen, setDetailOpen] = useState(false)
  const [portrait, setPortrait] = useState<string | null>(null)
  const [assignments, setAssignments] = useState<Record<string,string>>(() => { try { return JSON.parse(localStorage.getItem(`caos-office-cast:${project}`) || '{}') } catch { return {} } })
  const queues = useMemo(() => [...agents.map(a => a.name), 'person'], [agents])
  useEffect(() => { let active = true; const load = () => api.getOfficePresence().then(x => { if (active) { setPresence(x.queues); setHistory(x.history || []); setEvents(x.transitions || []) } }).catch(() => { if (active) setPresence({}) }); void load(); const timer = window.setInterval(load, 10000); return () => { active = false; window.clearInterval(timer) } }, [project])
  useEffect(() => { const timer = window.setInterval(() => { setNight(colombiaNight()); setNow(Date.now()/1000) }, 1000); return () => window.clearInterval(timer) }, [])
  useEffect(() => { let live = true; api.getOfficePortrait().then(x => { if (live) setPortrait(x.portrait) }).catch(() => undefined); return () => { live = false } }, [])
  const preferred: Record<string,string> = { claude:'Kira', opencode:'Nova', pickle:'Lía', agy:'Teo', haiku:'Max', codex:'Orión', qwen:'Qwen', llama:'Llama', echo:'Echo' }
  const reserved = new Set(agents.map(a => preferred[a.name]).filter(Boolean))
  const spare = CAST.filter(name => !reserved.has(name))
  const defaults: Record<string,string> = Object.fromEntries(agents.map((a,i) => [a.name, preferred[a.name] || spare.shift() || `Agente ${i + 1}`]))
  const character = (q: string) => q === 'person' ? 'Tú' : assignments[q] || defaults[q]
  const chosen = hovered || selected || queues[0]
  const details = (q: string) => {
    const current = tasks.find(t => t.queue === q && runningIds.includes(t.id))
    const review = tasks.filter(t => t.queue === q && (t.state === 'to_review' || t.state === 'verify' || t.state === 'person'))
    const external = presence[q]
    const state = external?.status || 'indeterminado'
    return { current, review, external, state }
  }
  const active = details(chosen)
  const validSince = (d: ReturnType<typeof details>) => d.external?.status === d.state ? d.external.since : null
  const setCharacter = (queue: string, value: string) => {
    const other = queues.find(q => q !== queue && q !== 'person' && character(q) === value)
    const next = { ...assignments, [queue]: value }
    if (other) next[other] = character(queue)
    setAssignments(next)
    try { localStorage.setItem(`caos-office-cast:${project}`, JSON.stringify(next)) } catch { /* private mode */ }
  }
  const currentText = active.current ? active.current.text : active.review[0]?.text
  const pending = tasks.filter(t => t.queue === chosen && t.status === 'pending').sort((a,b) => (a.position ?? a.id) - (b.position ?? b.id))
  const personCount = tasks.filter(t => t.queue === 'person' && (t.state === 'person' || t.state === 'to_review' || t.state === 'verify')).length
  return <section className={`office-map ${night ? 'night' : 'day'}`} aria-label="Plano de puestos y colas" data-period={night ? 'noche' : 'día'}>
    <div className="office-scene-layout"><div className="office-scene" aria-label="Sala de control">
      <OfficeRoom night={night} tasks={tasks} runningIds={runningIds} presence={presence} events={events} queues={queues} cast={Object.fromEntries(queues.map(q => [q, character(q)]))} onReview={onReview} onSelect={q => { setHovered(q); setDetailOpen(true); onSelect(q) }} />
    </div>
    <aside className={`seat-panel ${detailOpen ? "is-open" : ""}`} aria-label="Detalle del puesto" aria-live="polite">
      <button type="button" className="office-close" aria-label="Cerrar detalle del puesto" onClick={() => setDetailOpen(false)}>×</button>
      <div className="seat-portrait" aria-label={chosen === 'claude' && portrait ? 'Ficha aprobada de Kira' : 'Retrato pendiente'}>
        {chosen === 'claude' && portrait ? <img src={`data:image/png;base64,${portrait}`} alt="Ficha aprobada de Kira" /> : <div className="seat-portrait-placeholder" aria-hidden="true"><span/><i/></div>}
      </div>
      <span className="seat-panel-caption">PUESTO SELECCIONADO</span><h2>{character(chosen) || 'Sin personaje'}</h2><p>Cola {chosen === 'person' ? 'Persona' : chosen}</p>
      <button type="button" className="btn btn-sm" onClick={() => onCompose(chosen)}>Repartir a esta cola</button>
      <p className={`seat-state state-${active.state}`}>{chosen === 'person' ? `Tienes pendientes (${personCount})` : `${SYMBOL[active.state]} ${LABEL[active.state]}`}</p>
      <p>{active.current ? `En ejecución #${active.current.id}` : active.review.length ? `${active.review.length} entrega(s) por atender` : 'Sin encargo del tablero asociado'}</p>
      {currentText && <details className="seat-task"><summary>{active.current ? "En ejecución" : "Entrega por atender"} · {officeTitle(currentText)} · Ver completo</summary><p className="seat-full-text">{currentText}</p></details>}
      <h3>En la cola · {pending.length}</h3>
      {pending.length ? <ul className="seat-queue">{pending.map(t => <li key={t.id}><button type="button" onClick={() => { setDetailOpen(false); onOpenTask(t.id) }}>#{t.id} · {officeTitle(t.text)}</button></li>)}</ul> : <p>Sin encargos pendientes en esta cola.</p>}
      <p>{validSince(active) ? `${active.external?.since_exact ? 'En este estado desde hace' : 'Observado desde hace al menos'} ${elapsed(validSince(active)!, now)}` : 'Tiempo de estado: sin dato'}</p>
      <p>{active.current && active.state === 'trabajando'
        ? 'Está trabajando en un encargo del tablero.'
        : PRESENCE_MESSAGE[active.state]}</p>
      <details className="office-history">
        <summary>Detalle técnico</summary>
        <p className="seat-source">Cuota: {active.external?.quota_signal || 'sin dato'}</p>
        <p className="seat-source">{active.current && active.state === 'trabajando' ? 'Fuente: ejecución del harness' : active.external?.source || 'Sin fuente actual'}{active.external?.processes ? ` · ${active.external.processes} proceso(s) del proveedor, sin atribuir` : ''}</p>
        {active.external?.history && <p className="seat-source">Último registro histórico: {new Date(active.external.history.at*1000).toLocaleString('es-CO', { timeZone:'America/Bogota' })} · {historyLabel(active.external.history.status)} {active.external.history.room ? `· ${active.external.history.room}` : ''}</p>}
      </details>
      {history.length > 0 && <details className="office-history"><summary>Historial del agent-board</summary><p>Último registro guardado; no acredita presencia actual.</p>{history.slice(0,8).map((h,i) => <p key={`${h.name}-${i}`}>{h.name} · {historyLabel(h.status)} · {new Date(h.at*1000).toLocaleString('es-CO', { timeZone:'America/Bogota' })}{h.stay ? ` · ${h.stay.room}` : ''}</p>)}</details>}
      {chosen !== 'person' && <label>Personaje de esta cola <select value={character(chosen)} onChange={e => setCharacter(chosen,e.target.value)}>{[...new Set([...CAST, character(chosen)])].map(name => <option key={name}>{name}</option>)}</select></label>}
    </aside></div>
    <div className="office-mobile-period">{night ? 'Noche' : 'Día'} · hora de Colombia</div>
    <div className="office-mobile-list">{queues.map(q => { const d=details(q); const text=d.current?.text || d.review[0]?.text; return <button key={q} type="button" onClick={() => { setHovered(q); setDetailOpen(true); onSelect(q) }}><b>{character(q)} · {q === 'person' ? 'Persona' : q}</b><span className={`state-${d.state}`}>{SYMBOL[d.state]} {LABEL[d.state]}</span><span>{text ? officeTitle(text) : 'Sin encargo activo confirmado'}</span><small>{validSince(d) ? `${d.external?.since_exact ? 'En estado' : 'Observado al menos'}: ${elapsed(validSince(d)!,now)}` : 'Tiempo de estado: sin dato'}</small></button> })}</div>
  </section>
}
