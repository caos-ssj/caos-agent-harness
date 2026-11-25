import * as T from 'three'
import type { RunOverview, Task } from '../api'
import { mergeBakedGeometries } from './Batch'
import { BLUE, CYAN, EDGE, MINT, RED, bell, eyebrow, livingKit, noise, plate, reseed, sans } from './Living'
import { TOOL } from './names'
import { part, type MachineMaterials } from './Machines'

// --- Lock: what it takes for a change to land --------------------------------------------

const GATES = [{ x: -2.7, name: 'IN ITS OWN COPY', color: BLUE }, { x: 0, name: 'CHECKED', color: CYAN }, { x: 2.7, name: 'SAVED', color: MINT }] as const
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
    // Only what still waits can be stopped: a discarded or landed worktree is history
    blocked: (overview?.waiting ?? []).map(w => last.get(w.key)).filter(c => c !== undefined).filter(c => !PASSED.has(c.status)).map(c => ({ key: c.key, reason: c.reason })),
  }
}

/** The arches turn towards the room, so their membranes are read from the entrance. */
const FACE = -.72

/** Three open arches with a membrane of light. It opens for what may pass; the blocked stays aside; what landed piles up as strata. */
export function createLock(parent: T.Group, at: T.Vector3, shared: MachineMaterials) {
  reseed(51)
  const kit = livingKit(parent, 'caos-reactor', at.toArray())
  kit.body([
    { size: [8.4, .07, .16], at: [0, .30, .42] }, { size: [8.4, .07, .16], at: [0, .30, -.42] },
    ...[-4.0, -1.35, 1.35, 4.0].map(x => ({ size: [.22, .22, 1.1] as [number, number, number], at: [x, .13, 0] as [number, number, number], radius: .04 })),
    ...GATES.flatMap(({ x }) => [-1, 1].map(k => ({ size: [.20, .34, .20] as [number, number, number], at: [x + k * .74 * Math.cos(FACE), .44, -k * .74 * Math.sin(FACE)] as [number, number, number], radius: .04 }))),
  ], shared.obsidianMat)
  kit.edges([
    { geometry: new T.BoxGeometry(8.3, .010, .012), color: EDGE, at: [0, .342, .34] }, { geometry: new T.BoxGeometry(8.3, .010, .012), color: EDGE, at: [0, .342, -.34] },
    ...GATES.flatMap(({ x, color }) => [[.86, .016, .05], [.94, .006, -.05]].map(([r, w, dx]) => ({ geometry: new T.TorusGeometry(r, w, 6, 72, Math.PI * 1.42).rotateZ(-Math.PI * .21).rotateY(FACE), color, at: [x + dx * Math.sin(FACE), 1.30, dx * Math.cos(FACE)] as [number, number, number] }))),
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
  const title = kit.labels([{ at: [0, 3.30, 0], width: 1.5, ratio: .30, min: .050, cut: .34, far: 13 }], 896)
  const note = kit.labels([{ at: [0, .62, 1.15], width: 1.15, ratio: .30, min: .062 }], 640)
  const hitMesh = kit.hit('caos-supercomputer-hit', [9.0, 2.6, 1.8], [0, 1.3, 0])
  const dummy = new T.Object3D()
  const tint = new T.Color()
  GATES.forEach(({ x, color }, i) => { dummy.position.set(x, 1.30, 0); dummy.rotation.set(0, FACE, 0); dummy.updateMatrix(); curtains.setMatrixAt(i, dummy.matrix); curtains.setColorAt(i, tint.set(color)) })
  const open = new T.Vector3()
  return {
    hitMesh,
    update(elapsed: number, reading: LockReading, unread: boolean, examples: boolean, reducedMotion: boolean) {
      const ghost = examples && !unread && !reading.running && !reading.waiting && !reading.landed && !reading.blocked.length
      const r: LockReading = ghost ? { queued: reading.queued, running: 1, waiting: 1, landed: 3, blocked: [] } : reading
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
      for (let i = 0; i < Math.min(4, r.queued ?? 0); i++) slots.push({ x: -4.0 + i * .02, y: .75 + i * .30, z: (i % 2 ? 1 : -1) * .16, color: '#6E8BA8', power: .42, loose: .5 })
      for (let i = 0; i < Math.min(2, r.running); i++) slots.push({ x: -3.6 + (reducedMotion ? .9 : (t * .22 + i * .5) % 1 * 2.2), y: 1.28, z: 0, color: BLUE, power: 1.1, loose: .8 })
      for (let i = 0; i < Math.min(2, r.waiting); i++) slots.push({ x: -1.75 + i * .70, y: 1.28, z: 0, color: CYAN, power: .9, loose: .3 })
      r.blocked.slice(0, 3).forEach((_, i) => slots.push({ x: -.4 + i * .8, y: .95, z: 1.0, color: RED, power: .9, loose: 0 }))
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
        dummy.position.set(4.0, .40 + i * .062, 0)
        dummy.rotation.set(0, (i % 3 - 1) * .03, 0)
        dummy.scale.setScalar(1)
        dummy.updateMatrix()
        strata.setMatrixAt(i, dummy.matrix)
        strata.setColorAt(i, tint.set(MINT).multiplyScalar(i === layers - 1 ? 1.5 : .22 + .03 * i))
      }
      strata.instanceMatrix.needsUpdate = true
      strata.instanceColor!.needsUpdate = true
      title.set(0, `${r.waiting}|${r.blocked.length}|${r.landed}|${unread}|${ghost}`, (c, w, h) => {
        plate(c, w, h, CYAN, .86)
        eyebrow(c, `${ghost ? 'EXAMPLE · ' : ''}${TOOL.supercomputador.name.toUpperCase()}`, w / 2, 66, ghost ? '#8FA5BA' : CYAN, 36)
        c.fillStyle = r.blocked.length ? RED : '#F2F8FF'
        c.font = sans(600, 74)
        c.fillText(unread ? '—' : ghost ? 'Nothing waits' : r.blocked.length ? `${r.blocked.length} blocked` : r.waiting ? `${r.waiting} to check` : 'Nothing to check', w / 2, 152, w - 40)
        c.fillStyle = '#B4C8DA'
        c.font = sans(500, 46)
        c.fillText(unread ? 'not read' : ghost ? 'a change made in its own copy arrives here' : 'another agent reads it, tests run, it is saved', w / 2, 220, w - 40)
      })
      const ex = ghost ? 'example' : null
      const read = [
        [r.queued === null ? '—' : `${r.running} running`, r.queued === null ? 'not read' : ex ?? `${r.queued} queued`],
        [unread ? '—' : `${r.waiting} waiting`, unread ? 'not read' : ex ?? (r.blocked.length ? `${r.blocked.length} blocked` : 'review and tests')],
        [unread ? '—' : `${r.landed} saved`, unread ? 'not read' : ex ?? (r.landed ? 'can be undone' : 'nothing yet')],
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
