import * as T from 'three'
import type { Task } from '../api'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeBakedGeometries } from './Batch'
import { cast, queues, type Pose, type Queue } from './Cast'
import { agentName, isWorking, titleOf } from './labData'
import { consoleCenter } from './LabLayout'
import { BLUE, CYAN, DIM, MINT, NEEDS, RED, eyebrow, livingKit, noise, plate, reseed, sans } from './Living'
import { TOOL } from './names'
import { part, type MachineMaterials } from './Machines'
import type { TreeNode } from './MachinesRun'
import { routeSpots, stateWord, type Route } from './route'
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

/** A seat and a back in one bent shell, on a stem and a disc. */
function chairShell(): T.BufferGeometry {
  const curve = new T.CatmullRomCurve3([[-.24, .425], [-.12, .412], [.06, .405], [.18, .425], [.245, .50], [.275, .62], [.300, .76], [.318, .90]].map(([z, y]) => new T.Vector3(0, y, z)))
  const U = 26, V = 12, position: number[] = [], uv: number[] = [], index: number[] = []
  for (let i = 0; i <= U; i++) {
    const u = i / U, p = curve.getPoint(u), n = curve.getTangent(u)
    const half = .262 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u * 2 - 1), 7)), .5) * (1 - .14 * u)
    for (let j = 0; j <= V; j++) {
      const v = j / V * 2 - 1, wrap = v * v * (.035 + .045 * Math.sin(u * Math.PI))
      position.push(v * half, p.y + wrap * n.z, p.z - wrap * n.y)
      uv.push(j / V, u)
    }
  }
  for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) { const a = i * (V + 1) + j; index.push(a, a + V + 1, a + 1, a + 1, a + V + 1, a + V + 2) }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}
/** A leg like a blade: wide under the top, narrow on the floor. */
function blade(): T.BufferGeometry {
  const shape = new T.Shape()
  shape.moveTo(-.86, 0)
  shape.quadraticCurveTo(-.46, -.20, -.40, -.60)
  shape.lineTo(.40, -.60)
  shape.quadraticCurveTo(.46, -.20, .86, 0)
  return new T.ExtrudeGeometry(shape, { depth: .05, bevelEnabled: true, bevelSize: .012, bevelThickness: .012, bevelSegments: 2, curveSegments: 14 }).rotateY(Math.PI / 2)
}

export const TABLE = { length: 7.3, depth: 2.42, well: .56 } as const

/** One table for everybody: the same desk six times around a well of light. Each desk has its channel to the well. */
export function createLongTable(parent: T.Group, shared: MachineMaterials) {
  const [x0, , z0] = consoleCenter
  const kit = livingKit(parent, 'caos-long-table', [x0, 0, z0])
  const desks = queues.filter(q => q !== 'person')
  // The same chair for the seven of them
  const chairsAt = queues.map(q => {
    const { desk: [x, z], side } = cast[q]
    return [x - x0, z - z0 + side * (q === 'person' ? .66 : .975), side] as const
  })
  const top = kit.add(mergeBakedGeometries([
    slab(TABLE.length, TABLE.depth, .042, deskTop, TABLE.well),
    slab(TABLE.length - .16, TABLE.depth - .16, .030, deskTop - .050, TABLE.well - .03),
  ]), kit.own.keep(new T.MeshStandardMaterial({ color: '#C6CACC', roughness: .46, metalness: .04 })), true)
  top.layers.enable(1)
  // Black glass along the middle, where the channels run, under a line of metal
  kit.add(mergeBakedGeometries([slab(TABLE.length - 1.5, 1.34, .012, deskTop + .004, TABLE.well)]), kit.own.keep(new T.MeshStandardMaterial({ color: '#070A0F', roughness: .10, metalness: .30 })))
  // Brushed metal: the rim, the well, the blades and the feet
  kit.add(mergeBakedGeometries([
    part(outline(TABLE.length + .006, TABLE.depth + .006, .016), [0, deskTop - .020, 0]),
    part(outline(TABLE.length - 1.49, 1.35, .006), [0, deskTop + .003, 0]),
    part(new T.TorusGeometry(TABLE.well + .012, .018, 8, 80).rotateX(Math.PI / 2), [0, deskTop - .002, 0]),
    part(new T.CylinderGeometry(TABLE.well + .012, TABLE.well - .10, .16, 64, 1, true), [0, deskTop - .08, 0]),
    ...[-2.55, -1.15, 1.15, 2.55].map(x => part(blade(), [x - .025, deskTop - .085, 0])),
    part(new RoundedBoxGeometry(5.4, .05, .10, 2, .02), [0, deskTop - .16, 0]),
    ...[-2.55, -1.15, 1.15, 2.55].map(x => part(new RoundedBoxGeometry(.16, .022, .96, 2, .01), [x, .012, 0])),
    ...chairsAt.flatMap(([cx, cz]) => [
      part(new T.CylinderGeometry(.026, .026, .34, 12), [cx, .24, cz]),
      part(new T.CylinderGeometry(.235, .255, .020, 36), [cx, .020, cz]),
      part(new T.CylinderGeometry(.10, .06, .05, 18), [cx, .385, cz]),
    ]),
  ]), kit.own.keep(new T.MeshStandardMaterial({ color: '#4A515A', roughness: .30, metalness: .80 })), true)
  kit.add(mergeBakedGeometries(chairsAt.map(([cx, cz, side]) => part(chairShell(), [cx, 0, cz], [0, side > 0 ? 0 : Math.PI, 0]))),
    kit.own.keep(new T.MeshStandardMaterial({ color: '#262B32', roughness: .58, metalness: .08, side: T.DoubleSide })), true)
  // The light under the top, resting on the floor
  const halo = kit.shine(new T.PlaneGeometry(TABLE.length + 2.6, TABLE.depth + 2.6).rotateX(-Math.PI / 2), kit.light({}, `
    varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    varying vec2 vP;
    void main() { float s = ${((TABLE.length - TABLE.depth) / 2).toFixed(2)}; float d = length(vec2(max(0., abs(vP.x) - s), vP.y)); gl_FragColor = vec4(vec3(.80, .86, .92) * .13 * exp(-pow(d / 1.16, 3.)) , 1.); }`), 1)
  halo.position.y = .014
  const things = desks.flatMap(q => {
    const { desk: [x, z], side } = cast[q]
    const [kx, ky, kz] = keyboardAt(q)
    const mx = x + (side === -1 ? -.28 : .23), mz = z + side * .22
    return [
      { size: [.40, .012, .14] as [number, number, number], at: [kx - x0, ky - .026, kz - z0] as [number, number, number] },
      { size: [.44, .256, .012] as [number, number, number], at: [mx - x0, deskTop + .196, mz - z0 + side * .016] as [number, number, number] },
      { size: [.03, .10, .03] as [number, number, number], at: [mx - x0, deskTop + .045, mz - z0] as [number, number, number] },
      { size: [1.16, .008, .42] as [number, number, number], at: [x - x0, deskTop + .004, z - z0 + side * .56] as [number, number, number], radius: .004 },
    ]
  })
  kit.body(things.filter((_, i) => i % 4 !== 3), shared.obsidianMat)
  kit.body(things.filter((_, i) => i % 4 === 3), kit.own.keep(new T.MeshStandardMaterial({ color: '#4E555C', roughness: .78 })))
  kit.edges([
    { geometry: new T.TorusGeometry(TABLE.well - .05, .005, 6, 80).rotateX(Math.PI / 2), color: '#DFF4FF', at: [0, deskTop - .06, 0] },
  ], 1.15)
  // The edge of the table: it breathes when nobody works and the light goes round when somebody does
  const work = { value: 0 }
  const rim = kit.shine(outline(TABLE.length + .04, TABLE.depth + .04, .010), kit.light({ work }, `
    varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    uniform float clock; uniform float work; varying vec2 vUv;
    void main() {
      float a = pow(fract(vUv.x * 2. - clock * .16), 9.);
      gl_FragColor = vec4(mix(vec3(.50, .62, .74) * (.34 + .08 * sin(clock * .9)), vec3(.30, .84, 1.) * (.45 + 2.1 * a), work), 1.);
    }`), 2)
  rim.position.y = deskTop - .055
  const bracket = new T.BoxGeometry(.36, .005, .012)
  const seams = kit.instances(bracket, new T.MeshBasicMaterial({ toneMapped: false }), desks.length)
  const dummy = new T.Object3D()
  desks.forEach((q, i) => {
    const { desk: [x, z], side } = cast[q]
    dummy.position.set(x - x0, deskTop + .012, z - z0 + side * .815)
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
    void main() { float e = 1. - abs(vUv.y - .5) * 2.; float p = pow(fract(vA * .9 - clock * .55), 7.); gl_FragColor = vec4(mix(vec3(.40, .47, .54), vC, vL) * e * (.10 + vL * (.35 + 2.4 * p)), 1.); }`), 2)
  channels.position.y = deskTop + .010
  const plates = kit.labels(desks.map(q => {
    const { desk: [x, z], side } = cast[q]
    return { at: [x - x0 + (side < 0 ? -.28 : .23), deskTop + .56, z - z0 + side * .22] as [number, number, number], width: .74, ratio: .44, min: .024, near: 16 }
  }), 560)
  const tint = new T.Color()
  return {
    update(elapsed: number, poses: Record<Queue, Pose>, active: readonly Queue[], tasks: readonly Task[], runningIds: ReadonlySet<number>, reducedMotion: boolean) {
      kit.clock.value = reducedMotion ? 2 : elapsed
      work.value += ((desks.some(q => active.includes(q) && isWorking(poses[q])) ? 1 : 0) - work.value) * (reducedMotion ? 1 : .05)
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
        const first = mine.filter(t => t.status === 'pending').sort((p, q2) => (p.position ?? p.id) - (q2.position ?? q2.id))[0]
        const what = now ?? first ?? null
        const line = needs ? 'needs you' : now ? (now.skill ? `working as ${now.skill}` : 'working') : next ? `${next} in its queue` : 'free'
        plates.set(i, here ? `${cast[q].name}|${what?.id}|${what?.title}|${line}` : '', here ? (c, w, h) => {
          plate(c, w, h, needs ? NEEDS : cast[q].accent, .90)
          c.textAlign = 'left'
          c.fillStyle = '#F2F8FF'
          c.font = sans(600, 58)
          c.fillText(cast[q].name, 28, 72, w - 60)
          c.fillStyle = needs ? NEEDS : now ? CYAN : '#B4C8DA'
          c.font = sans(500, 40)
          c.fillText(line, 28, 128, w - 50)
          if (what) { c.fillStyle = '#DCE8F3'; c.fillText(titleOf(what, 30), 28, 192, w - 50) }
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

// --- The route: goal, steps, result --------------------------------------------------------

const MAX_NODES = 16
const STATE: Record<string, string> = { delivered: MINT, running: CYAN, failed: RED, empty: '#FF9B8F', cancelled: '#8A6A74', draft: BLUE, example: '#6F8AA3', queued: '#7E98B4' }
const GLOBE = { r: .46, y: 1.22 }
const LINE_Y = 2.46
const GOAL_X = -3.55, RESULT_X = 3.55

/** Reads from left to right over the table: what is wanted, who does each part and what it waits for, and what came out. The globe in the well fills as parts arrive. */
export function createRoute(parent: T.Group) {
  reseed(61)
  const kit = livingKit(parent, 'caos-plan-route', [consoleCenter[0], 0, consoleCenter[2]])
  const on = { value: 0 }, level = { value: 0 }, tone = { value: new T.Color(CYAN) }
  const sphere = kit.shine(new T.SphereGeometry(GLOBE.r, 48, 32), kit.light({ on, level, tone }, `
    varying vec3 vP; varying vec3 vN; varying vec3 vV;
    void main() { vP = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`, `
    uniform float clock; uniform float on; uniform float level; uniform vec3 tone; varying vec3 vP; varying vec3 vN; varying vec3 vV;
    float line(float v, float w) { float d = abs(fract(v) - .5); return 1. - smoothstep(0., w * fwidth(v), .5 - d); }
    void main() {
      float lat = asin(clamp(vP.y, -1., 1.)), lon = atan(vP.x, vP.z) + clock * .15 * on;
      float rim = pow(max(0., 1. - abs(dot(normalize(vN), normalize(vV)))), 2.4);
      float g = max(line(lat / .3927, 1.2), line(lon / .3927, 1.2) * step(abs(lat), 1.3));
      float top = level * 2. - 1., full = smoothstep(top + .03, top - .03, vP.y) * step(.001, level);
      float edge = exp(-pow((vP.y - top) * 26., 2.)) * step(.001, level) * step(level, .999);
      gl_FragColor = vec4(tone * (rim * .55 + g * .10 + full * .15 + edge * 1.4), 1.);
    }`), 2)
  sphere.position.y = GLOBE.y
  kit.beam(TABLE.well - .16, GLOBE.r, .40, [0, deskTop + .16, 0], CYAN, .5)
  kit.cloud(160, () => ({ p: [0, deskTop, 0], q: [noise(), noise() * 6.283, noise(), .4 + noise() * .6], s: .3 + noise() * .4, c: new T.Color(CYAN) }), `
    float u = fract(q.x + t * .16 * q.w); float w = .40 * sqrt(q.z); p.x += cos(q.y + u * 2.) * w; p.z += sin(q.y + u * 2.) * w; p.y += u * .5; al = .7 * on * (1. - u) * smoothstep(0., .08, u);`, 7, { on }, 'uniform float on;')
  const streams = kit.shine(new T.BufferGeometry(), kit.light({}, `
    attribute vec3 hue; attribute float go; varying vec3 vH; varying float vG; varying vec2 vUv;
    void main() { vUv = uv; vH = hue; vG = go; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    uniform float clock; varying vec3 vH; varying float vG; varying vec2 vUv;
    void main() { float p = pow(fract(vUv.x * 1.4 - clock * .55), 8.); gl_FragColor = vec4(vH * (.42 + vG * (.35 + 2.4 * p)), 1.); }`), 5)
  streams.visible = false
  const cards = kit.labels(Array.from({ length: MAX_NODES }, () => ({ at: [0, -9, 0] as [number, number, number], width: 1.16, ratio: .40, min: .060, shy: 6 })), 560)
  const ends = kit.labels([GOAL_X, RESULT_X].map(x => ({ at: [x, LINE_Y, 0] as [number, number, number], width: 1.5, ratio: .56, min: .078, shy: 6 })), 704)
  const head = kit.labels([{ at: [GOAL_X, LINE_Y + .80, 0], width: 1.5, ratio: .30, min: .052, cut: .34, far: 15, shy: 6 }], 896)
  const hitMesh = kit.hit('caos-plan-whiteboard-hit', [8.6, 2.6, .6], [0, LINE_Y, 0])
  const globeHit = kit.hit('caos-plan-globe-hit', [.95, .95, .95], [0, GLOBE.y, 0])
  let signature: string | null = null
  let shown: TreeNode[] = []
  let spots = new Map<string, [number, number]>()
  const born = new Map<string, number>()
  const wrap = (c: CanvasRenderingContext2D, text: string, max: number, lines: number) => {
    const out: string[] = []
    let now = ''
    for (const word of text.split(' ')) {
      if (c.measureText(`${now} ${word}`).width > max && now) { out.push(now); now = word } else now = now ? `${now} ${word}` : word
      if (out.length === lines) break
    }
    if (out.length < lines && now) out.push(now)
    else if (out.length === lines) out[lines - 1] = `${out[lines - 1].replace(/.{1,2}$/, '')}…`
    return out
  }
  const node = new T.Vector3()
  return {
    hitMesh, globeHit,
    /** The part nearest to a point of the screen, in pixels, or null. */
    pick(camera: T.Camera, px: number, py: number, width: number, height: number): string | null {
      let best: string | null = null, near = 95
      for (const n of shown) {
        const p = spots.get(n.id)
        if (!p || n.state === 'example') continue
        node.set(consoleCenter[0] + p[0], LINE_Y + p[1], consoleCenter[2]).project(camera)
        const d = Math.hypot(((node.x + 1) / 2 * width - px) / 1.6, (1 - node.y) / 2 * height - py)
        if (node.z < 1 && d < near) { near = d; best = n.id }
      }
      return near < 46 ? best : null
    },
    update(elapsed: number, route: Route, unread: boolean, reducedMotion: boolean) {
      kit.clock.value = reducedMotion ? 4 : elapsed
      const sig = JSON.stringify([route, unread])
      level.value += ((route.nodes.length && route.kind !== 'example' ? route.done / route.nodes.length : 0) - level.value) * (reducedMotion ? 1 : .06)
      if (sig !== signature) {
        const first = signature === null
        signature = sig
        shown = route.nodes.slice(0, MAX_NODES)
        spots = routeSpots(shown)
        on.value = route.busy ? 1 : 0
        tone.value.set(route.failed || (route.kind === 'finished' && !route.done) ? RED : route.kind === 'finished' ? MINT : CYAN)
        for (const id of [...born.keys()]) if (!spots.has(id)) born.delete(id)
        shown.forEach((n, i) => { if (!born.has(n.id)) born.set(n.id, first || reducedMotion ? -99 : elapsed + i * .12) })
        const ghost = route.kind === 'example'
        const tubes: { g: T.BufferGeometry; hue: string; go: number }[] = []
        const at = (id: string) => { const p = spots.get(id)!; return new T.Vector3(p[0], LINE_Y + p[1], 0) }
        const join = (a: T.Vector3, b: T.Vector3, hue: string, go: number, w = .010) => {
          const mid = (a.x + b.x) / 2
          tubes.push({ g: new T.TubeGeometry(new T.CubicBezierCurve3(a, new T.Vector3(mid, a.y, a.z), new T.Vector3(mid, b.y, b.z), b), 26, w, 5), hue, go })
        }
        const goal = new T.Vector3(GOAL_X + .62, LINE_Y, 0), result = new T.Vector3(RESULT_X - .62, LINE_Y, 0)
        for (const n of shown) {
          const hue = ghost ? '#3C5468' : STATE[n.state] ?? DIM, go = n.state === 'running' ? 1 : 0, p = at(n.id)
          const ups = n.parents.filter(q => spots.has(q))
          if (ups.length) for (const q of ups) join(at(q).add(new T.Vector3(.50, 0, 0)), p.clone().add(new T.Vector3(-.50, 0, 0)), hue, go)
          else join(goal, p.clone().add(new T.Vector3(-.50, 0, 0)), hue, go)
          if (!shown.some(o => o.parents.includes(n.id))) join(p.clone().add(new T.Vector3(.50, 0, 0)), result, ghost ? '#3C5468' : n.state === 'delivered' ? MINT : '#2C4258', 0)
          // Down to the desk of whoever is working on it
          if (go && n.agent in cast) {
            const { desk: [x, z], side } = cast[n.agent as Queue]
            tubes.push({ g: new T.TubeGeometry(new T.QuadraticBezierCurve3(p.clone().add(new T.Vector3(0, -.20, 0)), new T.Vector3(x - consoleCenter[0], 1.6, (z - consoleCenter[2] + side * .3) * .8), new T.Vector3(x - consoleCenter[0], 1.02, z - consoleCenter[2] + side * .24)), 22, .006, 5), hue: cast[n.agent as Queue].accent, go: 1 })
          }
        }
        streams.geometry.dispose()
        streams.geometry = kit.own.keep(joinTubes(tubes))
        streams.visible = tubes.length > 0
        shown.forEach((n, i) => {
          const hue = STATE[n.state] ?? DIM
          cards.set(i, `${n.id}|${n.title}|${n.state}|${n.agent}`, (c, w, h) => {
            c.globalAlpha = ghost ? .62 : 1
            plate(c, w, h, hue, .95)
            c.globalAlpha = ghost ? .62 : 1
            c.fillStyle = hue
            c.beginPath(); c.roundRect(4, 4, 14, h - 8, 7); c.fill()
            c.textAlign = 'left'
            c.fillStyle = '#F2F8FF'
            c.font = sans(600, 50)
            const title = wrap(c, n.title || 'untitled', w - 70, 2)
            title.forEach((l, k) => c.fillText(l, 42, 74 + k * 54))
            c.fillStyle = cast[n.agent as Queue]?.accent ?? '#B4C8DA'
            c.font = sans(600, 42)
            c.fillText(agentName(n.agent), 42, 196, w * .5)
            c.textAlign = 'right'
            c.fillStyle = hue
            c.fillText(stateWord(n.state), w - 30, 196)
            c.globalAlpha = 1
          })
        })
        for (let i = shown.length; i < MAX_NODES; i++) { cards.move(i, 0, -9, 0); cards.set(i, '', null) }
        const block = (i: number, name: string, hue: string, text: string, foot: string, dim = false) => ends.set(i, `${name}|${text}|${foot}|${hue}|${dim}`, (c, w, h) => {
          c.globalAlpha = dim ? .62 : 1
          plate(c, w, h, hue, .95)
          c.globalAlpha = dim ? .62 : 1
          eyebrow(c, name, w / 2, 74, hue, 38)
          c.fillStyle = '#F2F8FF'
          c.font = sans(600, 54)
          wrap(c, text, w - 70, 3).forEach((l, k) => c.fillText(l, w / 2, 148 + k * 60))
          c.fillStyle = '#B4C8DA'
          c.font = sans(500, 44)
          c.fillText(foot, w / 2, h - 36, w - 60)
          c.globalAlpha = 1
        })
        const all = route.nodes.length
        block(0, ghost ? 'EXAMPLE · GOAL' : 'GOAL', CYAN, unread ? 'not read' : route.goal || 'Write what you want', unread || !all ? '' : `led by ${agentName(route.leader)}`, ghost || !all)
        block(1, ghost ? 'EXAMPLE · RESULT' : 'RESULT', route.kind === 'finished' ? '#A78BFA' : MINT,
          unread ? '—' : ghost ? 'One answer to decide' : route.kind === 'finished' ? (route.done ? 'Ready: decide it' : 'No part arrived: close it') : route.kind === 'draft' ? 'Not launched yet' : route.kind === 'running' ? `${route.done} of ${all} ready` : 'Nothing yet',
          ghost ? 'yours will be here' : route.failed ? `${route.failed} did not arrive` : route.busy ? `${route.busy} working now` : '', ghost || !all)
        head.set(0, sig, (c, w, h) => {
          plate(c, w, h, CYAN, .90)
          eyebrow(c, TOOL.whiteboard.name.toUpperCase(), w / 2, 66, CYAN, 36)
          c.fillStyle = '#F2F8FF'
          c.font = sans(600, 74)
          c.fillText(unread ? '—' : route.kind === 'running' ? `${route.done} of ${all} ready` : route.kind === 'finished' ? (route.done ? 'Result waits for you' : 'No part arrived') : route.kind === 'draft' ? `Draft, ${all} ${all === 1 ? 'part' : 'parts'}` : 'No plan', w / 2, 152, w - 40)
          c.fillStyle = '#B4C8DA'
          c.font = sans(500, 46)
          c.fillText(unread ? 'not read' : all && !ghost ? 'goal, parts in order, result' : 'write a goal and an agent proposes the parts', w / 2, 220, w - 40)
        })
      }
      shown.forEach((n, i) => {
        const [x, y] = spots.get(n.id)!
        const u = Math.min(1, Math.max(0, (elapsed - (born.get(n.id) ?? -99)) / 1.2)), e = 1 - (1 - u) ** 3
        // It comes out of the globe and opens to its place
        cards.move(i, x * e, T.MathUtils.lerp(GLOBE.y, LINE_Y + y, e), .02)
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
