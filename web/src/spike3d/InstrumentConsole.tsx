import { useState, type ReactNode } from 'react'
import { type ActivityEvent, type LabMutationGroup, type LabMutationItem, type OfficeLab, type OfficeOrchestration, type Task } from '../api'
import { activeSeats } from './seats'
import { BRAIN_REGIONS } from './Brain'
import { cast, poses as poseLabel, queues, type FigureState, type Queue } from './Cast'
import { CHANNELS, CHANNEL_COLOR, CHANNEL_LABEL, EVENT_LABEL, agentName, taskTitle, titleOf, channelOf, faultName, faultStatus, delegations, eventsPerDay, isWorking, type AgentLink, type BusChannel } from './labData'
import { TOOL, ZONES, groupOf, type ToolId } from './names'
import { useKept } from './kept'
import { Example, Hero, More, Now, Proof, Says } from './Panel'
import { StalledList } from './Stalled'

const Empty = ({ children }: { children: ReactNode }) => <p className="lab-empty">{children}</p>

// --- Mutation ----------------------------------------------------------------------------

const GROUP: Record<LabMutationGroup, { label: string; color: string }> = {
  pipeline: { label: 'Pipeline', color: '#6EE7B7' },
  board: { label: 'Board', color: '#5CE1E6' },
  router: { label: 'Router', color: '#A78BFA' },
}

export function MutationConsole({ lab, busy, stamp, blocked = null, onReload, onAsk, onRun, onStop }: {
  lab: OfficeLab | null
  busy: boolean
  stamp: { ok: boolean; text: string } | null
  blocked?: string | null
  onReload: () => void
  onAsk?: (text: string) => void
  onRun?: () => Promise<unknown>
  onStop?: () => Promise<unknown>
}) {
  const check = lab?.check ?? null
  const [armed, setArmed] = useState(false)
  const [acting, setActing] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  async function act(run?: () => Promise<unknown>) {
    if (!run) return
    setActing(true)
    setFailed(null)
    try { await run() } catch (e) { setFailed(e instanceof Error && e.message ? e.message : 'The engine did not answer.') } finally { setActing(false); setArmed(false) }
  }
  const [filter, setFilter] = useState<'all' | LabMutationGroup>('all')
  const [picked, setPicked] = useState<number | null>(null)
  const items: LabMutationItem[] = lab?.mutation.items ?? []
  const escaped = items.filter(i => i.status !== 'detectada')
  // The first thing to look at is what got through
  const selected = items.find(i => i.id === picked) ?? escaped[0] ?? null
  return (
    <div className="spike-rd-module lab-frame" data-testid="mutation-inspector">
      <Says>
      {escaped.length
        ? <Hero value={escaped.length} tone="bad" label={escaped.length === 1 ? 'planted fault got through' : 'planted faults got through'} sub={`${lab!.mutation.caught} of ${lab!.mutation.total} caught`} />
        : <Hero value={lab && lab.mutation.total ? lab.mutation.caught : '—'} of={lab && lab.mutation.total ? ` / ${lab.mutation.total}` : undefined} tone={items.length ? 'ok' : undefined}
            label="planted faults caught" sub={!lab ? 'report not read' : lab.mutation.total > 0 ? 'the tests noticed every one' : 'never checked in this project'} />}
      </Says>
      <Now>
        {check?.running ? (
          <div className="lab-progress" data-testid="check-running">
            <p>Checking: {check.done} of {check.total || '…'} faults tried. The lab keeps working meanwhile.</p>
            <span className="lab-bar"><i style={{ width: `${check.total ? check.done / check.total * 100 : 2}%` }} /></span>
            <button type="button" onClick={() => void act(onStop)} disabled={acting}>Stop the check</button>
          </div>
        ) : armed ? (
          <div className="lab-confirm" role="alertdialog" aria-label="Confirm">
            <p>It plants {lab?.mutation.total || 26} faults in copies of the harness and runs the tests for each: 15 to 45 minutes of this machine, no quota. The report is replaced at the end.</p>
            <button type="button" className="btn-accept" disabled={acting} onClick={() => void act(onRun)}>Start</button>
            <button type="button" onClick={() => setArmed(false)}>Cancel</button>
          </div>
        ) : (
          <div className="tech-sheet-actions">
            {selected && selected.status !== 'detectada' && onAsk
              ? <button type="button" className="btn-accept" data-testid="mutation-ask" onClick={() => onAsk(`Write a test that fails when this fault is planted and passes without it: ${faultName(selected.label)} (${GROUP[selected.group].label}). Do not weaken any existing test.`)}>Ask for a test that catches it</button>
              : <button type="button" className="btn-accept" disabled={Boolean(blocked)} onClick={() => setArmed(true)}>Check the tests now…</button>}
            <More>
              {selected && selected.status !== 'detectada' && <button type="button" disabled={Boolean(blocked)} onClick={() => setArmed(true)}>Check the tests now…</button>}
              <button type="button" data-testid="mutation-verify-btn" disabled={busy} onClick={onReload}>{busy ? 'Reading…' : 'Read the report again'}</button>
            </More>
          </div>
        )}
        {blocked && <small className="lab-note">{blocked}</small>}
        {(failed || check?.error) && <p className="spike-rd-stamp" data-ok={false} role="status">{failed ?? (check!.error === 'stopped' ? 'The check was stopped. The report is the one before.' : `The check ended badly: ${check!.error}.`)}</p>}
        {stamp && <p className="spike-rd-stamp" data-ok={stamp.ok} data-testid="mutation-verify-status">{stamp.text}</p>}
      </Now>
      <Proof>
      {items.length > 0 && <div className="tech-sheet-actions" data-testid="mutation-group-filter">
        <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All ({items.length})</button>
        {(Object.keys(GROUP) as LabMutationGroup[]).map(g => (
          <button key={g} type="button" aria-pressed={filter === g} onClick={() => setFilter(g)}>{GROUP[g].label} ({lab?.mutation.groups[g] ?? 0})</button>
        ))}
      </div>}
      {items.length ? (
        <div className="lab-matrix" data-testid="mutation-matrix-grid" role="group" aria-label="Planted faults">
          {items.map(item => (
            <button key={item.id} type="button" data-status={item.status} data-dim={filter !== 'all' && filter !== item.group} aria-pressed={selected?.id === item.id}
              aria-label={`Fault ${item.id}: ${faultName(item.label)}, ${faultStatus(item.status)}`}
              style={{ ['--cell' as string]: item.status === 'detectada' ? GROUP[item.group].color : '#F87171' }} onClick={() => setPicked(item.id)}>
              {String(item.id).padStart(2, '0')}
            </button>
          ))}
        </div>
      ) : <Example first="Open the harness's own folder and run the check: each cell is one fault."><div className="lab-matrix">{[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => <span key={n} data-bad={n === 4} />)}</div></Example>}
      {selected ? (
        <div className="lab-card" data-testid="mutation-selected-card">
          <span className="spike-mono-id">Fault {selected.id} · {GROUP[selected.group].label}</span>
          <strong>{faultName(selected.label)}</strong>
          <em data-status={selected.status}>{faultStatus(selected.status)}</em>
        </div>
      ) : items.length > 0 && <Empty>Pick a cell to see which fault it planted.</Empty>}
      {lab && lab.tests.pytest_count + lab.tests.vitest_count > 0 && <small className="lab-note">{lab.tests.pytest_count} Python tests and {lab.tests.vitest_count} web tests in this project{lab.mutation.source ? `. Report: ${lab.mutation.source}` : ''}.</small>}
      </Proof>
    </div>
  )
}

// --- Timeline ----------------------------------------------------------------------------

function Lanes({ events, names, onTask }: { events: readonly ActivityEvent[]; names: (ev: ActivityEvent) => string; onTask: (id: number) => void }) {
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
        {[...visible].reverse().slice(0, 30).map((ev, i) => (
          <li key={`${ev.ts}-${i}`}>
            <button type="button" className="lab-line-btn" onClick={() => onTask(ev.task_id)} title="Open this task">
              <small style={{ color: CHANNEL_COLOR[channelOf(ev)] }}>{day(ev.ts)} · {agentName(ev.agent)} · {EVENT_LABEL[ev.kind]} #{ev.task_id}</small>
              <strong>{names(ev)}</strong>
            </button>
          </li>
        ))}
      </ul>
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

export function BrainConsole({ people, runs, links: history, stalled, running, blocked = null, onTask, onClose, onAgent, onFocus }: {
  people: Record<Queue, FigureState>
  runs: readonly OfficeOrchestration[]
  links: readonly AgentLink[]
  stalled: readonly Task[]
  /** Tasks being worked on right now. */
  running: readonly Task[]
  blocked?: string | null
  onTask: (id: number) => void
  onClose: (id: number, how: 'retry' | 'fail' | 'discard') => Promise<unknown>
  onAgent: (queue: Queue) => void
  onFocus: (queue: Queue) => void
}) {
  const [picked, setPicked] = useState<Queue | null>(null)
  const links = delegations(runs)
  const working = activeSeats().filter(q => isWorking(people[q].pose))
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
    <div className="spike-rd-module lab-frame" data-testid="brain-console">
      <Says>
      <Hero value={working.length} of={` / ${activeSeats().filter(q => q !== 'person').length}`} label="agents working" tone={stalled.length ? 'bad' : undefined}
        sub={stalled.length ? `${stalled.length} stopped answering` : links.length ? `${links.filter(l => l.state === 'running').length} of ${links.length} delegations running` : 'nobody is delegating now'} />
      </Says>
      <Now>
        {stalled.length + running.length === 0 && <Empty>Everybody is free. Give work from the bar below.</Empty>}
        {stalled.length > 0 && <StalledList tasks={stalled} blocked={blocked} onOpen={onTask} onClose={onClose} />}
        {running.length > 0 && (
        <ul className="lab-lines" data-testid="team-now">
          {running.map(t => (
            <li key={t.id}><button type="button" className="lab-line-btn" onClick={() => onTask(t.id)}><small style={{ color: cast[(t.agent ?? t.queue) as Queue]?.accent }}>{agentName(t.agent ?? t.queue)} · working on #{t.id}</small><strong>{titleOf(t, 90)}</strong></button></li>
          ))}
        </ul>
        )}
      </Now>
      <Proof title="Who and with whom">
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
        <span className="spike-mono-id">{BRAIN_REGIONS[current].duty}</span>
        <strong>{cast[current].name} · {cast[current].role}</strong>
        <p>{poseLabel[pose]}{hanging.length ? ` · ${hanging.length} no response (${hanging.map(t => `#${t.id}`).join(', ')})` : ''}</p>
        {mine.map(l => (
          <p key={`${l.from}${l.to}`}>{l.from === current ? `Delegated ${l.count} to ${agentName(l.to)}` : `Received ${l.count} from ${agentName(l.from)}`}</p>
        ))}
        <div className="tech-sheet-actions">
          <button type="button" onClick={() => onAgent(current)}>Open card</button>
          <button type="button" onClick={() => onFocus(current)}>Go to desk</button>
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
      </Proof>
    </div>
  )
}

type Screen = 'actividad' | 'ritmo'

export function TimelineConsole({ events, tasks = [], week, review, onTray, onTask }: {
  events: readonly ActivityEvent[]
  tasks?: readonly Task[]
  /** Every moment of the last days, when the engine counts them; the listed events stop at sixty. */
  week?: readonly number[] | null
  review: number | null
  onTray: () => void
  onTask: (id: number) => void
}) {
  const byId = new Map(tasks.map(t => [t.id, t]))
  // The feed carries a piece of the text; the task itself carries its name
  const names = (ev: ActivityEvent) => { const t = byId.get(ev.task_id); return t ? titleOf(t, 110) : taskTitle(ev.text || ev.note, 110) }
  const [screen, setScreen] = useKept<Screen>('muro:vista', 'actividad')
  const perDay = eventsPerDay(week ? week.map(ts => ({ ts })) : events, Date.now() / 1000)
  const top = Math.max(1, ...perDay)
  return (
    <div className="spike-rd-module lab-frame" data-testid="timeline-console">
      <Says><Hero value={perDay[6]} label={perDay[6] === 1 ? 'event today' : 'events today'} sub={review ? `${review} ${review === 1 ? 'delivery waits' : 'deliveries wait'} for you` : 'nothing waits for you'} /></Says>
      <Now>
      <div className="tech-sheet-actions">
        {([['actividad', 'Lanes'], ['ritmo', 'Week']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={screen === id} onClick={() => setScreen(id)}>{label}</button>
        ))}
        {review ? <More><button type="button" onClick={onTray}>Decide deliveries</button></More> : null}
      </div>
      </Now>
      <Proof title="Events">
      {screen === 'actividad' && <Lanes events={events} names={names} onTask={onTask} />}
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
      {screen === 'ritmo' && !week && <small className="lab-note">The board exposes its last {events.length} events; earlier days may be missing.</small>}
      </Proof>
    </div>
  )
}

// --- Equipment bar -----------------------------------------------------------------------

export function EquipmentBar({ active, review, onPick }: {
  active: ToolId | null
  review: number | null
  onPick: (id: ToolId) => void
}) {
  const mine = groupOf(active)
  return (
    <nav className="lab-equipment-bar" data-testid="lab-equipment-bar" aria-label="Lab equipment">
      {ZONES.map(zone => (
        <section key={zone.id} className="lab-zone" data-zone={zone.id} aria-label={zone.name}>
          <header><b>{zone.name}</b></header>
          <div>
            {zone.groups.map(group => (
              <button key={group.id} type="button" aria-pressed={mine?.id === group.id} title={TOOL[group.tools[0]].use} data-tool={group.id}
                data-vista={group.id === 'plan' ? 'pizarra' : group.id === 'decide' ? 'bandeja' : undefined} onClick={() => onPick(group.tools[0])}>
                {group.name}{group.id === 'decide' && review ? <b>{review}</b> : null}
              </button>
            ))}
          </div>
        </section>
      ))}
    </nav>
  )
}

/** The tools that share a panel. */
export function GroupTabs({ active, onPick }: { active: ToolId; onPick: (id: ToolId) => void }) {
  const group = groupOf(active)
  if (!group || group.tools.length < 2) return null
  return (
    <div className="lab-tabs" role="tablist" aria-label={group.name}>
      {group.tools.map(id => <button key={id} type="button" role="tab" aria-selected={active === id} onClick={() => onPick(id)}>{TOOL[id].name}</button>)}
    </div>
  )
}
