import * as T from 'three'
import { EDGE, MINT, STATION, STATION_PX, VIOLET, livingKit, reseed, ringShape, sans, station, plate } from './Living'
import { TOOL } from './names'
import type { MachineMaterials } from './Machines'

const ROSE = '#F0A9C0'

// --- What is known: one seed of light per sentence a person kept ---------------------------

const SEEDS = 60, OFFERED = 12
export interface KnownReading { kept: number; offered: number }

/** A head of seeds on a stem: each is a sentence every plan is told. What was proposed and not decided floats apart, hollow. */
export function createKnown(parent: T.Group, at: readonly [number, number, number], shared: MachineMaterials) {
  reseed(97)
  const kit = livingKit(parent, 'caos-known', at)
  kit.group.scale.setScalar(1.4)
  kit.body([{ size: [1.30, .16, 1.30], at: [0, .13, 0], radius: .06 }, { size: [.34, .34, .34], at: [0, .34, 0], radius: .05 }], shared.obsidianMat)
  kit.edges([{ geometry: ringShape(.56, .006), color: EDGE, at: [0, .22, 0] }, { geometry: ringShape(.16, .008), color: ROSE, at: [0, .52, 0] }], .8)
  const C = 1.62
  const stem = kit.shine(new T.CylinderGeometry(.010, .020, C - .52, 8, 1, true), kit.light({ col: { value: new T.Color(ROSE) } }, `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    `uniform vec3 col; uniform float clock; varying vec2 vUv; void main() { float p = pow(fract(vUv.y - clock * .35), 6.); gl_FragColor = vec4(col * (.28 + 1.1 * p), 1.); }`))
  stem.position.y = (C + .52) / 2
  const heads = kit.instances(new T.OctahedronGeometry(.055, 0).scale(.8, 1.35, .8), new T.MeshStandardMaterial({ roughness: .22, metalness: .25, flatShading: true, emissive: new T.Color('#8A4A66'), emissiveIntensity: .42 }), SEEDS + OFFERED)
  const rays = kit.instances(new T.CylinderGeometry(.0045, .0045, 1, 4, 1, true).translate(0, .5, 0), new T.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: .7 }), SEEDS)
  // Where the next ones will go
  const ghost = kit.cloud(220, i => { const a = i * 2.39996, y = 1 - 2 * (i + .5) / 220, r = Math.sqrt(1 - y * y); return { p: [Math.cos(a) * r * .62, C + y * .62, Math.sin(a) * r * .62], q: [a, 0, 0, 0], s: 1.5, c: new T.Color(ROSE) } },
    'p.xz = mat2(cos(t * .06), -sin(t * .06), sin(t * .06), cos(t * .06)) * p.xz; al = .34 + .16 * sin(t * .8 + q.x);', 6)
  void ghost
  kit.beam(.16, .62, .70, [0, .88, 0], ROSE, .30)
  const label = kit.labels([{ ...STATION, at: [0, 2.72, 0] }], STATION_PX)
  const hitMesh = kit.hit('caos-known-hit', [1.7, 2.8, 1.7], [0, 1.4, 0])
  const up = new T.Vector3(0, 1, 0), dir = new T.Vector3(), dummy = new T.Object3D(), tint = new T.Color()
  const born = new Float32Array(SEEDS).fill(-99)
  let shown = 0
  return {
    hitMesh,
    update(reading: KnownReading | null, elapsed: number, reducedMotion: boolean) {
      const t = reducedMotion ? 2 : elapsed
      kit.clock.value = t
      const kept = Math.min(SEEDS, reading?.kept ?? 0), offered = Math.min(OFFERED, reading?.offered ?? 0)
      for (let i = shown; i < kept; i++) born[i] = reducedMotion || shown === 0 ? -99 : elapsed
      shown = kept
      for (let i = 0; i < SEEDS; i++) {
        const a = i * 2.39996 + t * .06, y = 1 - 2 * (i + .5) / Math.max(12, kept), r = Math.sqrt(Math.max(0, 1 - y * y))
        const grow = Math.min(1, Math.max(0, (elapsed - born[i]) / 1.4)), e = 1 - (1 - grow) ** 3, on = i < kept
        dir.set(Math.cos(a) * r, y, Math.sin(a) * r)
        const R = .62 * e * (1 + .015 * Math.sin(t * 1.3 + i))
        dummy.position.set(dir.x * R, C + dir.y * R, dir.z * R)
        dummy.rotation.set(0, t * .5 + i, 0)
        dummy.scale.setScalar(on ? .9 + .25 * e : .0001)
        dummy.updateMatrix()
        heads.setMatrixAt(i, dummy.matrix)
        heads.setColorAt(i, tint.set(ROSE).multiplyScalar(1.15 + .35 * Math.sin(t * 1.7 + i * 1.3)))
        dummy.position.set(0, C, 0)
        dummy.quaternion.setFromUnitVectors(up, dir)
        dummy.scale.set(1, on ? R : .0001, 1)
        dummy.updateMatrix()
        rays.setMatrixAt(i, dummy.matrix)
        rays.setColorAt(i, tint.set(ROSE).multiplyScalar(.75))
      }
      for (let i = 0; i < OFFERED; i++) {
        const a = i / Math.max(1, offered) * Math.PI * 2 + t * .22
        dummy.position.set(Math.cos(a) * .92, C + .18 * Math.sin(t * .9 + i * 2.1), Math.sin(a) * .92)
        dummy.rotation.set(t * .6 + i, t * .4, 0)
        dummy.scale.setScalar(i < offered ? 1.5 : .0001)
        dummy.updateMatrix()
        heads.setMatrixAt(SEEDS + i, dummy.matrix)
        heads.setColorAt(SEEDS + i, tint.set(VIOLET).multiplyScalar(1.3))
      }
      heads.instanceMatrix.needsUpdate = rays.instanceMatrix.needsUpdate = true
      heads.instanceColor!.needsUpdate = rays.instanceColor!.needsUpdate = true
      label.set(0, `${reading?.kept}|${reading?.offered}`, (c, w, h) => station(c, w, h, TOOL.memory.name, reading === null ? 'not read' : offered ? `${offered} proposed, wait for you` : kept ? `${kept} known to every plan` : 'nothing kept yet', offered ? VIOLET : ROSE))
    },
    dispose: kit.own.dispose,
  }
}

// --- What the lab is plugged into ------------------------------------------------------------

const PORTS = 24
export interface Port { name: string; on: boolean; kind: 'tool' | 'local' | 'server' }
const KIND: Record<Port['kind'], { hue: string; r: number; y: number }> = { tool: { hue: '#6FD0F5', r: .62, y: 1.16 }, local: { hue: '#8FB8FF', r: .80, y: 1.62 }, server: { hue: MINT, r: .98, y: 2.06 } }

/** A hub and what is around it, one storey per kind. What answers has a thread with light on it; what does not is a dark socket. */
export function createPorts(parent: T.Group, at: readonly [number, number, number], shared: MachineMaterials) {
  reseed(103)
  const kit = livingKit(parent, 'caos-ports', at)
  kit.group.scale.setScalar(1.45)
  kit.body([{ size: [1.50, .16, 1.50], at: [0, .13, 0], radius: .06 }, { size: [.26, .62, .26], at: [0, .50, 0], radius: .05 }], shared.obsidianMat)
  kit.edges([{ geometry: ringShape(.64, .006), color: EDGE, at: [0, .22, 0] }, ...Object.values(KIND).map(k => ({ geometry: ringShape(k.r, .007), color: k.hue, at: [0, k.y, 0] as [number, number, number] }))], .9)
  const core = kit.shine(new T.IcosahedronGeometry(.20, 2), kit.orbMaterial('#CFE6FF', .9))
  core.position.y = 1.62
  const spine = kit.shine(new T.CylinderGeometry(.012, .012, 1.5, 8, 1, true), kit.light({}, `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    `uniform float clock; varying vec2 vUv; void main() { float p = pow(fract(vUv.y * 2. - clock * .4), 8.); gl_FragColor = vec4(vec3(.62, .78, .95) * (.30 + 1.2 * p), 1.); }`))
  spine.position.y = 1.5
  const sockets = kit.instances(new T.IcosahedronGeometry(.085, 1), new T.MeshStandardMaterial({ roughness: .22, metalness: .25, flatShading: true, emissive: new T.Color('#1E4258'), emissiveIntensity: .42 }), PORTS)
  const threads = kit.instances(new T.CylinderGeometry(.009, .009, 1, 5, 1, true).translate(0, .5, 0), new T.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: .85 }), PORTS)
  const beads = kit.instances(new T.IcosahedronGeometry(.028, 0), new T.MeshBasicMaterial({ toneMapped: false }), PORTS)
  const names = kit.labels(Array.from({ length: PORTS }, () => ({ at: [0, -9, 0] as [number, number, number], width: .62, ratio: .24, min: .030, near: 11 })), 384)
  const label = kit.labels([{ ...STATION, at: [0, 2.86, 0] }], STATION_PX)
  const hitMesh = kit.hit('caos-ports-hit', [2.2, 2.9, 2.2], [0, 1.45, 0])
  const dummy = new T.Object3D(), tint = new T.Color(), up = new T.Vector3(0, 1, 0), dir = new T.Vector3(), from = new T.Vector3(), to = new T.Vector3()
  let sig = ''
  return {
    hitMesh,
    update(ports: readonly Port[] | null, hideNames: boolean, elapsed: number, reducedMotion: boolean) {
      const t = reducedMotion ? 2 : elapsed
      kit.clock.value = t
      const list = (ports ?? []).slice(0, PORTS)
      for (let i = 0; i < PORTS; i++) {
        const p = list[i]
        if (!p) {
          dummy.position.set(0, -9, 0); dummy.scale.setScalar(.0001); dummy.rotation.set(0, 0, 0); dummy.updateMatrix()
          for (const m of [sockets, threads, beads]) m.setMatrixAt(i, dummy.matrix)
          continue
        }
        const k = KIND[p.kind], peers = list.filter(x => x.kind === p.kind), j = peers.indexOf(p)
        const a = j / peers.length * Math.PI * 2 + t * .05 * (p.kind === 'local' ? -1 : 1) + (p.kind === 'server' ? .5 : 0)
        to.set(Math.cos(a) * k.r, k.y, Math.sin(a) * k.r)
        from.set(0, k.y, 0)
        dummy.position.copy(to)
        dummy.rotation.set(0, t * .4 + i, 0)
        dummy.scale.setScalar(p.on ? 1 : .72)
        dummy.updateMatrix()
        sockets.setMatrixAt(i, dummy.matrix)
        sockets.setColorAt(i, tint.set(p.on ? k.hue : '#33414F').multiplyScalar(p.on ? 1.15 : 1))
        dir.subVectors(to, from).normalize()
        dummy.position.copy(from)
        dummy.quaternion.setFromUnitVectors(up, dir)
        dummy.scale.set(1, p.on ? k.r - .06 : .0001, 1)
        dummy.updateMatrix()
        threads.setMatrixAt(i, dummy.matrix)
        threads.setColorAt(i, tint.set(k.hue).multiplyScalar(.45))
        const u = (t * .35 + i * .37) % 1
        dummy.position.lerpVectors(from, to, u)
        dummy.scale.setScalar(p.on ? 1 : .0001)
        dummy.updateMatrix()
        beads.setMatrixAt(i, dummy.matrix)
        beads.setColorAt(i, tint.set(k.hue).multiplyScalar(1.7))
        names.move(i, to.x * 1.04, to.y + .15, to.z * 1.04)
      }
      for (const m of [sockets, threads, beads]) { m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true }
      const now = `${hideNames}|${list.map(p => `${p.name}${p.on}`).join()}`
      if (now === sig) return
      sig = now
      for (let i = 0; i < PORTS; i++) {
        const p = hideNames ? undefined : list[i]
        names.set(i, p ? `${p.name}|${p.on}` : '', p ? (c, w, h) => {
          plate(c, w, h, p.on ? KIND[p.kind].hue : '#4A5866', .82)
          c.textAlign = 'center'
          c.fillStyle = p.on ? '#F2F8FF' : '#9DB0C2'
          c.font = sans(600, 44)
          c.fillText(p.name, w / 2, h / 2 + 15, w - 30)
        } : null)
      }
      const on = list.filter(p => p.on).length
      label.set(0, `${on}|${list.length}|${ports === null}`, (c, w, h) => station(c, w, h, TOOL.connections.name, ports === null ? 'not read' : `${on} of ${list.length} found`, '#6FD0F5'))
    },
    dispose: kit.own.dispose,
  }
}
