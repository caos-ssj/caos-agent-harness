import { useEffect, useState, type ReactNode } from 'react'
import { api, type ActivityEvent, type LabMutationGroup, type LabMutationItem, type OfficeLab, type OfficeOrchestration, type RouterResponse, type Task } from '../api'
import { activeSeats } from './seats'
import { BRAIN_REGIONS } from './Brain'
import type { LabInstrumentId } from './Camera'
import { cast, poses as poseLabel, queues, type FigureState, type Queue } from './Cast'
import { CHANNELS, CHANNEL_COLOR, CHANNEL_LABEL, EVENT_LABEL, agentName, channelOf, faultName, faultStatus, mutationScore, delegations, eventsPerDay, isWorking, type AgentLink, type BusChannel } from './labData'
import { INSTRUMENTS, SECTOR_COLOR } from './LabZones'
import { useKept } from './kept'

/** What it is, what goes in, what comes out. One sentence each, no jargon. */
export const EXPLAIN: Record<LabInstrumentId, { what: string; takes: string; gives: string }> = {
  mutacion: {
    what: 'Breaks the code on purpose to check that the tests notice.',
    takes: 'Faults planted on purpose in the code.',
    gives: 'Which ones the suite catches and which ones escape.',
  },
  local: {
    what: 'The models that run on this machine, no cloud.',
    takes: 'Your question and one or two installed models.',
    gives: 'Their answers with the real time taken.',
  },
  osciloscopio: {
    what: 'The pulse of the lab: what happened and on which channel.',
    takes: 'The events of the board.',
    gives: 'A timeline per channel you can filter.',
  },
  archivo: {
    what: 'The memory of everything researched.',
    takes: 'The deliveries on the board and your questions.',
    gives: 'A search over what each agent answered.',
  },
  supercomputador: {
    what: 'Decides which model can handle each task and shows the queue.',
    takes: 'Tasks and the measured precision of each system.',
    gives: 'The route: local model, larger model or human review.',
  },
  'mesa-holografica': {
    what: 'Puts two agents on the same problem.',
    takes: 'One hypothesis and two agents.',
    gives: 'Both deliveries side by side, with time and differences.',
  },
  cerebro: {
    what: 'The map of who is thinking now. Each region is an agent.',
    takes: 'Each agent\'s signal and the plans in progress.',
    gives: 'Who works, who waits and which agents are linked.',
  },
  'muro-curvo': {
    what: 'The state of the team on three screens.',
    takes: 'Events, delegations and desks.',
    gives: 'Recent activity, team network and weekly rhythm.',
  },
}

export function Explainer({ what, takes, gives }: { what: string; takes: string; gives: string }) {
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem('lab-explain') === 'si' } catch { return false }
  })
  return (
    <details className="lab-explainer" data-testid="instrument-explainer" open={open}
      onToggle={e => {
        const now = e.currentTarget.open
        setOpen(now)
        try { localStorage.setItem('lab-explain', now ? 'si' : 'no') } catch { /* private window: keep it for this visit */ }
      }}>
      <summary>{what}</summary>
      <dl>
        <div><dt>Takes</dt><dd>{takes}</dd></div>
        <div><dt>Gives</dt><dd>{gives}</dd></div>
      </dl>
    </details>
  )
}

const Empty = ({ children }: { children: ReactNode }) => <p className="lab-empty">{children}</p>

// --- Mutation ----------------------------------------------------------------------------

const GROUP: Record<LabMutationGroup, { label: string; color: string }> = {
  pipeline: { label: 'Pipeline', color: '#6EE7B7' },
  board: { label: 'Board', color: '#5CE1E6' },
  router: { label: 'Router', color: '#A78BFA' },
}

export function MutationConsole({ lab, busy, stamp, onReload }: {
  lab: OfficeLab | null
  busy: boolean
  stamp: { ok: boolean; text: string } | null
  onReload: () => void
}) {
  const [filter, setFilter] = useState<'all' | LabMutationGroup>('all')
  const [picked, setPicked] = useState<number | null>(null)
  const items: LabMutationItem[] = lab?.mutation.items ?? []
  const selected = items.find(i => i.id === picked) ?? null
  const escaped = items.filter(i => i.status !== 'detectada')
  return (
    <div className="spike-rd-module" data-testid="mutation-inspector">
      <div className="lab-bignum">
        <strong>{mutationScore(lab)}</strong>
        <span>faults caught{!lab ? <small>report not read</small> : lab.mutation.total > 0 ? <small>from {lab.mutation.source}</small> : <small>no report in this project</small>}</span>
      </div>
      {escaped.length > 0 && (
        <ul className="lab-escaped" data-testid="mutation-escaped">
          {escaped.map(item => (
            <li key={item.id}>
              <button type="button" onClick={() => setPicked(item.id)}><b>Escaped</b> {faultName(item.label)}</button>
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 && <div className="tech-sheet-actions" data-testid="mutation-group-filter">
        <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All ({items.length})</button>
        {(Object.keys(GROUP) as LabMutationGroup[]).map(g => (
          <button key={g} type="button" aria-pressed={filter === g} onClick={() => setFilter(g)}>
            {GROUP[g].label} ({lab?.mutation.groups[g] ?? 0})
          </button>
        ))}
      </div>}
      {items.length ? (
        <div className="lab-matrix" data-testid="mutation-matrix-grid" role="group" aria-label="Planted faults">
          {items.map(item => (
            <button
              key={item.id}
              type="button"
              data-status={item.status}
              data-dim={filter !== 'all' && filter !== item.group}
              aria-pressed={picked === item.id}
              aria-label={`Fault ${item.id}: ${faultName(item.label)}, ${faultStatus(item.status)}`}
              style={{ ['--cell' as string]: item.status === 'detectada' ? GROUP[item.group].color : '#F87171' }}
              onClick={() => setPicked(item.id)}
            >
              {String(item.id).padStart(2, '0')}
            </button>
          ))}
        </div>
      ) : <Empty>This project has no mutation report.</Empty>}
      {selected ? (
        <div className="lab-card" data-testid="mutation-selected-card">
          <span className="spike-mono-id">#{String(selected.id).padStart(2, '0')} · {GROUP[selected.group].label}</span>
          <strong>{faultName(selected.label)}</strong>
          <em data-status={selected.status}>{faultStatus(selected.status)}</em>
        </div>
      ) : items.length > 0 && <Empty>Pick a cell to see which fault it planted.</Empty>}
      <button type="button" className="btn-accept" data-testid="mutation-verify-btn" disabled={busy} onClick={onReload}>
        {busy ? 'Reading…' : 'Read the report again'}
      </button>
      {stamp && <p className="spike-rd-stamp" data-ok={stamp.ok} data-testid="mutation-verify-status">{stamp.text}</p>}
      {lab && lab.tests.pytest_count + lab.tests.vitest_count > 0 && <small className="lab-note">{lab.tests.pytest_count} pytest and {lab.tests.vitest_count} vitest tests counted in {lab.tests.source}. This button reads the report; it does not run the suite.</small>}
    </div>
  )
}

// --- Oscilloscope ------------------------------------------------------------------------

export function OscilloscopeConsole({ events }: { events: readonly ActivityEvent[] }) {
  const [channel, setChannel] = useKept<'ALL' | BusChannel>('osc:canal', 'ALL')
  const sorted = [...events].sort((a, b) => a.ts - b.ts)
  const first = sorted[0]?.ts ?? 0
  const span = Math.max(1, (sorted[sorted.length - 1]?.ts ?? 1) - first)
  const visible = sorted.filter(ev => channel === 'ALL' || channelOf(ev) === channel)
  const day = (ts: number) => new Intl.DateTimeFormat('en-US', { ...(span < 300 ? { second: '2-digit' } : { day: '2-digit', month: 'short' }), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ts * 1000)
  return (
    <div className="spike-rd-module" data-testid="oscilloscope-analyzer">
      <div className="tech-sheet-actions" data-testid="oscilloscope-channel-filter">
        {(['ALL', ...CHANNELS] as const).map(ch => (
          <button key={ch} type="button" aria-pressed={channel === ch} onClick={() => setChannel(ch)}
            title={ch === 'ALL' ? 'All channels' : CHANNEL_LABEL[ch]}>
            {ch === 'ALL' ? 'All' : CHANNEL_LABEL[ch]}
          </button>
        ))}
      </div>
      {sorted.length ? (
        <svg className="lab-scope" viewBox="0 0 360 172" data-testid="oscilloscope-svg-visor" role="img"
          aria-label={`${visible.length} events on the timeline`}>
          {CHANNELS.map((ch, i) => {
            const y = 34 + i * 34
            const on = channel === 'ALL' || channel === ch
            const mine = sorted.filter(ev => channelOf(ev) === ch)
            return (
              <g key={ch} opacity={on ? 1 : .16}>
                <text x="4" y={y - 13} fill={CHANNEL_COLOR[ch]}>{CHANNEL_LABEL[ch]} · {mine.length}</text>
                <line x1="4" x2="356" y1={y} y2={y} stroke="#2a3140" />
                {mine.map((ev, k) => (
                  <line key={k} x1={6 + ((ev.ts - first) / span) * 348} x2={6 + ((ev.ts - first) / span) * 348}
                    y1={y} y2={y - 10} stroke={CHANNEL_COLOR[ch]} strokeWidth="2" />
                ))}
              </g>
            )
          })}
          <text x="4" y="166" fill="#93939f">{day(first)}</text>
          <text x="356" y="166" textAnchor="end" fill="#93939f">{day(first + span)}</text>
        </svg>
      ) : <Empty>The board has no events yet.</Empty>}
      <ul className="spike-rd-list">
        {[...visible].reverse().slice(0, 5).map((ev, i) => (
          <li key={`${ev.ts}-${i}`}>
            <span className="spike-mono-id" style={{ color: CHANNEL_COLOR[channelOf(ev)] }}>
              {day(ev.ts)} · {agentName(ev.agent)} · {EVENT_LABEL[ev.kind]} #{ev.task_id}
            </span>
            <strong>{ev.text || ev.note}</strong>
          </li>
        ))}
      </ul>
    </div>
  )
}

// --- Reactor -----------------------------------------------------------------------------

const TIER: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' }

export function ReactorConsole({ tasks, running, onPulse }: {
  tasks: readonly Task[]
  running: ReadonlySet<number>
  onPulse: () => void
}) {
  const [router, setRouter] = useState<RouterResponse | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    api.getRouter().then(r => { if (alive) setRouter(r) }, () => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [])
  const measured = (router?.profiles ?? []).filter(p => p.precision_lo !== null && p.precision_lo !== undefined)
  const best = [...measured].sort((a, b) => (b.precision_lo ?? 0) - (a.precision_lo ?? 0))[0]
  const lo = best?.precision_lo ?? null
  const R = 46
  const turn = 2 * Math.PI * R
  const loads = [...new Set(tasks.map(t => t.queue))].map(queue => ({
    queue,
    run: tasks.filter(t => t.queue === queue && running.has(t.id)).length,
    wait: tasks.filter(t => t.queue === queue && t.status === 'pending').length,
  })).filter(l => l.run + l.wait > 0)
  const top = Math.max(1, ...loads.map(l => l.run + l.wait))
  return (
    <div className="spike-rd-module" data-testid="reactor-console">
      <div className="lab-gauge">
        <svg viewBox="0 0 120 120" role="img" aria-label={lo === null ? 'No measured precision' : `Precision lower bound ${(lo * 100).toFixed(1)} percent`}>
          <circle cx="60" cy="60" r={R} fill="none" stroke="#232a36" strokeWidth="9" />
          {lo !== null && <circle cx="60" cy="60" r={R} fill="none" stroke="#5ce1e6" strokeWidth="9" strokeLinecap="round"
            strokeDasharray={`${turn * lo} ${turn}`} transform="rotate(-90 60 60)" />}
          <text x="60" y="62" textAnchor="middle" className="lab-gauge-num">{lo === null ? '—' : `${(lo * 100).toFixed(1)}%`}</text>
          <text x="60" y="78" textAnchor="middle" className="lab-gauge-sub">lower bound</text>
        </svg>
        <div>
          {router?.source === 'reference' && <small className="lab-reference">Reference baseline · not measured in this project</small>}
          <strong>{best ? best.system : failed ? 'Router did not answer' : router ? 'Not measured' : 'Reading…'}</strong>
          <p>{best
            ? `Lower bound of the best system's precision (95% interval). It answers ${(best.coverage * 100).toFixed(0)}% of cases; ${best.n ?? '—'} measured on ${best.measured}.`
            : 'Nobody has measured model precision in this project.'}</p>
        </div>
      </div>
      {router && router.tiers.length > 0 && (
        <ul className="lab-tiers">
          {router.tiers.map(t => (
            <li key={t.tier} data-action={t.action}>
              <b>{TIER[t.tier] ?? t.tier}</b>
              <span className="lab-bar"><i style={{ width: `${t.needs * 100}%` }} /></span>
              <small>needs {(t.needs * 100).toFixed(0)} % → {t.action === 'route' ? t.system : 'human review'}</small>
            </li>
          ))}
        </ul>
      )}
      <h4>Queue per agent</h4>
      {loads.length ? loads.map(l => (
        <div className="tech-bar-row" key={l.queue}>
          <span>{agentName(l.queue)}</span>
          <div className="tech-bar-track"><div className="tech-bar-fill is-load" style={{ width: `${((l.run + l.wait) / top) * 100}%` }} /></div>
          <small>{l.run} running · {l.wait} queued</small>
        </div>
      )) : <Empty>Nothing running or queued.</Empty>}
      <button type="button" data-testid="reactor-sync-btn" onClick={onPulse}>See the landing pulse in the room</button>
      <small className="lab-note">The pulse is only visual: it lands no change.</small>
    </div>
  )
}

// --- Brain -------------------------------------------------------------------------------

const REGION_PATH: Record<Queue, { d: string; x: number; y: number }> = {
  person: { d: 'M250 44C292 56 322 98 322 138C306 154 282 152 262 144C248 110 246 76 250 44Z', x: 286, y: 108 },
  claude: { d: 'M188 28C212 27 232 34 250 44C246 76 248 110 262 144C240 146 222 142 208 136C190 100 188 64 188 28Z', x: 222, y: 88 },
  codex: { d: 'M138 32C156 28 172 27 188 28C188 64 190 100 208 136C186 132 166 134 150 138C136 104 134 66 138 32Z', x: 168, y: 88 },
  haiku: { d: 'M88 54C104 42 120 36 138 32C134 66 136 104 150 138C132 142 116 148 104 156C90 124 84 88 88 54Z', x: 114, y: 98 },
  opencode: { d: 'M88 54C84 88 90 124 104 156C84 166 58 158 44 136C36 104 56 72 88 54Z', x: 70, y: 118 },
  agy: { d: 'M104 156C116 148 132 142 150 138C186 130 222 142 262 144C282 152 290 160 286 172C262 200 196 206 150 194C126 188 108 174 104 156Z', x: 200, y: 174 },
  pickle: { d: 'M60 168C78 174 94 170 106 174C116 188 130 196 146 200C142 224 96 234 72 212C58 198 56 180 60 168Z', x: 98, y: 208 },
}

export function BrainConsole({ people, runs, links: history, stalled, onAgent, onFocus, onPulse }: {
  people: Record<Queue, FigureState>
  runs: readonly OfficeOrchestration[]
  links: readonly AgentLink[]
  stalled: readonly Task[]
  onAgent: (queue: Queue) => void
  onFocus: (queue: Queue) => void
  onPulse: (queue: Queue) => void
}) {
  const [picked, setPicked] = useState<Queue | null>(null)
  const links = delegations(runs)
  const working = queues.filter(q => isWorking(people[q].pose))
  const current = picked ?? working[0] ?? (history[0] && queues.includes(history[0].from as Queue) ? history[0].from as Queue : 'person')
  const pose = people[current].pose
  const between = history.filter(l => queues.includes(l.from as Queue) && queues.includes(l.to as Queue))
  const outside = history.filter(l => !between.includes(l)).reduce((n, l) => n + l.count, 0)
  const most = Math.max(1, ...between.map(l => l.count))
  const mine = between.filter(l => l.from === current || l.to === current)
  const hanging = stalled.filter(t => (t.agent ?? t.queue) === current)
  const live = (a: string, b: string) => links.some(l => l.state === 'running' && l.from === a && l.to === b)
  const bend = (a: Queue, b: Queue) => {
    const p = REGION_PATH[a], q = REGION_PATH[b]
    return `M${p.x} ${p.y - 16}Q${(p.x + q.x) / 2} ${Math.max(4, (p.y + q.y) / 2 - 34 - .5 * Math.abs(p.x - q.x))} ${q.x} ${q.y - 16}`
  }
  return (
    <div className="spike-rd-module" data-testid="brain-console">
      <div className="lab-bignum">
        <strong>{working.length}<i>/{activeSeats().length}</i></strong>
        <span>agents working<small>{links.length ? `${links.filter(l => l.state === 'running').length} of ${links.length} delegations running` : 'nobody is delegating now'}</small></span>
      </div>
      <svg className="lab-brain" viewBox="24 14 316 240" data-testid="brain-node-map" role="group" aria-label="Brain regions by agent">
        <path d="M146 200C158 214 164 232 160 248L184 248C186 228 182 212 176 202Z" className="lab-stem" />
        {activeSeats().map(q => {
          const on = isWorking(people[q].pose)
          const needs = people[q].pose === 'attention'
          const { d, x, y } = REGION_PATH[q]
          return (
            <g key={q} role="button" tabIndex={0} data-region={q} data-on={on} data-picked={current === q}
              aria-label={`${cast[q].name}, ${BRAIN_REGIONS[q].region}, ${poseLabel[people[q].pose]}`}
              style={{ ['--hue' as string]: cast[q].accent }}
              onClick={() => setPicked(q)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(q) } }}>
              <path d={d} />
              <text x={x} y={y} textAnchor="middle">{cast[q].name}</text>
              {needs && <circle cx={x} cy={y + 12} r="4" className="lab-needs" />}
            </g>
          )
        })}
        <g className="lab-links" aria-hidden="true">
          {activeSeats().flatMap((a, i, all) => all.slice(i + 1).map(b => <path key={`${a}${b}`} d={bend(a, b)} className="lab-link-base" />))}
          {between.map(l => {
            const on = l.from === current || l.to === current
            return <path key={`${l.from}>${l.to}`} d={bend(l.from as Queue, l.to as Queue)} data-live={live(l.from, l.to)}
              className="lab-link" stroke={cast[l.from as Queue].accent} strokeWidth={1.6 + 4 * (l.count / most)} strokeOpacity={on ? .95 : .4} />
          })}
          {activeSeats().map(q => <circle key={q} cx={REGION_PATH[q].x} cy={REGION_PATH[q].y - 16} r={current === q ? 5.5 : 4} fill={cast[q].accent} stroke="#07090e" />)}
        </g>
      </svg>
      <div className="lab-card" style={{ borderLeftColor: pose === 'attention' ? '#FFB000' : cast[current].accent }}>
        <span className="spike-mono-id">{BRAIN_REGIONS[current].region} · {BRAIN_REGIONS[current].duty}</span>
        <strong>{cast[current].name} · {cast[current].role}</strong>
        <p>{poseLabel[pose]}{hanging.length ? ` · ${hanging.length} no response (${hanging.map(t => `#${t.id}`).join(', ')})` : ''}</p>
        {mine.map(l => (
          <p key={`${l.from}${l.to}`}>{l.from === current ? `Delegated ${l.count} to ${agentName(l.to)}` : `Received ${l.count} from ${agentName(l.from)}`}</p>
        ))}
        <div className="tech-sheet-actions">
          <button type="button" onClick={() => onAgent(current)}>Open card</button>
          <button type="button" onClick={() => onFocus(current)}>Go to desk</button>
          <button type="button" data-testid="brain-pulse-btn" onClick={() => onPulse(current)} title="Only visual: creates no task">
            See the path
          </button>
        </div>
      </div>
      <small className="lab-note">Thick line: tasks one agent delegated to another, counted on the board{outside ? `. ${outside} more went to local models` : ''}.</small>
      {links.length > 0 && (
        <ul className="spike-rd-list">
          {links.map((l, i) => (
            <li key={i}><span className="spike-mono-id">{agentName(l.from)} → {agentName(l.to)} · {l.state}</span><strong>{l.title}</strong></li>
          ))}
        </ul>
      )}
    </div>
  )
}

// --- Curved wall -------------------------------------------------------------------------

type Screen = 'actividad' | 'red' | 'ritmo'

export function WallConsole({ events, week, people, runs, review }: {
  events: readonly ActivityEvent[]
  /** Every moment of the last days, when the engine counts them; the listed events stop at sixty. */
  week?: readonly number[] | null
  people: Record<Queue, FigureState>
  runs: readonly OfficeOrchestration[]
  review: number | null
}) {
  const [screen, setScreen] = useKept<Screen>('muro:pantalla', 'actividad')
  const perDay = eventsPerDay(week ? week.map(ts => ({ ts })) : events, Date.now() / 1000)
  const top = Math.max(1, ...perDay)
  const links = delegations(runs)
  return (
    <div className="spike-rd-module" data-testid="curved-wall-console">
      <div className="lab-bignum"><strong>{review ?? '—'}</strong><span>to decide<small>deliveries waiting for your review</small></span></div>
      <div className="tech-sheet-actions">
        {([['actividad', 'Activity'], ['red', 'Network'], ['ritmo', 'Rhythm']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={screen === id} onClick={() => setScreen(id)}>{label}</button>
        ))}
      </div>
      {screen === 'actividad' && (events.length ? (
        <ul className="spike-rd-list">
          {[...events].sort((a, b) => b.ts - a.ts).slice(0, 8).map((ev, i) => (
            <li key={i}>
              <span className="spike-mono-id" style={{ color: CHANNEL_COLOR[channelOf(ev)] }}>{agentName(ev.agent)} · {EVENT_LABEL[ev.kind]} #{ev.task_id}</span>
              <strong>{ev.text || ev.note}</strong>
            </li>
          ))}
        </ul>
      ) : <Empty>No events.</Empty>)}
      {screen === 'red' && (
        <>
          <ul className="lab-people">
            {activeSeats().map(q => (
              <li key={q} data-pose={people[q].pose} style={{ ['--hue' as string]: cast[q].accent }}>
                <b>{cast[q].name}</b><small>{poseLabel[people[q].pose]}</small>
              </li>
            ))}
          </ul>
          {links.length
            ? <ul className="spike-rd-list">{links.map((l, i) => <li key={i}><strong>{agentName(l.from)} → {agentName(l.to)}</strong><p>{l.title}</p></li>)}</ul>
            : <Empty>Nobody is delegating now.</Empty>}
        </>
      )}
      {screen === 'ritmo' && (
        <svg className="lab-scope" viewBox="0 0 360 150" role="img" aria-label={`Events per day: ${perDay.join(', ')}`}>
          {perDay.map((n, i) => {
            const h = Math.max(2, (n / top) * 96)
            return (
              <g key={i}>
                <rect x={12 + i * 50} y={118 - h} width="34" height={h} rx="3" fill={n ? '#5ce1e6' : '#2a3140'} />
                <text x={29 + i * 50} y={112 - h} textAnchor="middle" fill="#edeae5">{n}</text>
                <text x={29 + i * 50} y="136" textAnchor="middle" fill="#93939f">{i === 6 ? 'today' : `-${6 - i} d`}</text>
              </g>
            )
          })}
        </svg>
      )}
      {screen === 'ritmo' && <small className="lab-note">The board exposes its last {events.length} events; earlier days may be missing.</small>}
    </div>
  )
}

// --- Equipment bar -----------------------------------------------------------------------

/** The same machines, grouped by what the person comes to do. */
const ZONES: readonly { id: string; name: string; use: string; items: readonly (LabInstrumentId | 'whiteboard' | 'tray')[] }[] = [
  { id: 'test', name: 'Test', use: 'check an agent', items: ['mesa-holografica', 'mutacion', 'local'] },
  { id: 'run', name: 'Run', use: 'give it work', items: ['whiteboard', 'supercomputador', 'cerebro'] },
  { id: 'review', name: 'Review', use: 'decide with evidence', items: ['tray', 'muro-curvo', 'archivo', 'osciloscopio'] },
]

/** Where a machine belongs: its panel wears the colour of that stretch of the river. */
export const zoneOf = (id: LabInstrumentId | 'whiteboard' | 'tray' | null): string | undefined =>
  id === null ? undefined : ZONES.find(z => z.items.includes(id))?.id

export function EquipmentBar({ active, review, onPick, onPlan, onTray }: {
  active: LabInstrumentId | 'whiteboard' | 'tray' | null
  review: number | null
  onPick: (id: LabInstrumentId) => void
  onPlan: () => void
  onTray: () => void
}) {
  return (
    <nav className="lab-equipment-bar" data-testid="lab-equipment-bar" aria-label="Lab equipment">
      {ZONES.map(zone => (
        <section key={zone.id} className="lab-zone" data-zone={zone.id} aria-label={`${zone.name}: ${zone.use}`}>
          <header><b>{zone.name}</b><span>{zone.use}</span></header>
          <div>
            {zone.items.map(id => {
              if (id === 'whiteboard') return (
                <button key={id} type="button" data-vista="pizarra" aria-pressed={active === id} title="Build and launch a plan"
                  style={{ ['--sector' as string]: SECTOR_COLOR.mando }} onClick={onPlan}><i aria-hidden="true" />ORCHESTRATION</button>
              )
              if (id === 'tray') return (
                <button key={id} type="button" data-vista="bandeja" aria-pressed={active === id} title="Decide pending deliveries"
                  style={{ ['--sector' as string]: SECTOR_COLOR.mando }} onClick={onTray}><i aria-hidden="true" />OFFICE{review ? <b>{review}</b> : null}</button>
              )
              const item = INSTRUMENTS.find(x => x.id === id)!
              return (
                <button key={id} type="button" aria-pressed={active === id} title={item.use}
                  style={{ ['--sector' as string]: SECTOR_COLOR[item.sector] }} onClick={() => onPick(id)}>
                  <i aria-hidden="true" />{item.name}
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </nav>
  )
}

// --- Plan board --------------------------------------------------------------------------

export function PlanGraph({ orchestrator, subtasks }: {
  orchestrator: string
  subtasks: readonly { id: string; title: string; agent: string; mode: string; depends_on?: readonly string[] }[]
}) {
  const byId = new Map(subtasks.map(sub => [sub.id, sub]))
  const wave = (id: string, seen: readonly string[] = []): number => {
    const deps = seen.includes(id) ? [] : (byId.get(id)?.depends_on ?? []).filter(d => byId.has(d))
    return deps.length ? 1 + Math.max(...deps.map(d => wave(d, [...seen, id]))) : 0
  }
  const rows = subtasks.map(sub => ({ sub, wave: wave(sub.id) })).sort((a, b) => a.wave - b.wave)
  const waves = new Set(rows.map(r => r.wave)).size
  const height = Math.max(90, Math.max(1, rows.length) * 40 + 14)
  const mid = height / 2
  const hue = (a: string) => cast[a as Queue]?.accent ?? '#EBD3BB'
  const y = (i: number) => 27 + i * 40 + (height - 14 - Math.max(1, rows.length) * 40) / 2
  const row = new Map(rows.map((r, i) => [r.sub.id, i]))
  return (
    <svg className="lab-plan" viewBox={`0 0 360 ${height}`} data-testid="plan-graph" role="img"
      aria-label={`${agentName(orchestrator)} splits ${subtasks.length} subtasks in ${waves} ${waves === 1 ? 'wave' : 'waves'}`}>
      {rows.map(({ sub, wave: w }, i) => {
        const x = 156 + Math.min(3, w) * 16
        const deps = (sub.depends_on ?? []).filter(d => row.has(d))
        return (
          <g key={sub.id}>
            {deps.length
              ? deps.map(d => {
                const j = row.get(d)!
                const px = 156 + Math.min(3, rows[j].wave) * 16
                return <path key={d} d={`M${px + 6} ${y(j) + 16}V${y(i)}H${x}`} fill="none" stroke={hue(sub.agent)} strokeWidth="2" strokeOpacity=".8" />
              })
              : <path d={`M92 ${mid}C130 ${mid} 118 ${y(i)} ${x} ${y(i)}`} fill="none" stroke={hue(sub.agent)} strokeWidth="2" strokeOpacity=".8" />}
            <rect x={x} y={y(i) - 16} width={356 - x} height="32" rx="6" fill="#0b0e15" stroke={hue(sub.agent)} strokeOpacity=".7" />
            <text x={x + 10} y={y(i) - 2} fill={hue(sub.agent)} className="lab-plan-agent">{waves > 1 ? `Wave ${w + 1} · ` : ''}{agentName(sub.agent)} · {sub.mode === 'readonly' ? 'read' : 'worktree'}</text>
            <text x={x + 10} y={y(i) + 11} fill="#dcd8d2">{sub.title.length > 24 - w * 2 ? `${sub.title.slice(0, 23 - w * 2)}…` : sub.title}</text>
          </g>
        )
      })}
      <circle cx="50" cy={mid} r="36" fill="#0b0e15" stroke={hue(orchestrator)} strokeWidth="2" />
      <text x="50" y={mid - 1} textAnchor="middle" fill="#edeae5" className="lab-plan-agent">{agentName(orchestrator)}</text>
      <text x="50" y={mid + 13} textAnchor="middle" fill="#93939f">orchestrates</text>
    </svg>
  )
}
