import * as T from 'three'
import type { OfficeOrchestration, OrchestrationPlan, Task } from '../api'
import { mergeBakedGeometries } from './Batch'
import { cast, queues, type Pose, type Queue } from './Cast'
import { agentName, isWorking, taskTitle } from './labData'
import { consoleCenter } from './LabLayout'
import { BLUE, CYAN, DIM, MINT, NEEDS, RED, code, eyebrow, livingKit, noise, plate, reseed, sans } from './Living'
import { TOOL } from './names'
import { part, type MachineMaterials } from './Machines'
import { treeNodes, type TreeNode } from './MachinesRun'
import { deskTop, keyboardAt } from './Typing'

// --- The table of the agents --------------------------------------------------------------

/** Two straight sides and two round ends. */
function stadium(length: number, depth: number): T.Shape {
  const r = depth / 2, x = length / 2 - r
  const shape = new T.Shape()
  shape.moveTo(-x, -r)
  shape.lineTo(x, -r)
  shape.absarc(x, 0, r, -Math.PI / 2, Math.PI / 2, false)
  shape.lineTo(-x, r)
  shape.absarc(-x, 0, r, Math.PI / 2, Math.PI * 1.5, false)
  return shape
}
const slab = (length: number, depth: number, height: number, top: number, hole = 0) => {
  const shape = stadium(length, depth)
  if (hole) shape.holes.push(new T.Path().absarc(0, 0, hole, 0, Math.PI * 2, true))
  const bevel = Math.min(.012, height * .3)
  return part(new T.ExtrudeGeometry(shape, { depth: height - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 28 }).rotateX(-Math.PI / 2), [0, top - height + bevel, 0])
}
const outline = (length: number, depth: number, width: number) => {
  const points = stadium(length, depth).getSpacedPoints(96).slice(0, -1).map(p => new T.Vector3(p.x, 0, p.y))
  return new T.TubeGeometry(new T.CatmullRomCurve3(points, true, 'catmullrom', .1), 192, width, 4, true)
}

export const TABLE = { length: 7.3, depth: 2.42, well: .56 } as const

/** One table for everybody: the same desk six times around a well of light. Each desk has its channel to the well. */
export function createLongTable(parent: T.Group, shared: MachineMaterials) {
  const [x0, , z0] = consoleCenter
  const kit = livingKit(parent, 'caos-long-table', [x0, 0, z0])
  const desks = queues.filter(q => q !== 'person')
  const top = kit.add(mergeBakedGeometries([
    slab(TABLE.length, TABLE.depth, .06, deskTop, TABLE.well),
    slab(TABLE.length - .7, TABLE.depth - .55, .045, deskTop - .085, TABLE.well - .04),
    slab(4.7, .86, deskTop - .14, deskTop - .13),
    slab(5.4, 1.5, .05, .05),
    part(new T.CylinderGeometry(TABLE.well + .06, TABLE.well - .04, .10, 64, 1, true), [0, deskTop - .04, 0]),
  ]), kit.own.keep(new T.MeshStandardMaterial({ color: '#3B4B61', roughness: .38, metalness: .45, emissive: '#0B1624', emissiveIntensity: .9 })), true)
  top.layers.enable(1)
  const things = desks.flatMap(q => {
    const { desk: [x, z], side } = cast[q]
    const [kx, ky, kz] = keyboardAt(q)
    const mx = x + (side === -1 ? -.28 : .23), mz = z + side * .22
    return [
      { size: [.40, .012, .14] as [number, number, number], at: [kx - x0, ky - .026, kz - z0] as [number, number, number] },
      { size: [.44, .256, .012] as [number, number, number], at: [mx - x0, deskTop + .196, mz - z0 + side * .016] as [number, number, number] },
      { size: [.03, .10, .03] as [number, number, number], at: [mx - x0, deskTop + .045, mz - z0] as [number, number, number] },
      { size: [1.62, .010, .50] as [number, number, number], at: [x - x0, deskTop + .004, z - z0 + side * .56] as [number, number, number], radius: .004 },
    ]
  })
  // The same chair for the seven of them
  const chairs = queues.flatMap(q => {
    const { desk: [x, z], side } = cast[q]
    const cx = x - x0, cz = z - z0 + side * (q === 'person' ? .66 : .975)
    return [
      { size: [.50, .070, .50] as [number, number, number], at: [cx, .42, cz] as [number, number, number], radius: .03 },
      { size: [.46, .50, .055] as [number, number, number], at: [cx, .72, cz + side * .25] as [number, number, number], turn: [side * .10, 0, 0] as [number, number, number], radius: .025 },
      { size: [.06, .34, .06] as [number, number, number], at: [cx, .24, cz] as [number, number, number] },
      { size: [.52, .030, .06] as [number, number, number], at: [cx, .05, cz] as [number, number, number] },
      { size: [.06, .030, .52] as [number, number, number], at: [cx, .05, cz] as [number, number, number] },
    ]
  })
  kit.body([...things, ...chairs], shared.obsidianMat)
  kit.edges([
    { geometry: outline(TABLE.length + .012, TABLE.depth + .012, .0065), color: CYAN, at: [0, deskTop - .014, 0] },
    { geometry: outline(5.42, 1.52, .005), color: CYAN, at: [0, .052, 0] },
    { geometry: outline(TABLE.length + 1.9, TABLE.depth + 3.1, .006), color: CYAN, at: [0, .012, 0] },
    { geometry: new T.TorusGeometry(TABLE.well, .008, 6, 80).rotateX(Math.PI / 2), color: '#DFF4FF', at: [0, deskTop + .004, 0] },
    { geometry: new T.TorusGeometry(TABLE.well - .09, .004, 6, 80).rotateX(Math.PI / 2), color: CYAN, at: [0, deskTop - .04, 0] },
    ...queues.map(q => {
      const { desk: [x, z], side } = cast[q]
      return { geometry: new T.BoxGeometry(.30, .006, .008), color: CYAN, at: [x - x0, .955, z - z0 + side * ((q === 'person' ? .66 : .975) + .30)] as [number, number, number] }
    }),
  ], 1.15)
  const bracket = mergeBakedGeometries([
    part(new T.BoxGeometry(1.62, .008, .012), [0, 0, 0]), part(new T.BoxGeometry(.012, .008, .22), [-.81, 0, -.11]), part(new T.BoxGeometry(.012, .008, .22), [.81, 0, -.11]),
  ])
  const seams = kit.instances(bracket, new T.MeshBasicMaterial({ toneMapped: false }), desks.length)
  const dummy = new T.Object3D()
  desks.forEach((q, i) => {
    const { desk: [x, z], side } = cast[q]
    dummy.position.set(x - x0, deskTop + .012, z - z0 + side * .80)
    dummy.rotation.set(0, side > 0 ? 0 : Math.PI, 0)
    dummy.updateMatrix()
    seams.setMatrixAt(i, dummy.matrix)
  })
  // A channel per desk, straight and then square into the well
  const strips: T.BufferGeometry[] = []
  desks.forEach((q, i) => {
    const { desk: [x, z], side } = cast[q]
    const dx = x - x0, zEdge = z - z0 + side * .28, lane = side * .16
    const legs: [number, number][] = Math.abs(dx) < .1
      ? [[dx, zEdge], [dx, side * TABLE.well]]
      : [[dx, zEdge], [dx, lane], [Math.sign(dx) * Math.sqrt(TABLE.well ** 2 - lane ** 2), lane]]
    let gone = 0
    for (let k = 1; k < legs.length; k++) {
      const [ax, az] = legs[k - 1], [bx, bz] = legs[k]
      const len = Math.hypot(bx - ax, bz - az)
      const g = new T.PlaneGeometry(len, .030, 1, 1).rotateX(-Math.PI / 2).rotateY(-Math.atan2(bz - az, bx - ax))
      g.translate((ax + bx) / 2, 0, (az + bz) / 2)
      const p = g.getAttribute('position'), along = new Float32Array(p.count)
      for (let v = 0; v < p.count; v++) along[v] = gone + Math.hypot(p.getX(v) - ax, p.getZ(v) - az)
      g.setAttribute('along', new T.BufferAttribute(along, 1))
      g.setAttribute('seat', new T.BufferAttribute(new Float32Array(p.count).fill(i), 1))
      strips.push(g)
      gone += len
    }
  })
  const level = { value: new Array<number>(desks.length).fill(0) }
  const hues = { value: desks.map(q => new T.Color(cast[q].accent)) }
  const channels = kit.shine(joinStrips(strips), kit.light({ level, hues }, `
    attribute float along; attribute float seat; uniform float level[${desks.length}]; uniform vec3 hues[${desks.length}]; varying float vA; varying float vL; varying vec3 vC; varying vec2 vUv;
    void main() { int k = int(seat + .5); vA = along; vL = level[k]; vC = hues[k]; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    uniform float clock; varying float vA; varying float vL; varying vec3 vC; varying vec2 vUv;
    void main() { float e = 1. - abs(vUv.y - .5) * 2.; float p = pow(fract(vA * .9 - clock * .55), 7.); gl_FragColor = vec4(mix(vec3(.18, .5, .68), vC, vL) * e * (.22 + vL * (.35 + 2.4 * p)), 1.); }`), 2)
  channels.position.y = deskTop + .006
  const plates = kit.labels(desks.map(q => {
    const { desk: [x, z], side } = cast[q]
    return { at: [x - x0 + (side < 0 ? -.28 : .23), deskTop + .56, z - z0 + side * .22] as [number, number, number], width: .62, ratio: .36, min: .022, near: 14 }
  }), 512)
  const tint = new T.Color()
  return {
    update(elapsed: number, poses: Record<Queue, Pose>, active: readonly Queue[], tasks: readonly Task[], runningIds: ReadonlySet<number>, reducedMotion: boolean) {
      kit.clock.value = reducedMotion ? 2 : elapsed
      desks.forEach((q, i) => {
        const pose = poses[q]
        const here = active.includes(q)
        const needs = here && pose === 'attention'
        level.value[i] = here && isWorking(pose) ? 1 : 0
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

function joinStrips(list: T.BufferGeometry[]): T.BufferGeometry {
  const names = ['position', 'uv', 'along', 'seat'] as const
  const out = new T.BufferGeometry()
  const index: number[] = []
  let base = 0
  for (const g of list) { index.push(...Array.from(g.index!.array, v => v + base)); base += g.getAttribute('position').count }
  for (const name of names) {
    const size = list[0].getAttribute(name).itemSize
    out.setAttribute(name, new T.Float32BufferAttribute(list.flatMap(g => Array.from(g.getAttribute(name).array)), size))
  }
  out.setIndex(index)
  list.forEach(g => g.dispose())
  return out
}

// --- The globe: what is being worked on, out of the well -------------------------------------

const MAX_NODES = 16
const STATE: Record<string, string> = { delivered: MINT, running: CYAN, failed: RED, draft: BLUE, queued: '#7E98B4' }
const R = 1.22
const CENTRE = 2.08

/** Without a plan the globe holds the loose tasks: what runs and what waits. */
export function globeNodes(runs: readonly OfficeOrchestration[], draft: OrchestrationPlan | null, tasks: readonly Task[], runningIds: ReadonlySet<number>): { nodes: TreeNode[]; plan: boolean } {
  const plan = treeNodes(runs, draft)
  if (plan.length) return { nodes: plan, plan: true }
  const loose = tasks.filter(t => t.queue !== 'person' && (runningIds.has(t.id) || t.status === 'pending'))
    .sort((a, b) => Number(runningIds.has(b.id)) - Number(runningIds.has(a.id)) || a.id - b.id)
  return { plan: false, nodes: loose.map(t => ({ id: `t${t.id}`, title: taskTitle(t.text, 60), agent: t.agent ?? t.queue, state: runningIds.has(t.id) ? 'running' : 'queued', level: runningIds.has(t.id) ? 1 : 0, parents: [] } as TreeNode)) }
}

/** A wave is a parallel of the globe: the first one south, what depends on it further north. */
export function globeSpots(nodes: readonly TreeNode[]): Map<string, [number, number, number]> {
  const levels = Math.max(1, ...nodes.map(n => n.level + 1))
  const out = new Map<string, [number, number, number]>()
  for (let l = 0; l < levels; l++) {
    const row = nodes.filter(n => n.level === l)
    const lat = levels === 1 ? .10 : -.62 + 1.24 * l / (levels - 1)
    row.forEach((n, i) => {
      const lon = (i + .5) / row.length * Math.PI * 2 + l * .7
      out.set(n.id, [Math.sin(lon) * Math.cos(lat) * R, Math.sin(lat) * R, Math.cos(lon) * Math.cos(lat) * R])
    })
  }
  return out
}

export function createOrchestration(parent: T.Group) {
  reseed(61)
  const kit = livingKit(parent, 'caos-plan-globe', [consoleCenter[0], 0, consoleCenter[2]])
  const on = { value: 0 }
  const sphere = kit.shine(new T.SphereGeometry(R, 64, 40), kit.light({ on }, `
    varying vec3 vP; varying vec3 vN; varying vec3 vV;
    void main() { vP = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`, `
    uniform float clock; uniform float on; varying vec3 vP; varying vec3 vN; varying vec3 vV;
    float line(float v, float w) { float d = abs(fract(v) - .5); return 1. - smoothstep(0., w * fwidth(v), .5 - d); }
    void main() {
      float lat = asin(clamp(vP.y, -1., 1.)), lon = atan(vP.x, vP.z) + clock * .05;
      float rim = pow(max(0., 1. - abs(dot(normalize(vN), normalize(vV)))), 3.);
      float g = max(line(lat / .2618, 1.3), line(lon / .2618, 1.3) * step(abs(lat), 1.31));
      float sweep = exp(-pow((fract(clock * .10) * 3.4 - 1.7 - vP.y) * 7., 2.));
      float front = gl_FrontFacing ? 1. : .35;
      gl_FragColor = vec4(vec3(.22, .74, 1.) * (rim * .30 + g * (.07 + .10 * on) * front + sweep * (.03 + .10 * on) * front), 1.);
    }`), 2)
  sphere.position.y = CENTRE
  kit.beam(TABLE.well - .12, .92, CENTRE - R * .72 - deskTop + .06, [0, (deskTop + CENTRE - R * .72) / 2, 0], CYAN, .55)
  kit.cloud(360, () => ({ p: [0, deskTop, 0], q: [noise(), noise() * 6.283, noise(), .4 + noise() * .6], s: .3 + noise() * .4, c: new T.Color(CYAN) }), `
    float u = fract(q.x + t * .16 * q.w); float w = mix(.40, .84, u) * sqrt(q.z); p.x += cos(q.y + u * 2.) * w; p.z += sin(q.y + u * 2.) * w; p.y += u * 1.05; al = (.25 + .55 * on) * (1. - u) * smoothstep(0., .08, u);`, 8, { on }, 'uniform float on;')
  const ball = new T.Group()
  ball.position.y = CENTRE
  kit.group.add(ball)
  const nodes = kit.instances(new T.OctahedronGeometry(.075, 0), new T.MeshBasicMaterial({ toneMapped: false }), MAX_NODES)
  ball.add(nodes)
  const links = kit.shine(new T.BufferGeometry(), kit.light({}, `
    attribute vec3 hue; attribute float go; varying vec3 vH; varying float vG; varying vec2 vUv;
    void main() { vUv = uv; vH = hue; vG = go; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    uniform float clock; varying vec3 vH; varying float vG; varying vec2 vUv;
    void main() { float p = pow(fract(vUv.x * 1.6 - clock * .55), 8.); gl_FragColor = vec4(vH * (.34 + vG * (.3 + 2.2 * p)), 1.); }`))
  links.visible = false
  ball.add(links)
  const cards = kit.labels(Array.from({ length: MAX_NODES }, () => ({ at: [0, -9, 0] as [number, number, number], width: .58, ratio: .46, min: .030 })), 448)
  const head = kit.labels([{ at: [0, CENTRE + R + .42, 0], width: 1.5, ratio: .30, min: .052 }], 896)
  const hitMesh = kit.hit('caos-plan-whiteboard-hit', [R * 1.9, R * 1.9, R * 1.9], [0, CENTRE, 0])
  const dummy = new T.Object3D(), tint = new T.Color(), q = new T.Vector3()
  const born = new Map<string, number>()
  let signature: string | null = null
  let shown: TreeNode[] = []
  let spots = new Map<string, [number, number, number]>()
  return {
    hitMesh,
    update(elapsed: number, runs: readonly OfficeOrchestration[], draft: OrchestrationPlan | null, tasks: readonly Task[], runningIds: ReadonlySet<number>, unread: boolean, reducedMotion: boolean) {
      const t = reducedMotion ? 4 : elapsed
      kit.clock.value = t
      const { nodes: all, plan } = globeNodes(runs, draft, tasks, runningIds)
      const run = runs[0]
      const sig = JSON.stringify([all, plan, unread, run?.phase, run?.orchestrator, draft?.goal])
      if (sig !== signature) {
        const first = signature === null
        signature = sig
        shown = all.slice(0, MAX_NODES)
        spots = globeSpots(shown)
        for (const id of [...born.keys()]) if (!spots.has(id)) born.delete(id)
        shown.forEach((n, i) => { if (!born.has(n.id)) born.set(n.id, first || reducedMotion ? -99 : elapsed + i * .14) })
        const tubes: { g: T.BufferGeometry; hue: string; go: number }[] = []
        for (const n of shown) for (const from of n.parents) {
          const a = spots.get(from), b = spots.get(n.id)
          if (!a || !b) continue
          const va = new T.Vector3(...a), vb = new T.Vector3(...b), points: T.Vector3[] = []
          for (let k = 0; k <= 20; k++) points.push(va.clone().lerp(vb, k / 20).normalize().multiplyScalar(R * 1.01))
          tubes.push({ g: new T.TubeGeometry(new T.CatmullRomCurve3(points), 30, .009, 6), hue: STATE[n.state] ?? DIM, go: n.state === 'running' ? 1 : 0 })
        }
        links.geometry.dispose()
        links.geometry = kit.own.keep(joinTubes(tubes))
        links.visible = tubes.length > 0
        shown.forEach((n, i) => {
          const hue = STATE[n.state] ?? DIM
          nodes.setColorAt(i, tint.set(hue).multiplyScalar(n.state === 'running' ? 2 : n.state === 'queued' ? .8 : 1.3))
          cards.set(i, `${n.id}|${n.title}|${n.state}|${n.agent}`, (c, w, h) => {
            plate(c, w, h, hue, .90)
            c.textAlign = 'left'
            c.fillStyle = '#F2F8FF'
            c.font = sans(600, 44)
            const words = n.title || 'untitled'
            c.fillText(words.length > 20 ? `${words.slice(0, 19)}…` : words, 26, 72, w - 50)
            c.fillStyle = cast[n.agent as Queue]?.accent ?? '#B4C8DA'
            c.font = sans(600, 38)
            c.fillText(agentName(n.agent), 26, 126, w - 50)
            c.fillStyle = hue
            c.font = code(600, 34)
            c.fillText(n.state, 26, 176)
          })
        })
        for (let i = shown.length; i < MAX_NODES; i++) { cards.move(i, 0, -9, 0); cards.set(i, '', null) }
        if (nodes.instanceColor) nodes.instanceColor.needsUpdate = true
        const done = all.filter(n => n.state === 'delivered').length, busy = all.filter(n => n.state === 'running').length
        on.value = busy ? 1 : all.length ? .5 : .12
        const waves = new Set(all.map(n => n.level)).size
        head.set(0, sig, (c, w, h) => {
          plate(c, w, h, CYAN, .86)
          eyebrow(c, TOOL.whiteboard.name.toUpperCase(), w / 2, 66, CYAN, 36)
          c.fillStyle = '#F2F8FF'
          c.font = sans(600, 74)
          c.fillText(unread ? '—' : run ? `${done} of ${all.length} delivered` : plan ? `Draft plan, ${all.length} tasks` : all.length ? `${busy} running · ${all.length - busy} queued` : 'Nothing in progress', w / 2, 152, w - 40)
          c.fillStyle = '#B4C8DA'
          c.font = sans(500, 46)
          c.fillText(unread ? 'not read' : run ? `led by ${agentName(run.orchestrator)} · ${busy} running` : plan ? `${waves} ${waves === 1 ? 'wave' : 'waves'} · ${draft?.goal ?? ''}` : all.length ? 'loose tasks, no plan' : 'give a task or write a plan', w / 2, 220, w - 40)
        })
      }
      ball.rotation.y = reducedMotion ? .3 : elapsed * .07
      const turn = ball.rotation.y, cos = Math.cos(turn), sin = Math.sin(turn)
      nodes.count = shown.length
      nodes.visible = shown.length > 0
      shown.forEach((n, i) => {
        const [x, y, z] = spots.get(n.id)!
        const u = Math.min(1, Math.max(0, (elapsed - (born.get(n.id) ?? -99)) / 1.6)), e = 1 - (1 - u) ** 3
        // It comes out of the well and opens to its place
        q.set(x * e, T.MathUtils.lerp(deskTop - CENTRE, y, e), z * e)
        dummy.position.copy(q)
        dummy.rotation.set(0, reducedMotion ? 0 : elapsed * (n.state === 'running' ? 2.4 : .4), 0)
        dummy.scale.setScalar((n.state === 'running' && !reducedMotion ? 1.15 + .2 * Math.sin(elapsed * 4 + i) : 1) * (.3 + .7 * e))
        dummy.updateMatrix()
        nodes.setMatrixAt(i, dummy.matrix)
        const out = 1.20
        // What is behind the globe keeps its light, not its card
        const depth = q.z * cos - q.x * sin
        cards.move(i, (q.x * cos + q.z * sin) * out, depth < -.15 ? -9 : CENTRE + q.y + .16, depth * out)
      })
      if (shown.length) nodes.instanceMatrix.needsUpdate = true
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
