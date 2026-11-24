import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, ChevronUp, Eye, GitBranch, Loader2, Play, Plus, RefreshCw, Square, Trash2, Workflow } from '../icons'
import { OrchestrateOptions, OrchestrationPlan, OrchestrationState, OrchestrationSubtask, SkillInfo, SubtaskRun } from '../api'
import { pad } from '../lib'
import { FamilyEmblem } from '../emblems'
import { DiffViewer } from './DiffViewer'
import { useRunOverview } from '../runData'

const shortModel = (m?: string | null): string => {
  if (!m) return ''
  const parts = m.split('/')
  return parts.length > 1 ? parts[parts.length - 1] : m
}

const familyFor = (name: string): string => {
  const s = name.toLowerCase()
  if (s.includes('claude') || s.includes('haiku')) return 'claude'
  if (s.includes('gemini') || s.includes('agy')) return 'agy'
  if (s.includes('codex')) return 'codex'
  if (s.includes('opencode') || s.includes('pickle')) return 'opencode'
  if (s.includes('ollama') || s.includes('qwen') || s.includes('llama') || s.includes('local')) return 'local'
  return 'api'
}

const modelsFor = (
  info?: { family?: string | null; model?: string | null; models?: string[] } | null,
  current?: string | null,
  localModels: string[] = [],
): string[] => {
  const base = info?.family === 'local' ? [...(info.models ?? []), ...localModels] : (info?.models ?? [])
  return Array.from(new Set([current || '', info?.model || '', ...base].filter(Boolean)))
}

const REASON: Record<string, string> = {
  local: 'trabaja 100 % local, sin red',
  fast: 'iteración rápida sin gastar cuota',
  architecture: 'coordina varios módulos y planes largos',
  default: 'el orquestador de siempre',
}

const STATE_LABEL: Record<SubtaskRun['state'], string> = {
  queued: 'en cola',
  running: 'trabajando',
  delivered: 'entregó',
  failed: 'falló',
  cancelled: 'detenido',
}

const STATE_TONE: Record<SubtaskRun['state'], string> = { queued: 'steel', running: 'amber', delivered: 'sage', failed: 'coral', cancelled: 'steel' }

export const fmtElapsed = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`
}

/* ── What depends on what: every subtask gets a wave (0 = starts at once; n = waits for something in wave n-1). ── */

type DepNode = { id: string; depends_on?: string[] | null }

export const waveLevels = (subs: DepNode[]): Record<string, number> => {
  const by = new Map(subs.map((x) => [x.id, x]))
  const level: Record<string, number> = {}
  const depth = (id: string, seen: Set<string>): number => {
    if (level[id] != null) return level[id]
    if (seen.has(id)) return 0   // a cycle the server will refuse: drawn flat, never looped
    seen.add(id)
    const ups = (by.get(id)?.depends_on ?? []).filter((d) => by.has(d))
    const v = ups.length ? 1 + Math.max(...ups.map((d) => depth(d, seen))) : 0
    level[id] = v
    return v
  }
  subs.forEach((x) => depth(x.id, new Set()))
  return level
}

/** True when `from` already waits for `to`, directly or through others: making `to` wait for `from` would close a loop. */
const reaches = (subs: DepNode[], from: string, to: string): boolean => {
  const by = new Map(subs.map((x) => [x.id, x]))
  const stack = [from]
  const seen = new Set<string>()
  while (stack.length) {
    const id = stack.pop()!
    if (id === to) return true
    if (seen.has(id)) continue
    seen.add(id)
    stack.push(...(by.get(id)?.depends_on ?? []))
  }
  return false
}

type MapNode = DepNode & { agent: string; title: string; family?: string | null; state?: SubtaskRun['state'] }

/* The order of work on one line: waves left to right, what runs together inside each wave. */
const WaveMap: React.FC<{ subs: MapNode[] }> = ({ subs }) => {
  const level = waveLevels(subs)
  const count = Math.max(0, ...Object.values(level)) + 1
  const groups = Array.from({ length: count }, (_, w) => subs.filter((x) => level[x.id] === w))
  return (
    <div className="orch-map" role="group" aria-label="Orden de ejecución">
      {groups.map((g, w) => (
        <div key={w} className="orch-wave">
          {w > 0 && <ArrowRight className="icon icon-xs orch-wave-arrow" aria-hidden="true" />}
          <span className="orch-wave-box">
            <span className="mono orch-wave-tag">{`${w === 0 ? 'Arranca' : `Ola ${w + 1}`}${g.length > 1 ? ' · a la vez' : ''}`}</span>
            <span className="orch-wave-nodes">
              {g.map((x) => (
                <span key={x.id} className={`orch-node ${x.state ? `state-${x.state}` : ''}`} title={`${x.id} · ${x.title}${x.depends_on?.length ? ` · espera a ${x.depends_on.join(', ')}` : ''}`}>
                  <FamilyEmblem family={x.family || familyFor(x.agent)} size={12} />
                  <b className="mono">{x.id}</b>
                  <span>{x.agent}</span>
                  {x.state === 'running' && <span className="live-pulse" aria-hidden="true" />}
                </span>
              ))}
            </span>
          </span>
        </div>
      ))}
    </div>
  )
}

/* A text area as tall as what it holds: the task and its criterion are read whole, never through a two-line slot. */
const AutoTextarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = (props) => {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    if (el.scrollHeight > 0) el.style.height = `${Math.min(el.scrollHeight + 2, 360)}px`
  }, [props.value])
  return <textarea ref={ref} {...props} />
}

/* ── The bar above the composer: who orchestrates, who works, and what is installed but not added yet. ── */

interface BarProps {
  options: OrchestrateOptions
  orchestrator: string
  orchestratorModel: string
  pool: string[]
  agentModels: Record<string, string>
  onOrchestrator: (name: string) => void
  onOrchestratorModel: (model: string) => void
  onPool: (pool: string[]) => void
  onAgentModel: (agent: string, model: string) => void
  scout: string
  onScout: (scout: string) => void
  onAdd: (id: string) => void
  onAddLocal?: (model: string) => void
  adding: string | null
  localModels?: string[]
  collapsed?: boolean
  onToggleCollapse?: () => void
}

export const OrchestrateBar: React.FC<BarProps> = ({
  options,
  orchestrator,
  orchestratorModel,
  pool,
  agentModels,
  onOrchestrator,
  onOrchestratorModel,
  onPool,
  onAgentModel,
  scout,
  onScout,
  onAdd,
  onAddLocal,
  adding,
  localModels = [],
  collapsed = false,
  onToggleCollapse,
}) => {
  const sug = options.suggested
  const hasOrch = options.orchestrators.length > 0
  const showSug = !!sug.name && sug.name !== orchestrator
  const orchObj = options.orchestrators.find((o) => o.name === orchestrator)
  const activeOrchModel = orchestratorModel || orchObj?.model || ''
  const orchModels = modelsFor(orchObj, activeOrchModel, localModels)
  const workers = options.pool.filter((a) => a.kind !== 'command' || pool.includes(a.name))
  const activeWorkers = workers.filter((a) => pool.includes(a.name)).map((a) => a.name)
  const lanes = Math.min(4, new Set(pool).size)
  const toggle = (name: string) => onPool(pool.includes(name) ? pool.filter((n) => n !== name) : [...pool, name])
  if (collapsed) {
    return (
      <div className="orch-bar is-collapsed" role="group" aria-label="Orquestación">
        <span className="mono muted">Orquesta</span>
        <b>{orchestrator || '—'}</b>
        {activeOrchModel && <span className="mono muted">{shortModel(activeOrchModel)}</span>}
        <span className="mono muted">·</span>
        <span className="mono muted">
          {activeWorkers.length ? `${activeWorkers.length} subagentes (${activeWorkers.join(', ')})` : '0 subagentes'}
        </span>
        {onToggleCollapse && (
          <button type="button" className="btn btn-quiet btn-xs orch-toggle" onClick={onToggleCollapse} aria-expanded={false} title="Mostrar orquestador y subagentes">
            <ChevronDown className="icon icon-xs" aria-hidden="true" />Configurar
          </button>
        )}
      </div>
    )
  }
  return (
    <div className="orch-bar" role="group" aria-label="Orquestación">
      <label className="orch-pick">
        <span className="mono muted">Orquestador</span>
        <select className="field field-sm" value={orchestrator} disabled={!hasOrch} onChange={(e) => onOrchestrator(e.target.value)} aria-label="Orquestador">
          {hasOrch ? (
            options.orchestrators.map((o) => (
              <option key={o.name} value={o.name}>{o.name}</option>
            ))
          ) : (
            <option value="">Sin agente IA (añade uno →)</option>
          )}
        </select>
      </label>
      <label className="orch-pick orch-model-pick">
        <span className="mono muted">Modelo</span>
        {!hasOrch ? (
          <select className="field field-sm" value="" disabled aria-label="Modelo del orquestador">
            <option value="">—</option>
          </select>
        ) : orchModels.length > 0 ? (
          <select className="field field-sm" value={activeOrchModel} onChange={(e) => onOrchestratorModel(e.target.value)} aria-label="Modelo del orquestador">
            {orchModels.map((m) => <option key={m} value={m}>{shortModel(m)}</option>)}
          </select>
        ) : (
          <input className="field field-sm" value={activeOrchModel} placeholder="por defecto" onChange={(e) => onOrchestratorModel(e.target.value)} aria-label="Modelo del orquestador" />
        )}
      </label>
      {showSug && (
        <button type="button" className="orch-suggest" onClick={() => onOrchestrator(sug.name!)} title={`Para este objetivo encaja mejor ${sug.name}: ${REASON[sug.reason] ?? sug.reason}`}>
          <span className="dot" aria-hidden="true" />Sugerido: <b>{sug.name}</b> · {REASON[sug.reason] ?? sug.reason}
        </button>
      )}
      {options.scouts.length > 0 && (
        <label className="orch-pick" title="Un modelo gratis o barato lee el repositorio antes y entrega un resumen al agente de pago: el de pago va directo a la tarea y no gasta cuota explorando">
          <span className="mono muted">Lectura previa</span>
          <select className="field field-sm" value={scout} onChange={(e) => onScout(e.target.value)} aria-label="Lectura previa gratis">
            <option value="auto">Automática{options.suggested_scout ? ` · ${options.suggested_scout}` : ''}</option>
            {options.scouts.map((c) => <option key={c.name} value={c.name}>{c.name} · {c.tier === 'free' ? 'gratis' : 'barato'}</option>)}
            <option value="off">Sin lectura previa</option>
          </select>
        </label>
      )}
      <div className="orch-pool" role="group" aria-label="Subagentes disponibles">
        <span className="mono muted">Subagentes</span>
        {workers.map((a) => {
          const selected = pool.includes(a.name)
          const wCur = agentModels[a.name] || a.model || ''
          const wModels = modelsFor(a, wCur, localModels)
          return (
            <div key={a.name} className={`orch-worker ${selected ? 'on' : ''}`}>
              <button
                type="button"
                className="skill-chip orch-pill"
                aria-pressed={selected}
                disabled={!a.installed}
                onClick={() => toggle(a.name)}
                title={a.installed ? `${a.name}${wCur ? ` · ${wCur}` : ''}` : `${a.name} no está instalado aquí`}
              >
                {a.name}
              </button>
              {a.installed && wModels.length > 0 && (
                <select
                  className="field field-xs orch-worker-model"
                  value={wCur}
                  disabled={!selected}
                  aria-label={`Modelo de ${a.name}`}
                  title={wCur}
                  onChange={(e) => onAgentModel(a.name, e.target.value)}
                >
                  {wModels.map((m) => <option key={m} value={m}>{shortModel(m)}</option>)}
                </select>
              )}
            </div>
          )
        })}
        {lanes > 0 && <span className="mono muted orch-lanes" title="Carriles paralelos simultáneos (máx. 4)">{`${lanes} carriles`}</span>}
        {workers.length === 0 && (options.installable.length > 0 || (onAddLocal && localModels.length > 0)) && (
          <span className="mono muted">· añade uno:</span>
        )}
        {options.installable.map((c) => (
          <button key={c.id} type="button" className="btn btn-quiet btn-xs orch-add" disabled={adding === c.id} onClick={() => onAdd(c.id)} title={`${c.label} está instalado pero no está en harness.toml`}>
            <Plus className="icon icon-xs" aria-hidden="true" />Añadir {c.id}
          </button>
        ))}
        {!hasOrch && onAddLocal && localModels.length > 0 && (
          <button
            type="button"
            className="btn btn-quiet btn-xs orch-add"
            disabled={adding === `local:${localModels[0]}`}
            onClick={() => onAddLocal(localModels[0])}
            title="Añadir este modelo local de Ollama como agente a harness.toml"
          >
            <Plus className="icon icon-xs" aria-hidden="true" />Añadir {shortModel(localModels[0])}
          </button>
        )}
        {onToggleCollapse && (
          <button type="button" className="btn btn-quiet btn-xs orch-toggle" onClick={onToggleCollapse} aria-expanded title="Ocultar opciones de orquestación">
            <ChevronUp className="icon icon-xs" aria-hidden="true" />Ocultar
          </button>
        )}
      </div>
    </div>
  )
}

/* ── The critical desk: the plan, editable, before anything runs. ── */

interface DeskProps {
  plan: OrchestrationPlan
  options: OrchestrateOptions
  skills: SkillInfo[]
  canIsolate: boolean
  blocked: boolean
  busy: boolean
  localModels?: string[]
  onChange: (plan: OrchestrationPlan) => void
  onReplan: () => void
  onLaunch: () => void
  onDiscard: () => void
}

export const CriticalDesk: React.FC<DeskProps> = ({ plan, options, skills, canIsolate, blocked, busy, localModels = [], onChange, onReplan, onLaunch, onDiscard }) => {
  const edit = (i: number, patch: Partial<OrchestrationSubtask>) =>
    onChange({ ...plan, source: 'edited', subtasks: plan.subtasks.map((s, k) => (k === i ? { ...s, ...patch } : s)) })
  const remove = (i: number) => {
    const gone = plan.subtasks[i]?.id
    onChange({ ...plan, source: 'edited', subtasks: plan.subtasks.filter((_, k) => k !== i).map((x) => ({ ...x, depends_on: (x.depends_on ?? []).filter((d) => d !== gone) })) })
  }
  const toggleDep = (i: number, dep: string) => {
    const cur = plan.subtasks[i].depends_on ?? []
    edit(i, { depends_on: cur.includes(dep) ? cur.filter((d) => d !== dep) : [...cur, dep] })
  }
  const add = () => {
    const used = new Set(plan.subtasks.map((s) => s.id))
    let n = plan.subtasks.length + 1
    while (used.has(`s${n}`)) n += 1
    const agent = plan.pool.find((a) => options.pool.some((p) => p.name === a)) ?? options.pool[0]?.name ?? plan.orchestrator
    const agentObj = options.pool.find((p) => p.name === agent)
    onChange({
      ...plan,
      source: 'edited',
      subtasks: [
        ...plan.subtasks,
        { id: `s${n}`, title: 'Nueva subtarea', agent, model: agentObj?.model ?? null, mode: 'readonly', skill: null, depends_on: [], scout: !!plan.scout && options.tiers[agent] === 'paid', task: '', criteria: '' },
      ],
    })
  }
  const n = plan.subtasks.length
  const incomplete = plan.subtasks.some((s) => !s.task.trim())
  const edits = plan.subtasks.filter((s) => s.mode === 'isolated').length
  const planOrchObj = options.orchestrators.find((o) => o.name === plan.orchestrator)
  const planOrchModel = plan.orchestrator_model ?? planOrchObj?.model ?? ''
  const planOrchModels = modelsFor(planOrchObj, planOrchModel, localModels)
  const level = waveLevels(plan.subtasks)
  const waveCount = Math.max(0, ...Object.values(level)) + 1
  const firstWave = plan.subtasks.filter((x) => level[x.id] === 0).length
  const launchLabel = n === 1 ? 'Lanzar 1 subagente' : `Lanzar ${n} subagentes en paralelo`
  return (
    <section className="orch-root orch-desk stagger-in" aria-label="Mesa crítica de delegación">
      <header className="orch-head">
        <Workflow className="icon" aria-hidden="true" />
        <b>Mesa crítica de delegación</b>
        <span className="mono muted">{`${n === 1 ? '1 subtarea' : `${n} subtareas`}${waveCount > 1 ? ` · ${waveCount} olas` : ''}`}</span>
        <span className="grow" />
        <button type="button" className="btn btn-quiet btn-xs" onClick={onDiscard}>Descartar</button>
      </header>
      <p className="orch-goal"><span className="mono muted">Objetivo</span> {plan.goal}</p>
      {plan.summary && <p className="orch-summary">{plan.summary}</p>}
      {n > 1 && <WaveMap subs={plan.subtasks} />}
      {plan.source === 'fallback' && <div className="banner warn orch-banner" role="status"><span>{plan.note || 'Propuesta del harness: edítala antes de lanzar.'}</span></div>}

      <ol className="orch-list">
        {plan.subtasks.map((s, i) => {
          const workerObj = options.pool.find((a) => a.name === s.agent)
          const subModel = s.model ?? workerObj?.model ?? ''
          const subModels = modelsFor(workerObj, subModel, localModels)
          return (
            <li key={s.id} className="orch-card stagger-in" style={{ ['--i' as string]: Math.min(i, 7) }}>
              <div className="orch-card-head">
                <span className="orch-num mono">{i + 1}</span>
                <input className="field field-sm orch-title" value={s.title} maxLength={80} aria-label={`Título de la subtarea ${i + 1}`} onChange={(e) => edit(i, { title: e.target.value })} />
                <span className="chip mono" title={level[s.id] ? `Espera a ${s.depends_on.join(', ')}` : 'No espera a nadie'}>{`${s.id} · ${level[s.id] ? `ola ${level[s.id] + 1}` : 'arranca'}`}</span>
                <button type="button" className="btn btn-quiet btn-icon btn-xs" onClick={() => remove(i)} aria-label={`Quitar la subtarea ${i + 1}`} disabled={n <= 1}>
                  <Trash2 className="icon icon-sm" />
                </button>
              </div>
              <div className="orch-controls">
                <label className="orch-field">
                  <span className="mono muted">Agente</span>
                  <select
                    className="field field-sm"
                    value={s.agent}
                    aria-label={`Agente de la subtarea ${i + 1}`}
                    onChange={(e) => {
                      const next = e.target.value
                      const nextObj = options.pool.find((a) => a.name === next)
                      edit(i, { agent: next, model: nextObj?.model ?? null })
                    }}
                  >
                    {options.pool.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
                  </select>
                </label>
                <label className="orch-field">
                  <span className="mono muted">Modelo</span>
                  {subModels.length > 0 ? (
                    <select className="field field-sm" value={subModel} aria-label={`Modelo de la subtarea ${i + 1}`} onChange={(e) => edit(i, { model: e.target.value || null })}>
                      {subModels.map((m) => <option key={m} value={m}>{shortModel(m)}</option>)}
                    </select>
                  ) : (
                    <input className="field field-sm" value={subModel} placeholder="por defecto" aria-label={`Modelo de la subtarea ${i + 1}`} onChange={(e) => edit(i, { model: e.target.value || null })} />
                  )}
                </label>
                <div className="seg orch-mode" role="group" aria-label={`Modo de la subtarea ${i + 1}`}>
                  <button type="button" aria-pressed={s.mode === 'readonly'} onClick={() => edit(i, { mode: 'readonly' })}><Eye className="icon icon-xs" aria-hidden="true" />Lectura (paralelo)</button>
                  <button type="button" aria-pressed={s.mode === 'isolated'} disabled={!canIsolate && s.mode !== 'isolated'} title={canIsolate ? 'Edita en su propio git worktree' : 'Necesita un repo git con al menos un commit: sin él correría en solo lectura'} onClick={() => edit(i, { mode: 'isolated' })}>
                    <GitBranch className="icon icon-xs" aria-hidden="true" />Edición (worktree)
                  </button>
                </div>
                <label className="orch-field">
                  <span className="mono muted">Skill</span>
                  <select className="field field-sm" value={s.skill ?? ''} aria-label={`Skill de la subtarea ${i + 1}`} onChange={(e) => edit(i, { skill: e.target.value || null })}>
                    <option value="">sin skill</option>
                    {skills.map((sk) => <option key={sk.name} value={sk.name}>{sk.name}</option>)}
                  </select>
                </label>
              </div>
              {n > 1 && (
                <div className="orch-deps" role="group" aria-label={`Dependencias de la subtarea ${i + 1}`}>
                  <span className="mono muted">Espera a</span>
                  {plan.subtasks.filter((o) => o.id !== s.id).map((o) => {
                    const on = (s.depends_on ?? []).includes(o.id)
                    const loop = !on && reaches(plan.subtasks, o.id, s.id)
                    return (
                      <button key={o.id} type="button" className="skill-chip orch-pill orch-dep" aria-pressed={on} disabled={loop} onClick={() => toggleDep(i, o.id)}
                        title={loop ? `${o.id} ya espera a ${s.id}: sería un ciclo` : on ? `Empieza cuando ${o.id} entregue. Pulsa para quitar` : `Hacer que empiece cuando ${o.id} entregue`}>
                        {`${o.id} · ${o.title}`}
                      </button>
                    )
                  })}
                  {(s.depends_on ?? []).length === 0 && <span className="mono muted">nadie: arranca al lanzar</span>}
                </div>
              )}
              {plan.scout && (
                <label className="orch-field wide orch-scout" title={`${plan.scout} lee el repositorio antes y le pasa un resumen a ${s.agent}`}>
                  <input type="checkbox" checked={s.scout} aria-label={`Lectura previa de la subtarea ${i + 1}`} onChange={(e) => edit(i, { scout: e.target.checked })} />
                  <span className="mono muted">Lectura previa por {plan.scout}: {s.agent} va directo a la tarea</span>
                </label>
              )}
              <label className="orch-field wide">
                <span className="mono muted">Tarea</span>
                <AutoTextarea className="field orch-task" rows={2} value={s.task} aria-label={`Tarea de la subtarea ${i + 1}`} placeholder="Qué debe hacer este agente, acotado y preciso" onChange={(e) => edit(i, { task: e.target.value })} />
              </label>
              <label className="orch-field wide orch-crit-field">
                <span className="mono">Criterio crítico de aceptación</span>
                <AutoTextarea className="field orch-crit" rows={2} value={s.criteria} aria-label={`Criterio de la subtarea ${i + 1}`} placeholder="Qué debe demostrar su entrega para que la aceptes" onChange={(e) => edit(i, { criteria: e.target.value })} />
              </label>
            </li>
          )
        })}
      </ol>

      <footer className="orch-foot">
        <button type="button" className="btn btn-quiet btn-xs" onClick={add} disabled={n >= 8}><Plus className="icon icon-sm" aria-hidden="true" />Subtarea</button>
        <label className="orch-pick">
          <span className="mono muted">Orquestador</span>
          <select
            className="field field-sm"
            value={plan.orchestrator}
            aria-label="Orquestador del plan"
            onChange={(e) => {
              const next = e.target.value
              const nextObj = options.orchestrators.find((o) => o.name === next)
              onChange({ ...plan, orchestrator: next, orchestrator_model: nextObj?.model ?? null, source: 'edited' })
            }}
          >
            {options.orchestrators.map((o) => <option key={o.name} value={o.name}>{o.name}</option>)}
          </select>
        </label>
        <label className="orch-pick">
          <span className="mono muted">Modelo</span>
          {planOrchModels.length > 0 ? (
            <select
              className="field field-sm"
              value={planOrchModel}
              aria-label="Modelo del orquestador del plan"
              onChange={(e) => onChange({ ...plan, orchestrator_model: e.target.value || null, source: 'edited' })}
            >
              {planOrchModels.map((m) => <option key={m} value={m}>{shortModel(m)}</option>)}
            </select>
          ) : (
            <input
              className="field field-sm"
              value={planOrchModel}
              placeholder="por defecto"
              aria-label="Modelo del orquestador del plan"
              onChange={(e) => onChange({ ...plan, orchestrator_model: e.target.value || null, source: 'edited' })}
            />
          )}
        </label>
        <button type="button" className="btn btn-quiet btn-xs" onClick={onReplan} disabled={busy} title="Pide un plan nuevo al orquestador elegido: reemplaza lo que editaste">
          <RefreshCw className="icon icon-sm" aria-hidden="true" />Re-planificar con {plan.orchestrator}
        </button>
        <span className="grow" />
        {edits > 0 && !canIsolate && <span className="mono muted">sin repo git: correrán en solo lectura</span>}
        {waveCount > 1 && <span className="mono muted">{`${firstWave === 1 ? 'arranca 1' : `arrancan ${firstWave}`}; el resto espera su turno`}</span>}
        <button type="button" className="btn btn-primary btn-sm orch-launch" onClick={onLaunch} disabled={busy || blocked || n === 0 || incomplete}>
          <Play className="icon icon-sm" aria-hidden="true" />
          {launchLabel}
        </button>
      </footer>
      {blocked && <p className="mono muted orch-blocked">Hay una ejecución en curso en esta sesión: espera a que termine para lanzar.</p>}
    </section>
  )
}

/* ── What happens after launch (and what stays in the conversation): every subagent side by side, then the synthesis. ── */

interface LiveProps {
  orch: OrchestrationState
  live: boolean
  onOpenTask?: (id: number) => void
  onStop?: () => void
}

const Elapsed: React.FC<{ s: SubtaskRun; at: number; now: number }> = ({ s, at, now }) => {
  const ms = s.state === 'running' ? s.elapsed_ms + Math.max(0, now - at) : s.duration_ms ?? s.elapsed_ms
  return <span className="mono muted orch-time">{s.state === 'queued' ? '—' : fmtElapsed(ms)}</span>
}

/* What the agent of a running subtask is doing this second, read from the same overview the stations use (one agent runs one
   subtask at a time, so its live line is this subtask's). Mounted only on running cards, so a finished run polls nothing. */
const LiveNow: React.FC<{ s: SubtaskRun }> = ({ s }) => {
  const { data } = useRunOverview()
  const st = data?.stations.find((x) => x.name === s.agent && x.running)
  const what = st?.live?.step || st?.live?.text
  return (
    <p className="orch-now" role="status">
      <span className="mono">Ahora</span>
      <span>{what || (s.mode === 'isolated' ? 'trabajando en su worktree; aún no reporta el paso' : 'leyendo el repositorio; aún no reporta el paso')}</span>
    </p>
  )
}

const PHASES: Array<[string, string]> = [['plan', 'Reparto'], ['work', 'Subagentes'], ['synth', 'Síntesis']]

export const OrchestrationLive: React.FC<LiveProps> = ({ orch, live, onOpenTask, onStop }) => {
  const [now, setNow] = useState(() => Date.now())
  const at = useMemo(() => Date.now(), [orch])
  const running = orch.subtasks.some((s) => s.state === 'running')
  useEffect(() => {
    if (!live || !running) return
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [live, running])
  const total = orch.subtasks.length
  const done = orch.subtasks.filter((s) => s.state === 'delivered').length
  const failed = orch.subtasks.filter((s) => s.state === 'failed').length
  const stopped = orch.subtasks.filter((s) => s.state === 'cancelled').length
  const working = orch.subtasks.filter((s) => s.state === 'running').length
  const statusSummary = [
    `${done}/${total} listos`,
    live && working ? `${working} trabajando` : '',
    failed ? `${failed} fallaron` : '',
    stopped ? `${stopped} detenidos` : '',
  ].filter(Boolean).join(' · ')
  const byId = new Map(orch.subtasks.map((s) => [s.id, s]))
  const level = waveLevels(orch.subtasks)
  const waveCount = Math.max(0, ...Object.values(level)) + 1
  const groups = Array.from({ length: waveCount }, (_, w) => orch.subtasks.filter((s) => level[s.id] === w))
  const unblocks = (id: string) => orch.subtasks.filter((x) => (x.depends_on ?? []).includes(id)).map((x) => x.id)
  const phaseAt = orch.phase === 'synthesizing' ? 2 : orch.phase === 'done' ? 3 : 1
  /* Why a queued subtask has not started: something upstream is not delivered, or its agent is busy with another subtask. */
  const waitingFor = (s: SubtaskRun): string => {   // one string each, so the translator reads it whole
    const ups = (s.depends_on ?? []).map((d) => byId.get(d)).filter((u): u is SubtaskRun => !!u && u.state !== 'delivered')
    if (ups.length) return `Espera a ${ups.map((u) => `${u.id} (${u.agent})`).join(', ')}`
    const busy = orch.subtasks.find((x) => x.id !== s.id && x.agent === s.agent && x.state === 'running')
    if (busy) return `En cola: ${s.agent} está con ${busy.id} y hace una subtarea a la vez`
    return live ? 'En cola: arranca en cuanto haya un carril libre' : 'No llegó a arrancar'
  }
  return (
    <section className="orch-root orch-live" aria-label="Subagentes en paralelo">
      <header className="orch-head">
        <Workflow className="icon" aria-hidden="true" />
        <b>Subagentes en paralelo</b>
        <span className="mono muted">{statusSummary}</span>
        <span className="grow" />
        {live && onStop && <button type="button" className="btn btn-xs" onClick={onStop}><Square className="icon icon-xs" aria-hidden="true" />Detener</button>}
      </header>

      <div className="orch-conductor">
        <span className="orch-agent">
          <FamilyEmblem family={familyFor(orch.orchestrator)} size={14} />
          <span className="mono muted">Orquesta</span>
          <b>{orch.orchestrator}</b>
          {orch.orchestrator_model && <span className="mono muted orch-model-full">{shortModel(orch.orchestrator_model)}</span>}
        </span>
        <ol className="orch-phases" aria-label="Fase de la orquestación">
          {PHASES.map(([id, label], k) => {
            const state = orch.phase === 'stopped' && k >= phaseAt ? 'off' : k < phaseAt ? 'done' : k === phaseAt ? 'now' : 'next'
            return (
              <li key={id} className={`orch-phase is-${state}`} aria-current={state === 'now' ? 'step' : undefined}>
                {state === 'now' && live && <span className="live-pulse" aria-hidden="true" />}
                {id === 'work' ? `${label} ${done}/${total}` : label}
              </li>
            )
          })}
          {orch.phase === 'stopped' && <li className="orch-phase is-stopped">Detenida</li>}
        </ol>
      </div>
      <div className="orch-progress" role="img" aria-label={`${done} de ${total} subtareas entregadas`}>
        {orch.subtasks.map((s) => <i key={s.id} className={`state-${s.state}`} title={`${s.id} · ${s.agent} · ${STATE_LABEL[s.state]}`} />)}
      </div>

      {groups.map((g, w) => (
        <div key={w} className="orch-wave-block">
          {waveCount > 1 && (
            <h4 className="orch-wave-head mono">
              <span>{w === 0 ? 'Ola 1 · arranca al lanzar' : `Ola ${w + 1} · espera a la ola ${w}`}</span>
              <span className="muted">{`${g.filter((s) => s.state === 'delivered').length}/${g.length}${g.length > 1 ? ' · a la vez' : ''}`}</span>
            </h4>
          )}
          <ol className="orch-grid">
            {g.map((s, i) => {
              const next = unblocks(s.id)
              return (
                <li key={s.id} className={`orch-card stagger-in state-${s.state}`} style={{ ['--i' as string]: Math.min(i, 7) }}>
                  <div className="orch-card-head">
                    <span className="orch-agent">
                      <FamilyEmblem family={s.family || familyFor(s.agent)} size={14} />
                      <b>{s.agent}</b>
                      {s.state === 'running' && <span className="live-pulse" aria-hidden="true" />}
                    </span>
                    <span className={`pill-mini ${STATE_TONE[s.state]}`}>{STATE_LABEL[s.state]}</span>
                    <span className="grow" />
                    <Elapsed s={s} at={at} now={now} />
                  </div>
                  {s.model && <small className="mono muted orch-sub-model orch-model-full">{shortModel(s.model)}</small>}
                  <h4 className="orch-card-title"><span className="mono orch-id">{s.id}</span>{s.title}</h4>
                  {s.state === 'running' && live && <LiveNow s={s} />}
                  {s.state === 'queued' && <p className="orch-wait">{waitingFor(s)}</p>}
                  <div className="orch-meta">
                    <span className="chip">{s.mode === 'isolated' ? 'edición · worktree' : 'lectura'}</span>
                    {s.skill && <span className="chip">{s.skill}</span>}
                    {(s.depends_on ?? []).map((d) => {
                      const u = byId.get(d)
                      return <span key={d} className={`chip orch-dep-chip ${u ? `state-${u.state}` : ''}`} title={u ? `${u.title} · ${u.agent} · ${STATE_LABEL[u.state]}` : d}>{`tras ${d}`}</span>
                    })}
                    {next.length > 0 && s.state !== 'delivered' && <span className="chip dim" title="Estas subtareas empiezan cuando esta entregue">{`desbloquea ${next.join(', ')}`}</span>}
                    {s.task_id != null && <button type="button" className="task-badge-btn" onClick={() => onOpenTask?.(s.task_id!)}>Board #{pad(s.task_id)} →</button>}
                  </div>
                  <p className="orch-crit-line"><span className="mono">Criterio</span> {s.criteria || 'sin criterio'}</p>
                  {s.note && <p className="orch-note mono">{s.note}</p>}
                  {s.error && <p className="verdict-err" role="alert">{s.error}</p>}
                  {s.brief && <details className="orch-more"><summary>Lectura previa{s.scout_cached ? ' (reutilizada)' : s.scout_ms != null ? ` · ${(s.scout_ms / 1000).toFixed(1)} s` : ''}</summary><pre className="delivered">{s.brief}</pre></details>}
                  {s.result && <details className="orch-more"><summary>Entrega</summary><pre className="delivered">{s.result}</pre></details>}
                  {s.diff && <details className="orch-more"><summary>Diff · worktree {s.worktree?.key}</summary><DiffViewer diffText={s.diff} /></details>}
                </li>
              )
            })}
          </ol>
        </div>
      ))}
      {orch.phase === 'synthesizing' && (
        <div className="orch-synth pending" role="status"><Loader2 className="icon spin icon-sm" aria-hidden="true" /><span>{orch.orchestrator} está sintetizando las entregas…</span></div>
      )}
      {orch.synthesis && (orch.phase === 'done' || orch.phase === 'stopped') && (
        <section className="orch-synth" aria-label="Síntesis final" aria-live="polite">
          <h4>Síntesis final · {orch.orchestrator}{orch.orchestrator_model ? ` · ${shortModel(orch.orchestrator_model)}` : ''}</h4>
          <div className="turn-body">{orch.synthesis}</div>
        </section>
      )}
    </section>
  )
}
