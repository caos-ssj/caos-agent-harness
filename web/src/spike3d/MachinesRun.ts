import * as T from 'three'
import type { OfficeOrchestration, OrchestrationPlan, Task } from '../api'
import { cast, queues, type Queue } from './Cast'
import { agentName } from './labData'
import { machineKit } from './Machines'


// --- Plan: holographic tree --------------------------------------------------------------

export interface TreeNode { id: string; title: string; agent: string; state: string; level: number; parents: string[]; /** What was tried before, in words. */ tried?: string; /** What the project's own check said of it. */ proof?: { ok: boolean | null; text: string } }

const CHECKED: Record<string, { ok: boolean | null; text: string }> = {
  verified: { ok: true, text: 'passed the check of the project' }, verify_failed: { ok: false, text: 'did not pass the check of the project' },
  red_before: { ok: null, text: 'the project was failing before it' }, empty: { ok: null, text: 'changed no file' }, conflict: { ok: null, text: 'clashes with what is saved: not checked' },
}
/** In words: what the check said and, when several tried it, how many passed. */
export function proofOf(check: string | null | undefined, race: readonly { agent: string; passed: boolean; lines: number | null; won: boolean }[] | undefined): TreeNode['proof'] {
  const won = race?.find(r => r.won)
  if (race?.length) {
    const passed = race.filter(r => r.passed).length
    return { ok: won ? true : null, text: won ? `${race.length} tried it, ${passed} passed: ${agentName(won.agent)} changed the least` : `${race.length} try it at once` }
  }
  return check ? CHECKED[check] ?? { ok: null, text: 'not checked' } : undefined
}

/** Level = longest chain of things it waits for, in the plan that runs or in the draft. */
export function treeNodes(runs: readonly OfficeOrchestration[], draft: OrchestrationPlan | null): TreeNode[] {
  const run = runs[0]
  const list = run
    ? run.subtasks.map(s => ({ id: s.id, title: s.title, agent: s.agent, state: (s.state === 'delivered' && s.empty ? 'empty' : s.state) as string, deps: s.depends_on ?? [], proof: proofOf(s.check, s.race), tried: s.tried?.length ? `${s.tried.length === 1 ? 'one attempt' : `${s.tried.length} attempts`} before: ${[...new Set(s.tried.map(t => agentName(t.agent)))].join(', ')}` : undefined }))
    : (draft?.subtasks ?? []).map(s => ({ id: s.id, title: s.title, agent: s.agent, state: 'draft', deps: s.depends_on, tried: undefined as string | undefined, proof: undefined as TreeNode['proof'] }))
  const byId = new Map(list.map(s => [s.id, s]))
  const depth = new Map<string, number>()
  const level = (id: string, seen: ReadonlySet<string> = new Set()): number => {
    const known = depth.get(id)
    if (known !== undefined) return known
    if (seen.has(id)) return 0
    const deps = (byId.get(id)?.deps ?? []).filter(d => byId.has(d))
    const value = deps.length ? 1 + Math.max(...deps.map(d => level(d, new Set([...seen, id])))) : 0
    depth.set(id, value)
    return value
  }
  return list.map(({ deps, ...s }) => ({ ...s, level: Math.min(3, level(s.id)), parents: deps.filter(d => byId.has(d)) }))
}

// --- Work in flight ----------------------------------------------------------------------

const MAX_FLIGHTS = 8
const TRAIL = 10

/** A crystal per task that is running, flying from your ring to its agent; a comet when a task has just been created. */
export function createFlights(parent: T.Group, from: T.Vector3, local: T.Vector3) {
  const kit = machineKit(parent, 'caos-task-pipeline', [0, 0, 0])
  const shape = new T.OctahedronGeometry(.034, 0).scale(.8, 2.1, .8)
  const crystals = kit.instances(shape, new T.MeshBasicMaterial({ toneMapped: false }), MAX_FLIGHTS + TRAIL + 1)
  crystals.count = 0
  const start = new T.Vector3(from.x, 1.16, from.z - .25)
  const courses = new Map<Queue | 'local', T.QuadraticBezierCurve3>()
  const course = (end: T.Vector3) => new T.QuadraticBezierCurve3(start, start.clone().lerp(end, .5).setY(2.3 + start.distanceTo(end) * .10), end)
  for (const q of queues) {
    if (q === 'person') continue
    const { desk: [x, z], side } = cast[q]
    courses.set(q, course(new T.Vector3(x, .98, z + side * .30)))
  }
  courses.set('local', course(new T.Vector3(local.x, 1.55, local.z)))
  const targetOf = (queue: string): Queue | 'local' => (queue in cast && queue !== 'person' ? queue as Queue : 'local')
  const pulses: { target: Queue | 'local'; at: number }[] = []
  const dummy = new T.Object3D()
  const tint = new T.Color()
  const up = new T.Vector3(0, 1, 0)
  const p = new T.Vector3(), tan = new T.Vector3()
  let clock = 0
  let n = 0
  const put = (target: Queue | 'local', t: number, color: string, scale: number) => {
    const curve = courses.get(target)!
    curve.getPointAt(t, p)
    curve.getTangentAt(t, tan)
    dummy.position.copy(p)
    dummy.quaternion.setFromUnitVectors(up, tan)
    dummy.scale.setScalar(scale)
    dummy.updateMatrix()
    crystals.setMatrixAt(n, dummy.matrix)
    crystals.setColorAt(n, tint.set(color))
    n++
  }
  return {
    triggerDispatch(queue: string) {
      pulses.push({ target: targetOf(queue), at: clock })
      if (pulses.length > 4) pulses.shift()
    },
    update(elapsed: number, tasks: readonly Task[], runningIds: ReadonlySet<number>, stalled: ReadonlySet<number>, simVista: string | null, reducedMotion: boolean) {
      clock = elapsed
      n = 0
      const running: { id: number; target: Queue | 'local' }[] = tasks
        .filter(t => runningIds.has(t.id) || (t.status === 'sending' && !stalled.has(t.id))).slice(0, MAX_FLIGHTS).map(t => ({ id: t.id, target: targetOf(t.queue) }))
      if (simVista && simVista !== 'live' && !running.length) queues.forEach((q, i) => { if (q !== 'person') running.push({ id: i * 7, target: q }) })
      for (const { id, target } of running) {
        const t = reducedMotion ? .55 : (elapsed * .16 + id * .37) % 1
        put(target, t, target === 'local' ? '#A78BFA' : cast[target].accent, 1)
      }
      while (pulses.length && elapsed - pulses[0].at > 2.5) pulses.shift()
      const pulse = pulses[0] ?? (simVista === 'efecto-encargo' ? { target: 'claude' as const, at: elapsed - (reducedMotion ? 1.4 : elapsed * 1.1 % 2.5) } : null)
      if (pulse) {
        const t = Math.min(.98, Math.max(.02, (elapsed - pulse.at) / 2.5))
        put(pulse.target, t, '#F4F1EC', 1.9)
        for (let i = 1; i <= TRAIL; i++) if (t - i * .03 > 0) put(pulse.target, t - i * .03, '#8CF4FF', 1.1 - i * .09)
      }
      crystals.count = n
      crystals.visible = n > 0
      if (n) { crystals.instanceMatrix.needsUpdate = true; crystals.instanceColor!.needsUpdate = true }
    },
    dispose: kit.own.dispose,
  }
}
