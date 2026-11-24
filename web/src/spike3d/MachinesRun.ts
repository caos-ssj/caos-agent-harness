import * as T from 'three'
import type { Agent, OfficeOrchestration, OrchestrationPlan, Task } from '../api'
import { mergeBakedGeometries, type ColoredGeometryPart } from './Batch'
import { cast, queues, type Pose, type Queue } from './Cast'
import { consoleCenter } from './LabLayout'
import { LOCAL_AGENTS, agentName, isWorking } from './labData'
import { glassMaterial, lit, machineKit, mono, part, type MachineMaterials } from './Machines'
import { deskTop, keyboardAt } from './Typing'

const FLAT: [number, number, number] = [Math.PI / 2, 0, 0]
const oct = (top: number, bottom: number, h: number) => new T.CylinderGeometry(top, bottom, h, 8)

// --- Racks: modules hung from the ceiling, one per agent model ---------------------------

const MODULES = 6
const SLOTS = 8
const RACK_Z = -5.15
/** Hung at three heights so no module hides another from the overview. */
const HANG = [2.02, 2.52, 2.02, 2.52, 2.02, 2.52]
const rackX = (i: number) => -7.55 + i * .74

export interface RackModule { name: string; model: string; working: number; pending: number; needsYou: boolean }

/** The agents that reach a model outside this machine; local ones live in the local room. */
export function rackModules(agents: readonly Agent[], poses: Record<Queue, Pose>, tasks: readonly Task[] = [], stalled: ReadonlySet<number> = new Set()): RackModule[] {
  // Claimed long ago with nobody running it is not work
  const dead = (name: string) => tasks.filter(t => stalled.has(t.id) && t.agent === name).length
  return agents
    .filter(a => a.name !== 'person' && !LOCAL_AGENTS.has(a.name))
    .slice(0, MODULES)
    .map(a => ({
      name: agentName(a.name), model: a.model ?? a.provider ?? (a.test ? 'plain command' : 'model not set'),
      working: Math.max(0, a.working - dead(a.name)), pending: a.pending, needsYou: poses[a.name as Queue] === 'attention',
    }))
}

export function createHungRacks(parent: T.Group, shared: MachineMaterials) {
  const kit = machineKit(parent, 'caos-racks', [0, 0, RACK_Z])
  const dark = [part(new T.BoxGeometry(4.6, .07, .16), [-5.70, 4.40, 0])]
  const silver = [part(new T.BoxGeometry(4.6, .012, .17), [-5.70, 4.36, 0])]
  const light: ColoredGeometryPart[] = [lit(new T.BoxGeometry(4.4, .010, .05), '#5CE1E6', [-5.70, 4.348, 0])]
  for (let i = 0; i < MODULES; i++) {
    const x = rackX(i), y = HANG[i]
    dark.push(
      part(new T.CylinderGeometry(.34, .30, 1.02, 6), [x, y, 0], [0, Math.PI / 6, 0]),
      part(new T.CylinderGeometry(.20, .34, .16, 6), [x, y + .59, 0], [0, Math.PI / 6, 0]),
      part(new T.CylinderGeometry(.30, .16, .14, 6), [x, y - .58, 0], [0, Math.PI / 6, 0]),
      part(new T.CylinderGeometry(.018, .018, 4.38 - y - .62, 6), [x, (4.38 + y + .62) / 2, 0]),
    )
    silver.push(part(new T.CylinderGeometry(.345, .345, .014, 6), [x, y + .50, 0], [0, Math.PI / 6, 0]))
    light.push(lit(new T.TorusGeometry(.17, .010, 5, 6), '#BDF6FA', [x, y - .655, 0], [Math.PI / 2, 0, 0]))
  }
  kit.add(mergeBakedGeometries(dark), shared.obsidianMat, true)
  kit.add(mergeBakedGeometries(silver), shared.silverHighlight)
  kit.light(light)
  const slots = kit.instances(new T.BoxGeometry(.30, .034, .016), new T.MeshBasicMaterial({ toneMapped: false }), MODULES * SLOTS)
  // Light that falls from a module while its agent works
  const beamMaterial = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, forceSinglePass: true, toneMapped: false,
    vertexShader: `varying vec2 vUv; varying vec3 vC; void main() { vUv = uv; vC = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vC; void main() { gl_FragColor = vec4(vC, .20 * pow(vUv.y, 1.8)); }`,
  })
  const beams = kit.instances(new T.CylinderGeometry(.15, .46, 1, 24, 1, true), beamMaterial, MODULES)
  beams.renderOrder = 3
  const dummy = new T.Object3D()
  const tint = new T.Color()
  for (let i = 0; i < MODULES; i++) {
    for (let k = 0; k < SLOTS; k++) {
      dummy.position.set(rackX(i), HANG[i] - .36 + k * .098, .278)
      dummy.updateMatrix()
      slots.setMatrixAt(i * SLOTS + k, dummy.matrix)
    }
    const top = HANG[i] - .66
    dummy.position.set(rackX(i), top / 2, 0)
    dummy.scale.set(1, top, 1)
    dummy.updateMatrix()
    beams.setMatrixAt(i, dummy.matrix)
    dummy.scale.set(1, 1, 1)
  }

  // One texture for the six labels
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 384
  const ctx = canvas.getContext('2d')!
  const texture = kit.own.keep(new T.CanvasTexture(canvas))
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 8
  const labelGeometry = mergeBakedGeometries(Array.from({ length: MODULES }, (_, i) => {
    const plane = new T.PlaneGeometry(.64, .24)
    const uv = plane.getAttribute('uv')
    for (let v = 0; v < uv.count; v++) uv.setXY(v, (i % 2 + uv.getX(v)) / 2, 1 - (Math.floor(i / 2) + 1 - uv.getY(v)) / 3)
    return part(plane, [rackX(i), HANG[i] - .90, .16])
  }), )
  const labels = kit.add(labelGeometry, kit.own.keep(new T.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: .5, toneMapped: false })))
  labels.userData.dynamic = true
  let signature = ''
  return {
    update(elapsed: number, modules: readonly RackModule[], reducedMotion: boolean) {
      const sig = JSON.stringify(modules)
      if (sig !== signature) {
        signature = sig
        ctx.clearRect(0, 0, 1024, 384)
        for (let i = 0; i < MODULES; i++) {
          const m = modules[i]
          const x = (i % 2) * 512, y = Math.floor(i / 2) * 128
          const hue = m?.needsYou ? '#FFB000' : m?.working ? '#5CE1E6' : m ? '#5E7C92' : '#2A323D'
          if (m) { ctx.fillStyle = '#080B11'; ctx.fillRect(x, y, 512, 128) }
          ctx.fillStyle = hue
          if (m) ctx.fillRect(x, y, 512, 6)
          ctx.fillStyle = m ? '#EDEAE5' : '#59616E'
          ctx.font = mono(700, 52)
          if (m) ctx.fillText(m.name, x + 20, y + 58, 472)
          ctx.fillStyle = '#B8C4D0'
          ctx.font = mono(600, 34)
          if (m) ctx.fillText(m.working || m.pending ? `${m.working} run · ${m.pending} queued` : m.model, x + 20, y + 106, 472)
          for (let k = 0; k < SLOTS; k++) {
            const on = m ? k < m.working : false
            const waits = m ? k < m.working + m.pending : false
            slots.setColorAt(i * SLOTS + k, tint.set(on ? (m.needsYou ? '#FFB000' : '#BDF6FA') : waits ? '#3C7F93' : '#161C26'))
          }
        }
        slots.instanceColor!.needsUpdate = true
        texture.needsUpdate = true
      }
      for (let i = 0; i < MODULES; i++) {
        const m = modules[i]
        beams.setColorAt(i, tint.set(m?.needsYou ? '#FFB000' : '#5CE1E6').multiplyScalar(m?.working ? (reducedMotion ? .9 : .75 + .25 * Math.sin(elapsed * 2.4 + i)) : 0))
      }
      beams.instanceColor!.needsUpdate = true
      beams.visible = modules.some(m => m.working > 0)
    },
    dispose: kit.own.dispose,
  }
}

// --- Plan: holographic tree --------------------------------------------------------------

export interface TreeNode { id: string; title: string; agent: string; state: string; level: number; parents: string[] }

/** Level = longest chain of things it waits for. A running plan does not say its dependencies: one single level. */
export function treeNodes(runs: readonly OfficeOrchestration[], draft: OrchestrationPlan | null): TreeNode[] {
  const run = runs[0]
  if (run) return run.subtasks.map(s => ({ id: s.id, title: s.title, agent: s.agent, state: s.state, level: 0, parents: [] }))
  if (!draft) return []
  const byId = new Map(draft.subtasks.map(s => [s.id, s]))
  const depth = new Map<string, number>()
  const level = (id: string, seen: ReadonlySet<string> = new Set()): number => {
    const known = depth.get(id)
    if (known !== undefined) return known
    if (seen.has(id)) return 0
    const deps = (byId.get(id)?.depends_on ?? []).filter(d => byId.has(d))
    const value = deps.length ? 1 + Math.max(...deps.map(d => level(d, new Set([...seen, id])))) : 0
    depth.set(id, value)
    return value
  }
  return draft.subtasks.map(s => ({
    id: s.id, title: s.title, agent: s.agent, state: 'draft', level: Math.min(3, level(s.id)), parents: s.depends_on.filter(d => byId.has(d)),
  }))
}

const MAX_NODES = 24
const STATE_COLOR: Record<string, string> = { delivered: '#6EE7B7', running: '#5CE1E6', failed: '#F87171', draft: '#EBD3BB' }

export function createPlanTree(parent: T.Group, anchor: T.Vector3, shared: MachineMaterials) {
  const kit = machineKit(parent, 'caos-plan-whiteboard', anchor.toArray())
  kit.add(mergeBakedGeometries([
    part(oct(.62, .70, .10), [0, .05, 0]), part(oct(.46, .54, .10), [0, .15, 0]), part(oct(.22, .34, .30), [0, .35, 0]),
  ]), shared.obsidianMat, true)
  kit.add(new T.CylinderGeometry(.23, .23, .014, 32), shared.silverHighlight).position.y = .507
  kit.light([
    lit(new T.TorusGeometry(.58, .010, 5, 8), '#EBD3BB', [0, .104, 0], [Math.PI / 2, 0, Math.PI / 8]),
    lit(new T.TorusGeometry(.20, .009, 6, 36), '#F6E7D6', [0, .516, 0], FLAT),
  ])
  const turn = new T.Group()
  turn.userData.dynamic = true
  kit.group.add(turn)
  const lineMaterial = kit.own.keep(new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: .85, toneMapped: false }))
  const lines = new T.LineSegments(kit.own.keep(new T.BufferGeometry()), lineMaterial)
  lines.frustumCulled = false
  turn.add(lines)
  const nodes = kit.instances(new T.OctahedronGeometry(.105, 0), new T.MeshBasicMaterial({ toneMapped: false }), MAX_NODES)
  turn.add(nodes)
  const waves = kit.instances(new T.TorusGeometry(1, .012, 5, 56).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ color: '#EBD3BB', transparent: true, opacity: .5, toneMapped: false }), 4)
  const trunk = kit.add(new T.CylinderGeometry(.010, .022, .62, 10), kit.own.keep(new T.MeshBasicMaterial({ color: '#EBD3BB', toneMapped: false })))
  trunk.position.y = .82
  const plate = kit.plate([.86, .30], [Math.sin(.5) * .60, .30, Math.cos(.5) * .60], [-.62, .5, 0], 640)
  const hitMesh = kit.hit('caos-plan-whiteboard-hit', [1.5, 2.3, 1.5], [0, 1.15, 0])
  const dummy = new T.Object3D()
  const tint = new T.Color()
  let signature = ''
  let shown: TreeNode[] = []
  let place = new Map<string, T.Vector3>()
  return {
    hitMesh,
    update(elapsed: number, runs: readonly OfficeOrchestration[], draft: OrchestrationPlan | null, reducedMotion: boolean) {
      const all = treeNodes(runs, draft)
      const run = runs[0]
      const sig = JSON.stringify([all, run?.phase, run?.orchestrator, draft?.goal])
      if (sig !== signature) {
        signature = sig
        shown = all.slice(0, MAX_NODES)
        place = new Map()
        const levels = Math.max(1, ...shown.map(n => n.level + 1))
        for (let l = 0; l < levels; l++) {
          const row = shown.filter(n => n.level === l)
          row.forEach((n, i) => {
            const a = (i / Math.max(1, row.length)) * Math.PI * 2 + l * .7
            const r = .52 - .06 * l
            place.set(n.id, new T.Vector3(Math.cos(a) * r, 1.20 + l * .36, Math.sin(a) * r))
          })
        }
        const points: number[] = []
        const colors: number[] = []
        const root = new T.Vector3(0, 1.02, 0)
        for (const n of shown) {
          const end = place.get(n.id)!
          const from = n.parents.map(p => place.get(p)).filter((p): p is T.Vector3 => Boolean(p))
          tint.set(STATE_COLOR[n.state] ?? '#7E8CA0')
          for (const start of from.length ? from : [root]) {
            points.push(...start.toArray(), ...end.toArray())
            colors.push(...tint.toArray(), ...tint.toArray())
          }
        }
        lines.geometry.dispose()
        lines.geometry = new T.BufferGeometry()
        lines.geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
        lines.geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
        lines.visible = points.length > 0
        waves.count = shown.length ? levels : 0
        for (let l = 0; l < levels; l++) {
          const r = .52 - .06 * l
          dummy.position.set(0, 1.20 + l * .36, 0)
          dummy.rotation.set(0, 0, 0)
          dummy.scale.set(r, 1, r)
          dummy.updateMatrix()
          waves.setMatrixAt(l, dummy.matrix)
        }
        waves.instanceMatrix.needsUpdate = true
        nodes.count = shown.length
        nodes.visible = shown.length > 0
        shown.forEach((n, i) => nodes.setColorAt(i, tint.set(STATE_COLOR[n.state] ?? '#7E8CA0')))
        nodes.instanceColor!.needsUpdate = true
        const done = all.filter(n => n.state === 'delivered').length
        plate(sig, (c, w) => {
          c.fillStyle = '#EBD3BB'
          c.fillRect(0, 0, w, 7)
          c.fillStyle = '#EDEAE5'
          c.font = mono(700, 50)
          c.fillText(run ? `PLAN ${done}/${all.length}` : draft && all.length ? `DRAFT · ${all.length} tasks` : 'NO PLAN', 24, 78, 590)
          c.fillStyle = '#C9D3DE'
          c.font = mono(600, 34)
          c.fillText(run ? `${agentName(run.orchestrator)} ${run.phase}` : draft?.goal || 'Write one to start', 24, 132, 590)
          c.fillText(run ? `${all.filter(n => n.state === 'running').length} running` : draft && all.length ? `${new Set(all.map(n => n.level)).size} waves` : '', 24, 184, 590)
        })
      }
      const t = reducedMotion ? 0 : elapsed
      turn.rotation.y = t * .16
      shown.forEach((n, i) => {
        dummy.position.copy(place.get(n.id)!)
        dummy.rotation.set(0, t * (n.state === 'running' ? 2.2 : .5), 0)
        dummy.scale.setScalar(n.state === 'running' && !reducedMotion ? 1.15 + .2 * Math.sin(t * 4 + i) : 1)
        dummy.updateMatrix()
        nodes.setMatrixAt(i, dummy.matrix)
      })
      nodes.instanceMatrix.needsUpdate = true
    },
    dispose() { lines.geometry.dispose(); kit.own.dispose() },
  }
}

// --- Agent capsules ----------------------------------------------------------------------

/** One capsule per desk of the room: floor disc, floating desk and a glass shell whose seam is the agent's own light. */
export function createCapsules(parent: T.Group, shared: MachineMaterials) {
  const kit = machineKit(parent, 'caos-capsules', [0, 0, 0])
  const desks = queues.filter(q => q !== 'person')
  const SEAT = .92   // capsule centre, from the desk line towards the chair
  const R = .82

  const blade = new T.Shape()
  blade.absarc(0, 0, R - .06, Math.PI * 1.06, Math.PI * 1.94, false)
  blade.absarc(0, .02, .25, Math.PI * 1.94, Math.PI * 1.06, true)
  // Local frame: the chair side is +z, the desk side -z
  const bladeGeometry = new T.ExtrudeGeometry(blade, { depth: .036, bevelEnabled: true, bevelSize: .012, bevelThickness: .010, bevelSegments: 2, curveSegments: 32 }).rotateX(Math.PI / 2)
  const body = mergeBakedGeometries([
    part(new T.CylinderGeometry(R, R + .05, .05, 40), [0, .025, 0]),
    part(bladeGeometry, [0, deskTop - .006, 0]),
    part(new T.CylinderGeometry(.05, .13, deskTop - .10, 8), [0, (deskTop - .04) / 2 + .02, -.54]),
  ])
  // Keyboard and the thin arm that holds each screen, where the hands and eyes of the figure already go
  const work = queues.flatMap(q => {
    const { desk: [x, z], side } = cast[q]
    const lead = q === 'person'
    const mx = x + (side === -1 ? -.28 : .23), mz = z + side * (lead ? -.20 : .22)
    const [kx, ky, kz] = keyboardAt(q)
    return [
      part(new T.BoxGeometry(.40, .012, .14), [kx, ky - .026, kz]),
      part(new T.CylinderGeometry(.008, .014, .10, 8), [mx, deskTop + .045, mz]),
      part(new T.BoxGeometry(.44, .256, .010), [mx, deskTop + .196, mz + side * .016]),
    ]
  })
  const stations = kit.add(mergeBakedGeometries(work), shared.obsidianMat, true)
  stations.layers.enable(1)
  const keys = kit.light(queues.map(q => {
    const [kx, ky, kz] = keyboardAt(q)
    return lit(new T.BoxGeometry(.34, .004, .012), '#7FB6C8', [kx, ky - .018, kz - .052])
  }))
  keys.layers.enable(1)
  const bodies = kit.own.keep(new T.InstancedMesh(kit.own.keep(body), shared.obsidianMat, desks.length))
  // Two wings of glass; the back stays open, that is where people come in
  const wings = [.62, -.62 - 1.35].map(start => new T.CylinderGeometry(R, R, .96, 28, 1, true, start, 1.35).translate(0, .53, 0))
  const shells = kit.own.keep(new T.InstancedMesh(kit.own.keep(mergeBakedGeometries(wings.map(g => part(g, [0, 0, 0])))), kit.own.keep(glassMaterial()), desks.length))
  shells.renderOrder = 3
  const ring = new T.TorusGeometry(R - .03, .012, 5, 64).rotateX(Math.PI / 2).translate(0, .056, 0)
  // Torus angle 0 is +x and grows towards +z; cylinder angle 0 is +z and grows towards +x
  const rims = [.62, -.62 - 1.35].map(start => new T.TorusGeometry(R, .010, 5, 32, 1.35).rotateX(Math.PI / 2).rotateY(start + 1.35 - Math.PI / 2).translate(0, 1.01, 0))
  const edge = new T.TorusGeometry(R - .05, .008, 5, 40, Math.PI * .88).rotateX(Math.PI / 2).rotateY(-Math.PI * 1.06).translate(0, deskTop + .004, 0)
  const seams = kit.instances(mergeBakedGeometries([ring, edge, ...rims].map(g => part(g, [0, 0, 0]))), new T.MeshBasicMaterial({ toneMapped: false }), desks.length)
  for (const mesh of [bodies, shells]) {
    mesh.userData.dynamic = true
    mesh.frustumCulled = false
    kit.group.add(mesh)
  }
  bodies.castShadow = bodies.receiveShadow = true
  bodies.layers.enable(1)
  const dummy = new T.Object3D()
  desks.forEach((q, i) => {
    const { desk: [x, z], side } = cast[q]
    dummy.position.set(x, 0, z + side * SEAT)
    dummy.rotation.y = side === 1 ? 0 : Math.PI
    dummy.updateMatrix()
    for (const mesh of [bodies, shells, seams]) mesh.setMatrixAt(i, dummy.matrix)
  })
  // Pedestal of the brain: the long console that held it is gone
  kit.add(mergeBakedGeometries([
    part(oct(.20, .30, .12), [consoleCenter[0], .06, consoleCenter[2]]), part(oct(.10, .16, .74), [consoleCenter[0], .49, consoleCenter[2]]),
    part(oct(.24, .12, .10), [consoleCenter[0], .91, consoleCenter[2]]),
  ]), shared.obsidianMat, true)
  const tint = new T.Color()
  return {
    update(elapsed: number, poses: Record<Queue, Pose>, active: readonly Queue[], reducedMotion: boolean) {
      desks.forEach((q, i) => {
        const pose = poses[q]
        const here = active.includes(q)
        const needs = here && pose === 'attention'
        tint.set(needs ? '#FFB000' : cast[q].accent)
        if (!here || pose === 'absent') tint.set('#1B222C')
        else if (isWorking(pose)) tint.multiplyScalar(reducedMotion ? 1 : .82 + .18 * Math.sin(elapsed * 2.6 + i))
        else if (!needs) tint.multiplyScalar(.42)
        seams.setColorAt(i, tint)
      })
      seams.instanceColor!.needsUpdate = true
    },
    dispose: kit.own.dispose,
  }
}

// --- River of light ----------------------------------------------------------------------

/** Test → Run → Review, in the gaps between the machines. */
const COURSE: readonly [number, number][] = [
  [-11.4, 5.5], [-10.4, 2.6], [-8.3, 3.25], [-6.6, 3.0], [-6.2, 1.5], [-6.35, -.4], [-6.2, -2.4], [-4.8, -3.25], [-2.6, -2.88],
  [-.4, -2.72], [2.1, -2.55], [3.15, -1.2], [4.3, -.45], [6.1, -.2], [6.35, 1.7], [5.75, 3.4], [5.2, 5.0], [3.6, 5.6],
]

export function createRiver(parent: T.Group) {
  const curve = new T.CatmullRomCurve3(COURSE.map(([x, z]) => new T.Vector3(x, 0, z)), false, 'centripetal')
  const STEPS = 320, WIDTH = .34
  const positions: number[] = [], uvs: number[] = [], index: number[] = []
  const points = curve.getSpacedPoints(STEPS)
  points.forEach((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(STEPS, i + 1)]
    const dx = b.x - a.x, dz = b.z - a.z, n = Math.hypot(dx, dz) || 1
    for (const s of [-1, 1]) {
      positions.push(p.x - dz / n * s * WIDTH, .012, p.z + dx / n * s * WIDTH)
      uvs.push(i / STEPS, (s + 1) / 2)
    }
    if (i < STEPS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
  })
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(index)
  const material = new T.ShaderMaterial({
    uniforms: { clock: { value: 0 }, running: { value: 0 }, day: { value: 0 } },
    transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false, blending: T.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `
      uniform float clock; uniform float running; uniform float day; varying vec2 vUv;
      void main() {
        float across = abs(vUv.y * 2. - 1.);
        vec3 test = vec3(.43, .91, .72), run = vec3(.36, .88, .95), review = vec3(.92, .83, .73);
        vec3 color = mix(mix(test, run, smoothstep(.30, .46, vUv.x)), review, smoothstep(.66, .80, vUv.x));
        float bank = smoothstep(.90, .95, across) * (1. - smoothstep(.97, 1., across));
        float body = pow(1. - across, 1.6);
        float strands = .5 + .5 * sin(vUv.y * 34. + sin(vUv.x * 60. - clock * .5) * 1.6);
        // One bright crest per running task, up to eight
        float crest = 0.;
        for (int i = 0; i < 8; i++) {
          if (float(i) >= running) break;
          float d = fract(vUv.x - clock * .035 - float(i) / max(1., running));
          crest += exp(-d * 70.) + exp(-(1. - d) * 260.);
        }
        float a = .85 * bank + body * (.20 + .20 * strands) + body * crest * .9;
        float ends = smoothstep(0., .03, vUv.x) * smoothstep(1., .97, vUv.x);
        gl_FragColor = vec4(mix(color, vec3(1.), clamp(crest * body, 0., .7)), a * ends * mix(1., .75, day));
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'caos-river'
  mesh.userData.dynamic = true
  mesh.renderOrder = 2
  mesh.frustumCulled = false
  parent.add(mesh)
  return {
    update(elapsed: number, running: number | null, day: boolean, reducedMotion: boolean) {
      material.uniforms.clock.value = reducedMotion ? 4 : elapsed
      material.uniforms.running.value = Math.min(8, running ?? 0)
      material.uniforms.day.value = day ? 1 : 0
    },
    dispose() { geometry.dispose(); material.dispose(); mesh.removeFromParent() },
  }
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
