import { useEffect, useMemo, useState } from 'react'
import { api, type Agent, type OfficeLab, type ProvidersResponse, type SkillInfo, type SkillOverview, type ToolInfo, type Toolbelt } from '../api'
import { cast, poses, queues, type FigureState, type Queue } from './Cast'
import { agentName } from './labData'
import { Hero, Now, Proof, Says } from './Panel'
import type { Port } from './LivingTeam'
import { seatOptions, toAgent } from './seats'

const COST: Record<string, string> = { free: 'free', cheap: 'low cost', paid: 'paid quota' }
const MAKER: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode', local: 'Ollama', api: 'API' }
const share = (n: number, of: number) => `${Math.round(n / of * 100)}%`

/** The road every piece of work takes, whoever does it. */
export const ROAD = [
  ['You ask', 'one task, or a goal split in parts'],
  ['An agent works', 'in its own copy, with the rules of an expert'],
  ['Another agent reads it', 'if it changed files, without knowing who made it'],
  ['The tests run', 'on that change, and a fault stops it there'],
  ['You decide', 'accept, return with a note or ask for proof'],
  ['The record grows', 'every verdict measures that agent'],
] as const

export interface AgentRow { queue: Queue; agent: Agent | undefined; decided: number; first: number; open: number }

export function agentRows(agents: readonly Agent[], lab: OfficeLab | null): AgentRow[] {
  return seatOptions(new Set(agents.map(a => a.name))).filter((q): q is Queue => (queues as readonly string[]).includes(q)).map(queue => {
    const name = toAgent(queue)
    const mine = (lab?.trust ?? []).filter(t => t.agent === name)
    const sum = (key: 'decided' | 'first_pass' | 'open') => mine.reduce((n, t) => n + t[key], 0)
    return { queue, agent: agents.find(a => a.name === name), decided: sum('decided'), first: sum('first_pass'), open: sum('open') }
  })
}

export function AgentsConsole({ agents, lab, people, onAgent, onAsk }: {
  agents: readonly Agent[]
  lab: OfficeLab | null
  people: Record<Queue, FigureState>
  onAgent: (q: Queue) => void
  onAsk: (target: string) => void
}) {
  const rows = agentRows(agents, lab)
  const here = rows.filter(r => r.agent?.installed)
  return (
    <div className="lab-frame" data-testid="agents-console">
      <Says>
        <Hero value={here.length} of={` / ${rows.length}`} label="agents installed on this machine" sub="installed says nothing about its quota or its sign-in" tone={here.length === rows.length && rows.length ? 'ok' : undefined} />
      </Says>
      <Now title="Who they are">
        <ul className="lab-team">
          {rows.map(({ queue, agent, decided, first, open }) => {
            const member = cast[queue]
            return (
              <li key={queue} style={{ ['--hue' as string]: member.accent }}>
                <header><i aria-hidden="true">{member.name[0]}</i><div><strong>{member.name}</strong><small>{agent?.family ? `${MAKER[agent.family] ?? agent.family}${agent.model ? ` · ${agent.model}` : ''}` : 'not set up'}</small></div><em>{poses[people[queue].pose]}</em></header>
                <p>{member.specialty}.</p>
                <p className="lab-chips">
                  {agent?.cost && <span>{COST[agent.cost] ?? agent.cost}</span>}
                  <span>{agent?.readonly_enforced ? 'can be held to read-only' : 'read-only is only asked'}</span>
                  <span>{decided ? `${share(first, decided)} accepted at first try, of ${decided}` : 'nothing decided yet'}</span>
                  {open > 0 && <span>{open} waiting for you</span>}
                  {agent && !agent.installed && <span data-bad="true">not installed</span>}
                </p>
                <div className="tech-sheet-actions"><button type="button" onClick={() => onAgent(queue)}>Open</button><button type="button" onClick={() => onAsk(queue)}>Give a task</button></div>
              </li>
            )
          })}
        </ul>
      </Now>
      <Proof title="How they work">
        <ol className="lab-road">{ROAD.map(([name, how]) => <li key={name}><strong>{name}</strong><small>{how}</small></li>)}</ol>
      </Proof>
    </div>
  )
}

export function ExpertsConsole({ skills, onAsk }: { skills: readonly SkillInfo[]; onAsk: (expert: string) => void }) {
  const [evidence, setEvidence] = useState<readonly SkillOverview[] | null>(null)
  const [find, setFind] = useState('')
  useEffect(() => {
    let on = true
    api.getSkillEvidence().then(r => { if (on) setEvidence(r.skills) }, () => { if (on) setEvidence([]) })
    return () => { on = false }
  }, [])
  const of = useMemo(() => new Map((evidence ?? []).map(e => [e.skill, e.evidence])), [evidence])
  const words = find.trim().toLowerCase()
  const shown = skills.filter(s => !words || `${s.name} ${s.description} ${s.category ?? ''}`.toLowerCase().includes(words))
  const groups = [...new Set(shown.map(s => s.category ?? 'Other'))].sort()
  const used = skills.filter(s => { const e = of.get(s.name); return e && e.decided + e.open > 0 }).length
  return (
    <div className="lab-frame" data-testid="experts-console">
      <Says><Hero value={skills.length} label="experts ready" sub={evidence === null ? 'reading their record…' : `${used} have been used on this board`} /></Says>
      <Now title="Pick one for the next task">
        <p className="lab-digest">An expert is a page of rules that travels with the task. The same agent can be a tester now and a researcher in the next one.</p>
        <input type="search" aria-label="Find an expert" placeholder="Find an expert" value={find} onChange={e => setFind(e.target.value)} />
        {groups.map(g => (
          <section key={g} className="lab-experts">
            <h4>{g}</h4>
            <ul>
              {shown.filter(s => (s.category ?? 'Other') === g).map(s => {
                const e = of.get(s.name)
                return (
                  <li key={s.name}>
                    <div><strong>{s.name}</strong><p>{s.description.length > 130 ? `${s.description.slice(0, 129)}…` : s.description}</p>
                      <small>{e && e.decided ? `${e.first_pass} of ${e.decided} accepted at first try` : e && e.open ? `${e.open} waiting for you, none decided` : 'not used yet'}{s.local ? ' · of this project' : ''}</small></div>
                    <button type="button" onClick={() => onAsk(s.name)}>Use</button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        {!shown.length && <p className="lab-empty">{skills.length ? 'No expert has those words.' : 'This project has no experts yet.'}</p>}
      </Now>
    </div>
  )
}

interface Wire { name: string; state: string; on: boolean; about: string }
const Wires = ({ title, rows, none }: { title: string; rows: readonly Wire[]; none: string }) => (
  <section className="lab-wires"><h4>{title}</h4>
    {rows.length ? <ul>{rows.map(r => <li key={r.name} data-on={r.on}><i aria-hidden="true" /><strong>{r.name}</strong><em>{r.state}</em><small>{r.about}</small></li>)}</ul> : <p className="lab-empty">{none}</p>}
  </section>
)
const READY = new Set(['online', 'ready'])
const WORD: Record<string, string> = { online: 'connected', ready: 'ready', key_present: 'key set', missing_key: 'no key', invalid_key: 'key refused', offline: 'off', optional: 'not installed', configured: 'configured' }

/** The same reading for the machine of the room: the same things, counted the same way. */
export function portsOf(providers: ProvidersResponse, belt: Toolbelt | null, tools: readonly ToolInfo[] = []): Port[] {
  return [
    ...(providers.clis ?? []).map(c => ({ name: c.label, on: c.installed, kind: 'tool' as const })),
    ...(providers.ollama_hosts ?? []).map(h => ({ name: h.label, on: Boolean(h.online), kind: 'local' as const })),
    ...providers.providers.filter(p => p.type !== 'local').map(p => ({ name: p.name, on: p.status === 'online' || p.status === 'key_present', kind: 'server' as const })),
    ...(belt?.servers ?? []).map(x => ({ name: x.name, on: true, kind: 'server' as const })),
    ...tools.map(t => ({ name: t.name, on: READY.has(t.status) && t.kind !== 'team', kind: 'tool' as const })),
  ]
}

/** Only what was read from this machine: never a key, and nothing is called to find out. */
export function ConnectionsConsole({ providers, belt = null, onManage }: { providers: ProvidersResponse | null; belt?: Toolbelt | null; onManage: () => void }) {
  const [tools, setTools] = useState<readonly ToolInfo[] | null>(null)
  useEffect(() => {
    let on = true
    api.getTools().then(r => { if (on) setTools(r.tools) }, () => { if (on) setTools([]) })
    return () => { on = false }
  }, [])
  const clis: Wire[] = (providers?.clis ?? []).map(c => ({ name: c.label, state: c.installed ? (c.added ? 'in the team' : 'installed') : 'not installed', on: c.installed, about: c.account }))
  const local: Wire[] = (providers?.ollama_hosts ?? []).map(h => ({ name: h.label, state: h.online ? `${h.models?.length ?? 0} models` : 'off', on: Boolean(h.online), about: h.online ? 'private, on your machine' : 'turn it on in Ask local models' }))
  const keys: Wire[] = (providers?.providers ?? []).filter(p => p.type !== 'local').map(p => ({ name: p.name, state: p.status === 'ready' ? 'set up, not tested' : WORD[p.status] ?? p.status, on: p.status === 'online' || p.status === 'key_present', about: p.description }))
  const own: Wire[] = (tools ?? []).map(t => ({ name: t.name, state: t.status === 'online' || t.status === 'ready' ? (t.kind === 'team' ? 'installed, sign-in not tested' : 'available') : WORD[t.status] ?? t.status, on: READY.has(t.status) && t.kind !== 'team', about: t.summary }))
  const ports = providers ? portsOf(providers, belt, tools ?? []) : []
  return (
    <div className="lab-frame" data-testid="connections-console">
      <Says><Hero value={ports.filter(w => w.on).length} of={` / ${ports.length}`} label="found on this machine" sub="found says nothing about quota or sign-in" /></Says>
      <Now title="What is plugged in">
        <Wires title="Agent tools" rows={clis} none={providers ? 'No agent tool was found.' : 'Reading…'} />
        <Wires title="Local models" rows={local} none="No Ollama host is set up." />
        <Wires title="API keys" rows={keys} none="No API provider is set up." />
        {belt && <Wires title="Servers of this project (MCP)" none="No .mcp.json in this project." rows={belt.servers.map(x => ({ name: x.name, state: 'given to who may write', on: true, about: `${belt.agents.map(agentName).join(', ') || 'no agent here'} can take it${x.needs_env ? '; Codex does not, because it needs an environment' : ''}` }))} />}
        <Wires title="What agents can use" rows={own} none={tools ? 'No tools were found.' : 'Reading…'} />
        <div className="tech-sheet-actions"><button type="button" onClick={onManage}>Manage in the office…</button></div>
      </Now>
    </div>
  )
}

