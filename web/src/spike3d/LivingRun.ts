import * as T from 'three'
import type { OfficeOrchestration, OrchestrationPlan, RunOverview, Task } from '../api'
import { cast, queues, type Pose, type Queue } from './Cast'
import { consoleCenter } from './LabLayout'
import { agentName, isWorking } from './labData'
import { BLUE, CYAN, DIM, MINT, NEEDS, RED, bell, code, livingKit, noise, eyebrow, plate, reseed, sans } from './Living'
import { mergeBakedGeometries } from './Batch'
import { part, type MachineMaterials } from './Machines'
import { treeNodes, type TreeNode } from './MachinesRun'
import { deskTop, keyboardAt } from './Typing'

// --- Lock: what it takes for a change to land --------------------------------------------

const GATES = [{ x: -2.1, name: 'ISOLATED', color: BLUE }, { x: 0, name: 'CHECKED', color: CYAN }, { x: 2.1, name: 'LANDED', color: MINT }] as const
const CLUSTERS = 10
const VOXELS = 42
const STRATA = 12

export interface LockReading { queued: number | null; running: number; waiting: number; landed: number; blocked: { key: string; reason: string }[] }

/** Every figure comes from the board and the landing branch; null = nobody has read them. */
/** Not stopped by anything: landed, ready to land, or with nothing to land. The rest of the statuses of cycle.py are a stop. */
const PASSED: ReadonlySet<string> = new Set(['landed', 'ready', 'empty'])

export function lockReading(tasks: readonly Task[], runningIds: ReadonlySet<number>, queued: number | null, overview: RunOverview | null): LockReading {
  const last = new Map<string, NonNullable<RunOverview['cycles']>[number]>()
  for (const c of [...(overview?.cycles ?? [])].sort((a, b) => a.at - b.at)) last.set(c.key, c)
  return {
    queued,
    running: tasks.filter(t => runningIds.has(t.id)).length,
    waiting: overview?.waiting.length ?? 0,
    landed: overview?.landed.entries.length ?? 0,
    blocked: [...last.values()].filter(c => !PASSED.has(c.status)).slice(-2).map(c => ({ key: c.key, reason: c.reason })),
  }
}

/** The arches turn towards the room, so their membranes are read from the entrance. */
const FACE = .72

/** Three open arches with a membrane of light. It opens for what may pass; the blocked stays aside; what landed piles up as strata. */
export function createLock(parent: T.Group, at: T.Vector3, shared: MachineMaterials) {
  reseed(51)
  const kit = livingKit(parent, 'caos-reactor', at.toArray())
  kit.body([
    { size: [7.2, .07, .16], at: [-.2, .30, .42] }, { size: [7.2, .07, .16], at: [-.2, .30, -.42] },
    ...[-3.2, -1.1, 1.0, 2.9].map(x => ({ size: [.22, .22, 1.1] as [number, number, number], at: [x, .13, 0] as [number, number, number], radius: .04 })),
    ...GATES.flatMap(({ x }) => [-1, 1].map(k => ({ size: [.20, .34, .20] as [number, number, number], at: [x + k * .74 * Math.cos(FACE), .44, -k * .74 * Math.sin(FACE)] as [number, number, number], radius: .04 }))),
    { size: [1.0, .10, 1.2], at: [3.75, .10, 0] },
  ], shared.obsidianMat)
  kit.edges([
    { geometry: new T.BoxGeometry(7.1, .010, .012), color: CYAN, at: [-.2, .342, .34] }, { geometry: new T.BoxGeometry(7.1, .010, .012), color: CYAN, at: [-.2, .342, -.34] },
    ...GATES.flatMap(({ x, color }) => [[.86, .016, .05], [.94, .006, -.05]].map(([r, w, dx]) => ({ geometry: new T.TorusGeometry(r, w, 6, 72, Math.PI * 1.42).rotateZ(-Math.PI * .21).rotateY(FACE), color, at: [x + dx * Math.sin(FACE), 1.30, dx * Math.cos(FACE)] as [number, number, number] }))),
    { geometry: new T.BoxGeometry(.9, .008, .012), color: MINT, at: [3.75, .156, .58] },
  ])
  // The arches themselves: horseshoes, never a closed ring
  kit.add(mergeBakedGeometries(GATES.map(({ x }) => part(new T.TorusGeometry(.90, .055, 5, 64, Math.PI * 1.42).rotateZ(-Math.PI * .21).rotateY(FACE), [x, 1.30, 0]))), shared.obsidianMat, true)
  const curtain = kit.light({ open: { value: new T.Vector3() } }, `
    uniform vec3 open; varying vec2 vXY; varying float vG; varying vec3 vC;
    void main() { vXY = position.xy; float id = float(gl_InstanceID); vG = id < .5 ? open.x : id < 1.5 ? open.y : open.z; vC = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`, `
    uniform float clock; varying vec2 vXY; varying float vG; varying vec3 vC;
    void main() {
      float d = length(vXY) / .84, a = atan(vXY.y, vXY.x);
      // The membrane: closed it is a drum of light, open it withdraws to the edge
      float rim = vG * (.74 + .05 * sin(a * 5. + clock * 2.) + .03 * sin(a * 11. - clock * 3.));
      float skin = smoothstep(rim - .02, rim + .05, d) * (1. - smoothstep(.97, 1., d));
      float edge = exp(-pow((d - rim - .02) * 26., 2.)) * step(.05, vG);
      float web = pow(.5 + .5 * sin(d * 46. - clock * 2.), 6.) * .5 + pow(.5 + .5 * sin(a * 24.), 16.) * .35;
      gl_FragColor = vec4(vC * (skin * (.10 + .30 * web * (1. - .6 * vG)) + edge * 1.8), 1.);
    }`)
  const curtains = kit.instances(new T.CircleGeometry(.84, 56), curtain, 3)
  const voxels = kit.instances(new T.BoxGeometry(.066, .066, .066), new T.MeshBasicMaterial({ toneMapped: false }), CLUSTERS * VOXELS)
  const strata = kit.instances(new T.BoxGeometry(.74, .045, .90), new T.MeshBasicMaterial({ toneMapped: false }), STRATA)
  const shape = Array.from({ length: VOXELS }, () => [Math.round(bell() * 2.0) * .076, Math.round(bell() * 1.8) * .076, Math.round(bell() * 1.8) * .076, noise()] as const)
  const signs = kit.labels(GATES.map(({ x }) => ({ at: [x, 2.62, 0] as [number, number, number], width: .92, ratio: .42, min: .046 })), 512)
  const note = kit.labels([{ at: [-.2, .62, 1.15], width: 1.15, ratio: .30, min: .062 }], 640)
  const hitMesh = kit.hit('caos-supercomputer-hit', [7.6, 2.6, 1.8], [0, 1.3, 0])
  const dummy = new T.Object3D()
  const tint = new T.Color()
  GATES.forEach(({ x, color }, i) => { dummy.position.set(x, 1.30, 0); dummy.rotation.set(0, FACE, 0); dummy.updateMatrix(); curtains.setMatrixAt(i, dummy.matrix); curtains.setColorAt(i, tint.set(color)) })
  const open = new T.Vector3()
  return {
    hitMesh,
    update(elapsed: number, r: LockReading, unread: boolean, reducedMotion: boolean) {
      const t = reducedMotion ? 5 : elapsed
      kit.clock.value = t
      // A gate opens for what may pass it: running work, worktrees that wait to be checked, changes already landed
      const want = [r.running + r.waiting > 0 ? 1 : 0, r.waiting > 0 && !r.blocked.length ? 1 : 0, r.landed > 0 ? 1 : 0]
      open.x += (want[0] - open.x) * (reducedMotion ? 1 : .05)
      open.y += (want[1] - open.y) * (reducedMotion ? 1 : .05)
      open.z += (want[2] - open.z) * (reducedMotion ? 1 : .05)
      ;(curtain.uniforms.open.value as T.Vector3).copy(open)
      // Clusters: queued wait before the first gate, running cross it, waiting hover before the second, blocked stay aside
      const slots: { x: number; y: number; z: number; color: string; power: number; loose: number }[] = []
      for (let i = 0; i < Math.min(4, r.queued ?? 0); i++) slots.push({ x: -3.5 + i * .02, y: .75 + i * .30, z: (i % 2 ? 1 : -1) * .16, color: '#6E8BA8', power: .42, loose: .5 })
      for (let i = 0; i < Math.min(2, r.running); i++) slots.push({ x: -3.0 + (reducedMotion ? .9 : (t * .22 + i * .5) % 1 * 1.9), y: 1.28, z: 0, color: BLUE, power: 1.1, loose: .8 })
      for (let i = 0; i < Math.min(2, r.waiting); i++) slots.push({ x: -1.35 + i * .62, y: 1.28, z: 0, color: CYAN, power: .9, loose: .3 })
      r.blocked.forEach((_, i) => slots.push({ x: -.2 + i * .8, y: .95, z: 1.15, color: RED, power: .9, loose: 0 }))
      let n = 0
      slots.slice(0, CLUSTERS).forEach((s, k) => {
        for (const [a, b, c, h] of shape) {
          const l = s.loose
          const jitter = l === 0 && !reducedMotion ? .006 * Math.sin(t * 26 + h * 40) : 0
          dummy.position.set(s.x + a + jitter, s.y + b + Math.sin(t * 1.6 + h * 20 + k) * .07 * l, s.z + c + Math.cos(t * 1.3 + h * 20) * .07 * l)
          dummy.rotation.set(t * l * h, t * l * .6, 0)
          dummy.scale.setScalar(.75 + .3 * (1 - l))
          dummy.updateMatrix()
          voxels.setMatrixAt(n, dummy.matrix)
          voxels.setColorAt(n, tint.set(s.color).multiplyScalar(s.power * (.45 + .75 * h)))
          n++
        }
      })
      voxels.count = n
      voxels.visible = n > 0
      if (n) { voxels.instanceMatrix.needsUpdate = true; voxels.instanceColor!.needsUpdate = true }
      const layers = Math.min(STRATA, r.landed)
      strata.count = layers
      strata.visible = layers > 0
      for (let i = 0; i < layers; i++) {
        dummy.position.set(3.75, .20 + i * .062, 0)
        dummy.rotation.set(0, (i % 3 - 1) * .03, 0)
        dummy.scale.setScalar(1)
        dummy.updateMatrix()
        strata.setMatrixAt(i, dummy.matrix)
        strata.setColorAt(i, tint.set(MINT).multiplyScalar(i === layers - 1 ? 1.5 : .22 + .03 * i))
      }
      strata.instanceMatrix.needsUpdate = true
      strata.instanceColor!.needsUpdate = true
      const read = [
        [r.queued === null ? '—' : `${r.running} running`, r.queued === null ? 'not read' : `${r.queued} queued`],
        [unread ? '—' : `${r.waiting} waiting`, unread ? 'not read' : r.blocked.length ? `${r.blocked.length} blocked` : 'blind review and tests'],
        [unread ? '—' : `${r.landed} landed`, unread ? 'not read' : r.landed ? 'can be undone' : 'nothing yet'],
      ]
      GATES.forEach(({ name, color }, i) => signs.set(i, read[i].join('|'), (c, w, h) => {
        plate(c, w, h, color)
        c.fillStyle = color
        c.font = sans(600, 44)
        c.fillText(name, w / 2, 58)
        c.fillStyle = '#F2F8FF'
        c.font = sans(600, 66)
        c.fillText(read[i][0], w / 2, 130, w - 30)
        c.fillStyle = '#B4C8DA'
        c.font = sans(500, 38)
        c.fillText(read[i][1], w / 2, 186, w - 30)
      }))
      const stop = r.blocked[r.blocked.length - 1]
      note.set(0, stop ? `${stop.key}|${stop.reason}` : '', stop ? (c, w, h) => {
        plate(c, w, h, RED)
        c.fillStyle = RED
        c.font = sans(600, 54)
        c.fillText(`Blocked · ${stop.key}`, w / 2, 76, w - 40)
        c.fillStyle = '#F2F8FF'
        c.font = sans(500, 42)
        c.fillText(stop.reason || 'no reason given', w / 2, 144, w - 40)
      } : null)
    },
    dispose: kit.own.dispose,
  }
}

// --- Orchestration: the case as waves on a half moon ---------------------------------

const MAX_CARDS = 16
const STATE: Record<string, string> = { delivered: MINT, running: CYAN, failed: RED, draft: BLUE, queued: '#7E98B4' }

/** One glass card per subtask, an arc per wave. Energy runs only towards what is working. */
export function createOrchestration(parent: T.Group, anchor: T.Vector3, yaw: number, shared: MachineMaterials) {
  reseed(61)
  const kit = livingKit(parent, 'caos-plan-whiteboard', anchor.toArray(), yaw)
  // A half moon of three steps, one per wave; the goal burns behind them
  const step = (inner: number, outer: number, y: number) => {
    const shape = new T.Shape()
    shape.absarc(0, 0, outer, Math.PI * 1.06, Math.PI * 1.94, false)
    shape.absarc(0, 0, inner, Math.PI * 1.94, Math.PI * 1.06, true)
    return part(new T.ExtrudeGeometry(shape, { depth: .035, bevelEnabled: true, bevelSize: .012, bevelThickness: .010, bevelSegments: 2, curveSegments: 48 }).rotateX(Math.PI / 2), [0, y, -1.05])
  }
  const STEPS = [[1.86, 2.16, .34], [1.44, 1.74, .62], [1.02, 1.32, .90]] as const
  kit.add(mergeBakedGeometries([
    ...STEPS.map(([a, b, y]) => step(a, b, y)),
    ...[-1.2, 0, 1.2].flatMap(a => STEPS.map(([r0, r1, y]) => part(new T.BoxGeometry(.035, y - .04, .10), [Math.sin(a) * (r0 + r1) / 2, (y - .04) / 2, -1.05 + Math.cos(a) * (r0 + r1) / 2], [0, a, 0]))),
  ]), shared.obsidianMat, true)
  const on = { value: 0 }
  kit.edges(STEPS.flatMap(([a, b, y]) => [a, b].map(r => ({ geometry: new T.TorusGeometry(r, .006, 5, 80, Math.PI * .88).rotateX(Math.PI / 2).rotateY(-Math.PI * .06), color: CYAN, at: [0, y + .012, -1.05] as [number, number, number] }))), 1.4)
  const field = kit.shine(new T.CircleGeometry(2.16, 64, Math.PI * 1.06, Math.PI * .88).rotateX(-Math.PI / 2), kit.light({ on }, `varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    uniform float clock; uniform float on; varying vec2 vP;
    void main() {
      float r = length(vP), a = atan(vP.x, vP.y);
      float spoke = pow(.5 + .5 * cos(a * 26.), 40.);
      float run = pow(fract(r * .9 + clock * .22), 6.);
      gl_FragColor = vec4(vec3(.2, .75, 1.) * (spoke * (.05 + .7 * on * run) + .03) * smoothstep(0., .5, r), 1.);
    }`), 2)
  field.position.set(0, .03, -1.05)
  const tube = kit.light({}, `
    attribute vec3 hue; attribute float go; varying vec3 vH; varying float vG; varying vec2 vUv;
    void main() { vUv = uv; vH = hue; vG = go; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    uniform float clock; varying vec3 vH; varying float vG; varying vec2 vUv;
    void main() { float p = pow(fract(vUv.x * 1.6 - clock * .55), 8.); gl_FragColor = vec4(vH * (.30 + vG * (.3 + 2.2 * p)), 1.); }`)
  const streams = kit.shine(new T.BufferGeometry(), tube)
  const cards = kit.labels(Array.from({ length: MAX_CARDS }, () => ({ at: [0, -9, 0] as [number, number, number], width: .68, ratio: .48, min: .034 })), 448)
  const head = kit.labels([{ at: [0, .22, 1.45], width: 1.6, ratio: .28, min: .060 }], 896)
  kit.beam(.10, .34, 1.7, [0, .9, -1.05], CYAN, .35)
  const goal = kit.shine(new T.OctahedronGeometry(.20, 3), kit.orbMaterial(CYAN, .6))
  goal.position.set(0, 2.10, -1.05)
  kit.cloud(420, () => { const a = (noise() - .5) * 2.6, r = 1.0 + noise() * 1.1; return { p: [Math.sin(a) * r, .1, -1.05 + Math.cos(a) * r], q: [noise(), .4 + noise() * .6, 0, 0], s: .25 + noise() * .35, c: new T.Color(CYAN) } },
    'float u = fract(q.x + t * .10 * q.y); p.y += u * 1.7; al = .6 * (1. - u) * on;', 8, { on }, 'uniform float on;')
  const hitMesh = kit.hit('caos-plan-whiteboard-hit', [3.8, 2.8, 1.8], [0, 1.4, 0])
  let signature: string | null = null
  return {
    hitMesh,
    update(elapsed: number, runs: readonly OfficeOrchestration[], draft: OrchestrationPlan | null, reducedMotion: boolean) {
      kit.clock.value = reducedMotion ? 4 : elapsed
      goal.rotation.y = kit.clock.value * .4
      const all = treeNodes(runs, draft)
      const run = runs[0]
      const sig = JSON.stringify([all, run?.phase, run?.orchestrator, draft?.goal])
      if (sig === signature) return
      signature = sig
      const shown: TreeNode[] = all.slice(0, MAX_CARDS)
      const levels = Math.max(1, ...shown.map(n => n.level + 1))
      const spot = new Map<string, T.Vector3>()
      for (let l = 0; l < levels; l++) {
        const row = shown.filter(n => n.level === l)
        const deep = levels === 1 ? 0 : l / (levels - 1)
        const radius = 2.05 - deep * .95, y = .86 + deep * .82
        row.forEach((n, i) => {
          const two = row.length > 5 ? i % 2 : 0
          const spread = Math.min(1.15, .30 * row.length * (1 + deep * .5))
          const a = row.length === 1 ? 0 : (i / (row.length - 1) - .5) * 2 * spread
          spot.set(n.id, new T.Vector3(Math.sin(a) * radius, y + two * .44, -1.05 + Math.cos(a) * radius))
        })
      }
      const tubes: { g: T.BufferGeometry; hue: string; go: number }[] = []
      const root = new T.Vector3(0, .10, .9), top = goal.position
      ;((goal.material as T.ShaderMaterial).uniforms.on as { value: number }).value = shown.length ? .6 : .08
      const link = (a: T.Vector3, b: T.Vector3, hue: string, go: number) => {
        const mid = a.clone().lerp(b, .5).add(new T.Vector3(0, .10, .05))
        tubes.push({ g: new T.TubeGeometry(new T.QuadraticBezierCurve3(a, mid, b), 26, .009, 6), hue, go })
      }
      for (const n of shown) {
        const p = spot.get(n.id)!
        const go = n.state === 'running' ? 1 : 0
        const hue = STATE[n.state] ?? DIM
        const from = n.parents.map(q => spot.get(q)).filter((q): q is T.Vector3 => Boolean(q))
        if (from.length) for (const q of from) link(q, p, hue, go)
        else link(root, p, hue, go)
        if (!shown.some(o => o.parents.includes(n.id))) link(p, top, n.state === 'delivered' ? MINT : '#2C4258', 0)
      }
      streams.geometry.dispose()
      streams.geometry = kit.own.keep(joinTubes(tubes))
      streams.visible = tubes.length > 0
      shown.forEach((n, i) => {
        const p = spot.get(n.id)!
        cards.move(i, p.x, p.y, p.z)
        const hue = STATE[n.state] ?? DIM
        cards.set(i, `${n.id}|${n.title}|${n.state}|${n.agent}`, (c, w, h) => {
          plate(c, w, h, hue, .88)
          c.fillStyle = hue
          c.beginPath(); c.roundRect(4, 4, w - 8, 12, 6); c.fill()
          c.textAlign = 'left'
          c.fillStyle = '#F2F8FF'
          c.font = sans(600, 46)
          const words = n.title || 'untitled'
          c.fillText(words.length > 19 ? `${words.slice(0, 18)}…` : words, 26, 78, w - 50)
          c.fillStyle = cast[n.agent as Queue]?.accent ?? '#B4C8DA'
          c.font = sans(600, 38)
          c.fillText(agentName(n.agent), 26, 134, w - 50)
          c.fillStyle = hue
          c.font = code(600, 34)
          c.fillText(n.state, 26, 186)
        })
      })
      for (let i = shown.length; i < MAX_CARDS; i++) { cards.move(i, 0, -9, 0); cards.set(i, '', null) }
      const done = all.filter(n => n.state === 'delivered').length, busy = all.filter(n => n.state === 'running').length
      on.value = busy ? 1 : all.length ? .5 : .18
      head.set(0, sig, (c, w, h) => {
        plate(c, w, h, CYAN)
        eyebrow(c, 'ORCHESTRATION', w / 2, 62, CYAN, 36)
        c.fillStyle = '#F2F8FF'
        c.font = sans(600, 72)
        c.fillText(run ? `${done} of ${all.length} delivered` : all.length ? `Draft, ${all.length} subtasks` : 'No plan', w / 2, 144, w - 40)
        c.fillStyle = '#B4C8DA'
        c.font = sans(500, 46)
        c.fillText(run ? `${agentName(run.orchestrator)} · ${busy} running` : all.length ? `${levels} ${levels === 1 ? 'wave' : 'waves'} · ${draft?.goal ?? ''}` : 'write a goal to start', w / 2, 208, w - 40)
      })
    },
    dispose: kit.own.dispose,
  }
}

function joinTubes(list: { g: T.BufferGeometry; hue: string; go: number }[]): T.BufferGeometry {
  const position: number[] = [], uv: number[] = [], hue: number[] = [], go: number[] = [], index: number[] = []
  const color = new T.Color()
  let base = 0
  for (const t of list) {
    const n = t.g.getAttribute('position').count
    position.push(...t.g.getAttribute('position').array)
    uv.push(...t.g.getAttribute('uv').array)
    color.set(t.hue)
    for (let i = 0; i < n; i++) { hue.push(color.r, color.g, color.b); go.push(t.go) }
    index.push(...Array.from(t.g.index!.array, v => v + base))
    base += n
    t.g.dispose()
  }
  const out = new T.BufferGeometry()
  out.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  out.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  out.setAttribute('hue', new T.Float32BufferAttribute(hue, 3))
  out.setAttribute('go', new T.Float32BufferAttribute(go, 1))
  out.setIndex(index)
  return out
}

// --- The long table ----------------------------------------------------------------------

/** One table for everybody: an edge of light per desk, the agent, the expert it works as and its task on a plate in front. */
export function createLongTable(parent: T.Group, shared: MachineMaterials) {
  const [x0, , z0] = consoleCenter
  const kit = livingKit(parent, 'caos-long-table', [0, 0, 0])
  kit.body([
    { size: [6.0, .06, 1.66], at: [x0, deskTop - .03, z0] }, { size: [5.5, .03, 1.3], at: [x0, deskTop - .11, z0] },
    { size: [.40, deskTop - .12, 1.0], at: [x0 - 2.1, (deskTop - .12) / 2, z0], radius: .08 }, { size: [.40, deskTop - .12, 1.0], at: [x0 + 2.1, (deskTop - .12) / 2, z0], radius: .08 },
    ...queues.flatMap(q => {
      const { desk: [x, z], side } = cast[q]
      const [kx, ky, kz] = keyboardAt(q)
      const lead = q === 'person'
      const mx = x + (side === -1 ? -.28 : .23), mz = z + side * (lead ? -.20 : .22)
      return lead ? [] : [
        { size: [.40, .012, .14] as [number, number, number], at: [kx, ky - .026, kz] as [number, number, number] },
        { size: [.44, .256, .012] as [number, number, number], at: [mx, deskTop + .196, mz + side * .016] as [number, number, number] },
        { size: [.03, .10, .03] as [number, number, number], at: [mx, deskTop + .045, mz] as [number, number, number] },
      ]
    }),
  ], shared.obsidianMat).layers.enable(1)
  const desks = queues.filter(q => q !== 'person')
  const seams = kit.instances(new T.BoxGeometry(1.55, .010, .012), new T.MeshBasicMaterial({ toneMapped: false }), desks.length)
  const spine = kit.shine(new T.BoxGeometry(5.6, .006, .05), kit.light({ on: { value: 0 } }, `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    `uniform float clock; uniform float on; varying vec2 vUv; void main() { float p = pow(fract(vUv.x * 4. - clock * .4), 6.); gl_FragColor = vec4(vec3(.25, .8, 1.) * (.22 + on * 1.6 * p), 1.); }`))
  spine.position.set(x0, deskTop + .004, z0)
  const dummy = new T.Object3D()
  desks.forEach((q, i) => {
    const { desk: [x, z], side } = cast[q]
    dummy.position.set(x, deskTop + .002, z + side * .826)
    dummy.updateMatrix()
    seams.setMatrixAt(i, dummy.matrix)
  })
  const plates = kit.labels(desks.map(q => {
    const { desk: [x, z], side } = cast[q]
    return { at: [x + (side < 0 ? -.30 : .30), deskTop + (side < 0 ? .60 : .26), z + side * .10] as [number, number, number], width: .62, ratio: .36, min: .022, near: 14 }
  }), 512)
  const tint = new T.Color()
  return {
    update(elapsed: number, poses: Record<Queue, Pose>, active: readonly Queue[], tasks: readonly Task[], runningIds: ReadonlySet<number>, reducedMotion: boolean) {
      kit.clock.value = reducedMotion ? 2 : elapsed
      ;((spine.material as T.ShaderMaterial).uniforms.on as { value: number }).value = active.some(q => isWorking(poses[q])) ? 1 : 0
      desks.forEach((q, i) => {
        const pose = poses[q]
        const here = active.includes(q)
        const needs = here && pose === 'attention'
        tint.set(needs ? NEEDS : cast[q].accent)
        if (!here || pose === 'absent') tint.set('#1B2838')
        else tint.multiplyScalar(isWorking(pose) ? (reducedMotion ? 1.6 : 1.4 + .4 * Math.sin(elapsed * 2.6 + i)) : needs ? 1.4 : .55)
        seams.setColorAt(i, tint)
        const mine = tasks.filter(t => (t.agent ?? t.queue) === q)
        const now = mine.find(t => runningIds.has(t.id))
        const next = mine.filter(t => t.status === 'pending').length
        const skill = now?.skill ?? null
        plates.set(i, here ? `${cast[q].name}|${now?.id}|${skill}|${next}|${needs}` : '', here ? (c, w, h) => {
          plate(c, w, h, needs ? NEEDS : cast[q].accent, .84)
          c.textAlign = 'left'
          c.fillStyle = '#F2F8FF'
          c.font = sans(600, 58)
          c.fillText(cast[q].name, 28, 76, w - 60)
          c.fillStyle = needs ? NEEDS : now ? CYAN : '#B4C8DA'
          c.font = sans(500, 42)
          c.fillText(needs ? 'needs you' : now ? `#${now.id}${skill ? ` as ${skill}` : ''}` : next ? `${next} queued` : 'free', 28, 140, w - 50)
        } : null)
      })
      seams.instanceColor!.needsUpdate = true
    },
    dispose: kit.own.dispose,
  }
}
