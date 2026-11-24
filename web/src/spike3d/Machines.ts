import * as T from 'three'
import { mergeBakedGeometries, mergeColoredParts, type ColoredGeometryPart } from './Batch'
import type { CameraPreset } from './Camera'
import type { LocalServerState } from './localState'

/*
 * Shared language of the machines: a dark stepped base, a floating body with a light seam under it,
 * and one moving part that IS the reading. Light carries colour, the body never does.
 */
export interface MachineMaterials {
  silverBody: T.MeshStandardMaterial
  silverHighlight: T.MeshStandardMaterial
  silverValley: T.MeshStandardMaterial
  obsidianMat: T.MeshStandardMaterial
}

export const part = (geometry: T.BufferGeometry, position: [number, number, number], rotation?: [number, number, number]) =>
  ({ geometry, position, disposeSource: true, ...(rotation ? { rotation } : {}) })
export const lit = (geometry: T.BufferGeometry, color: string, position: [number, number, number], rotation?: [number, number, number]): ColoredGeometryPart =>
  ({ geometry, color, position, disposeSource: true, ...(rotation ? { rotation } : {}) })

export function tracker() {
  const things: { dispose(): void }[] = []
  return {
    keep<V extends { dispose(): void }>(thing: V): V { things.push(thing); return thing },
    dispose() { things.forEach(t => t.dispose()) },
  }
}

/** Smoked glass that keeps what is inside readable from any side. */
export const glassMaterial = () => new T.MeshStandardMaterial({
  color: '#8fb6cf', roughness: .08, metalness: .25, transparent: true, opacity: .20, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
})

export const lightMaterial = () => new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false })

/** A group with its own cleanup and the three ways every machine adds a mesh. */
export function machineKit(parent: T.Group, name: string, at: readonly [number, number, number], yaw = 0) {
  const own = tracker()
  const group = new T.Group()
  group.name = name
  group.position.set(...at)
  group.rotation.y = yaw
  parent.add(group)
  const add = <G extends T.BufferGeometry>(geometry: G, material: T.Material, shadow = false) => {
    const mesh = new T.Mesh(own.keep(geometry), material)
    mesh.castShadow = mesh.receiveShadow = shadow
    group.add(mesh)
    return mesh
  }
  return {
    own, group, add,
    /** Parts that glow: one merged mesh. */
    light(parts: ColoredGeometryPart[]) {
      const mesh = add(mergeColoredParts(parts), own.keep(lightMaterial()))
      mesh.userData.dynamic = true
      return mesh
    },
    instances<M extends T.Material>(geometry: T.BufferGeometry, material: M, count: number) {
      const mesh = own.keep(new T.InstancedMesh(own.keep(geometry), own.keep(material), count))
      mesh.userData.dynamic = true
      mesh.frustumCulled = false
      const color = new T.Color()
      for (let i = 0; i < count; i++) mesh.setColorAt(i, color.set('#ffffff'))
      group.add(mesh)
      return mesh
    },
    /** Invisible volume to click and hover. */
    hit(hitName: string, size: [number, number, number], center: [number, number, number]) {
      const mesh = new T.Mesh(own.keep(new T.BoxGeometry(...size)), own.keep(new T.MeshBasicMaterial({ visible: false })))
      mesh.position.set(...center)
      mesh.name = hitName
      group.add(mesh)
      return mesh
    },
    /** A dark reading plate. `draw` runs again only when `sig` changes. */
    plate(size: [number, number], at: [number, number, number], rotation: [number, number, number], px = 640) {
      const canvas = document.createElement('canvas')
      canvas.width = px
      canvas.height = Math.round(px * size[1] / size[0])
      const texture = own.keep(new T.CanvasTexture(canvas))
      texture.colorSpace = T.SRGBColorSpace
      texture.anisotropy = 8
      const mesh = add(new T.PlaneGeometry(...size), own.keep(new T.MeshBasicMaterial({ map: texture, toneMapped: false })))
      mesh.position.set(...at)
      mesh.rotation.set(...rotation, 'YXZ')
      const ctx = canvas.getContext('2d')!
      let last: string | null = null
      return (sig: string, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => {
        if (sig === last) return
        last = sig
        ctx.textAlign = 'left'
        ctx.fillStyle = '#080B11'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        draw(ctx, canvas.width, canvas.height)
        texture.needsUpdate = true
      }
    },
  }
}

export const mono = (weight: number, px: number) => `${weight} ${px}px "JetBrains Mono", monospace`

// --- Local room --------------------------------------------------------------------------

const PODS: readonly { x: number; z: number; yaw: number; accent: string }[] = [
  { x: -1.04, z: .14, yaw: .30, accent: '#5CE1E6' },
  { x: 0, z: -.14, yaw: 0, accent: '#A78BFA' },
  { x: 1.04, z: .14, yaw: -.30, accent: '#8AB4F8' },
]
const DISCS = 8

/** Three capsules on an arc, one per local model. The stack of discs inside is its load; an empty capsule stays dark. */
export function createLocalRoom(parent: T.Group, anchor: T.Vector3, shared: MachineMaterials) {
  const own = tracker()
  const group = new T.Group()
  group.name = 'caos-local-room'
  group.position.copy(anchor)
  parent.add(group)

  const hex = (top: number, bottom: number, h: number) => new T.CylinderGeometry(top, bottom, h, 6)
  const dark: ReturnType<typeof part>[] = []
  const silver: ReturnType<typeof part>[] = []
  const glass: ReturnType<typeof part>[] = []
  const light: ColoredGeometryPart[] = []
  for (const { x, z, accent } of PODS) {
    dark.push(part(hex(.47, .52, .09), [x, .045, z]), part(hex(.38, .43, .10), [x, .14, z]), part(new T.TorusGeometry(.335, .030, 6, 6), [x, 1.47, z], [Math.PI / 2, 0, Math.PI / 6]))
    silver.push(part(hex(.385, .385, .018), [x, .20, z]), part(new T.TorusGeometry(.305, .008, 5, 36), [x, 1.445, z], [Math.PI / 2, 0, 0]))
    glass.push(part(new T.CylinderGeometry(.30, .30, 1.16, 28, 1, true), [x, .83, z]))
    light.push(
      lit(new T.TorusGeometry(.455, .009, 5, 6), accent, [x, .096, z], [Math.PI / 2, 0, Math.PI / 6]),
      lit(new T.TorusGeometry(.325, .010, 6, 36), accent, [x, .235, z], [Math.PI / 2, 0, 0]),
      lit(new T.TorusGeometry(.325, .010, 6, 36), accent, [x, 1.425, z], [Math.PI / 2, 0, 0]),
    )
  }
  // The arc that joins them: one machine, not three boxes
  const arc = new T.CatmullRomCurve3([[-1.54, .06, .40], [-1.04, .055, .60], [0, .055, .36], [1.04, .055, .60], [1.54, .06, .40]].map(p => new T.Vector3(...p as [number, number, number])))
  dark.push(part(new T.TubeGeometry(arc, 48, .045, 8), [0, 0, 0]))
  light.push(lit(new T.TubeGeometry(arc, 48, .012, 6), '#A78BFA', [0, .048, .012]))

  const add = (geometry: T.BufferGeometry, material: T.Material, shadow = true) => {
    const mesh = new T.Mesh(own.keep(geometry), material)
    mesh.castShadow = mesh.receiveShadow = shadow
    group.add(mesh)
    return mesh
  }
  add(mergeBakedGeometries(dark), shared.obsidianMat)
  add(mergeBakedGeometries(silver), shared.silverHighlight, false)
  add(mergeBakedGeometries(glass), own.keep(glassMaterial()), false).renderOrder = 2
  add(mergeColoredParts(light), own.keep(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false })), false).userData.dynamic = true

  const dummy = new T.Object3D()
  const tint = new T.Color()
  const discs = own.keep(new T.InstancedMesh(own.keep(new T.CylinderGeometry(.215, .215, .045, 28)), own.keep(new T.MeshBasicMaterial({ toneMapped: false })), PODS.length * DISCS))
  for (const mesh of [discs]) {
    mesh.userData.dynamic = true
    mesh.frustumCulled = false
    group.add(mesh)
  }
  PODS.forEach((pod, p) => {
    for (let d = 0; d < DISCS; d++) {
      dummy.position.set(pod.x, .31 + d * .082, pod.z)
      dummy.updateMatrix()
      discs.setMatrixAt(p * DISCS + d, dummy.matrix)
      discs.setColorAt(p * DISCS + d, tint.set('#141922'))
    }
  })

  const labelGeometry = own.keep(new T.PlaneGeometry(.72, .27))
  const labels = PODS.map(pod => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 192
    const texture = own.keep(new T.CanvasTexture(canvas))
    texture.colorSpace = T.SRGBColorSpace
    texture.anisotropy = 4
    const mesh = new T.Mesh(labelGeometry, own.keep(new T.MeshBasicMaterial({ map: texture, toneMapped: false })))
    mesh.position.set(pod.x + Math.sin(pod.yaw) * .50, .30, pod.z + Math.cos(pod.yaw) * .50)
    mesh.rotation.set(-.62, pod.yaw * .6, 0, 'YXZ')
    group.add(mesh)
    return { ctx: canvas.getContext('2d')!, texture, sig: '' }
  })

  function drawLabel(i: number, name: string, model: string, state: string, stateColor: string, line: string) {
    const { ctx, texture } = labels[i]
    ctx.fillStyle = '#080B11'
    ctx.fillRect(0, 0, 512, 192)
    ctx.fillStyle = stateColor
    ctx.fillRect(0, 0, 512, 7)
    ctx.fillStyle = '#EDEAE5'
    ctx.font = '700 50px "JetBrains Mono", monospace'
    ctx.fillText(name.toUpperCase(), 22, 64, 310)
    ctx.fillStyle = stateColor
    ctx.font = '600 28px "JetBrains Mono", monospace'
    ctx.textAlign = 'right'
    ctx.fillText(state, 490, 60, 150)
    ctx.textAlign = 'left'
    ctx.fillStyle = '#B8C4D0'
    ctx.font = '500 30px "JetBrains Mono", monospace'
    ctx.fillText(model, 22, 112, 468)
    ctx.fillText(line, 22, 162, 468)
    texture.needsUpdate = true
  }

  const hitMesh = new T.Mesh(own.keep(new T.BoxGeometry(2.9, 1.8, 1.5)), own.keep(new T.MeshBasicMaterial({ visible: false })))
  hitMesh.position.set(0, .9, .1)
  hitMesh.name = 'caos-local-room-hit'
  group.add(hitMesh)

  return {
    hitMesh,
    update(servers: LocalServerState[], elapsed: number, reducedMotion: boolean, simVista: CameraPreset | null) {
      const sim = simVista !== null && simVista !== 'live'
      PODS.forEach((pod, i) => {
        const st = servers[i]
        const empty = !st && !sim
        const needs = Boolean(st?.needsYou)
        const working = sim && !st?.simulated ? (i === 0 ? 2 : 1) : st?.working ?? 0
        const pending = sim && !st?.simulated ? (i === 2 ? 2 : 1) : st?.pending ?? 0
        const online = sim || (st?.online ?? false)
        const simulated = sim || Boolean(st?.simulated)
        const color = needs ? '#FFB000' : pod.accent
        const label = labels[i]
        const sig = `${st?.name}|${st?.model}|${working}|${pending}|${online}|${needs}|${simulated}|${empty}`
        if (label.sig !== sig) {
          label.sig = sig
          drawLabel(i, empty ? 'Empty' : st?.name ?? 'Demo', empty ? (i ? '' : 'No local model here') : st?.model ?? (simulated ? 'simulated model' : 'model not read'),
            empty ? '' : needs ? 'NEEDS YOU' : simulated ? 'SIMULATED' : online ? 'ONLINE' : 'OFF', empty || !online ? '#59616E' : color,
            empty ? (i ? '' : 'Install one with Ollama') : `${working} running · ${pending} queued`)
        }
        // One disc per running or queued task, the running ones bright; an idle model keeps a single ember
        const bright = Math.min(DISCS, working * 2)
        const waiting = Math.min(DISCS, bright + pending)
        for (let d = 0; d < DISCS; d++) {
          const pulse = reducedMotion ? .9 : .74 + .26 * Math.sin(elapsed * 3.6 - d * .55 + i)
          if (d < bright) tint.set(color).multiplyScalar(pulse)
          else if (d < waiting) tint.set(color).multiplyScalar(.38)
          else if (d === 0 && online) tint.set(color).multiplyScalar(.30)
          else tint.set('#141922')
          discs.setColorAt(i * DISCS + d, tint)
          dummy.position.set(pod.x, .31 + d * .082, pod.z)
          // An unused slot or a capsule with no model holds nothing
          dummy.scale.setScalar(!empty && (d < waiting || (d === 0 && online)) ? 1 : .0001)
          dummy.updateMatrix()
          discs.setMatrixAt(i * DISCS + d, dummy.matrix)
        }
        dummy.scale.setScalar(1)
      })
      discs.instanceColor!.needsUpdate = true
      discs.instanceMatrix.needsUpdate = true
    },
    dispose: own.dispose,
  }
}

// --- Reactor -----------------------------------------------------------------------------

const MAX_TASKS = 28

/** A column held by three floating broken rings. Every cube in orbit is a task: inside and fast if it runs, outside and slow if it waits. */
export function createReactor(parent: T.Group, position: T.Vector3, shared: MachineMaterials) {
  const kit = machineKit(parent, 'caos-reactor', position.toArray())
  const { own, group } = kit
  const add = (geometry: T.BufferGeometry, material: T.Material, shadow = true) => {
    const mesh = new T.Mesh(own.keep(geometry), material)
    mesh.castShadow = mesh.receiveShadow = shadow
    group.add(mesh)
    return mesh
  }
  const oct = (top: number, bottom: number, h: number) => new T.CylinderGeometry(top, bottom, h, 8)
  add(mergeBakedGeometries([
    part(oct(1.10, 1.20, .10), [0, .05, 0]), part(oct(.86, .96, .10), [0, .15, 0]), part(oct(.40, .56, .20), [0, .30, 0]),
    part(oct(.48, .37, .20), [0, 2.40, 0]), part(oct(.60, .54, .06), [0, 2.54, 0]),
  ]), shared.obsidianMat)
  add(mergeBakedGeometries([
    part(oct(.875, .875, .016), [0, .208, 0]), part(new T.CylinderGeometry(.34, .34, .03, 32), [0, .415, 0]),
    part(new T.CylinderGeometry(.34, .34, .03, 32), [0, 2.285, 0]), part(oct(.61, .61, .012), [0, 2.485, 0]),
  ]), shared.silverHighlight, false)
  const flat: [number, number, number] = [Math.PI / 2, 0, Math.PI / 8]
  add(mergeColoredParts([
    lit(new T.TorusGeometry(1.03, .011, 5, 8), '#5CE1E6', [0, .104, 0], flat),
    lit(new T.TorusGeometry(.575, .010, 5, 8), '#5CE1E6', [0, 2.485, 0], flat),
    lit(new T.TorusGeometry(.345, .012, 6, 40), '#BDF6FA', [0, .435, 0], [Math.PI / 2, 0, 0]),
    lit(new T.TorusGeometry(.345, .012, 6, 40), '#BDF6FA', [0, 2.265, 0], [Math.PI / 2, 0, 0]),
  ]), own.keep(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false })), false).userData.dynamic = true

  // Core: a wide veil and a bright thread, both moving upwards
  const core = add(mergeBakedGeometries([
    part(new T.CylinderGeometry(.20, .20, 1.84, 28, 24, true), [0, 1.35, 0]),
    part(new T.CylinderGeometry(.034, .034, 1.84, 12, 1, true), [0, 1.35, 0]),
  ]), own.keep(new T.ShaderMaterial({
    uniforms: { clock: { value: 0 }, power: { value: .3 } },
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, forceSinglePass: true, toneMapped: false,
    vertexShader: `
      uniform float clock; varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main() {
        vP = position;
        vec3 q = position;
        float r = length(q.xz);
        q.xz *= 1. + .16 * step(.1, r) * sin(q.y * 7. - clock * 3.2 + atan(q.z, q.x) * 2.);
        vec4 mv = modelViewMatrix * vec4(q, 1.);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float clock; uniform float power; varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main() {
        float inner = 1. - step(.1, length(vP.xz));
        float edge = pow(1. - abs(dot(vN, vV)), 1.6);
        float band = .5 + .5 * sin(vP.y * 10. - clock * 5. + atan(vP.z, vP.x) * 3.);
        float a = mix((.16 + .42 * edge) * (.55 + .45 * band), .72, inner) * power;
        gl_FragColor = vec4(mix(vec3(.20, .80, .92), vec3(.86, 1., 1.), inner + band * .25), a);
      }`,
  })), false)
  core.userData.dynamic = true
  core.renderOrder = 3
  const coreMaterial = core.material as T.ShaderMaterial

  // Three rings, each broken in three arcs that never close
  const arcShape = own.keep(mergeBakedGeometries([
    part(new T.TorusGeometry(.80, .075, 4, 30, Math.PI * .52), [0, 0, 0], [Math.PI / 2, 0, 0]),
  ]))
  const trimShape = own.keep(mergeBakedGeometries([
    part(new T.TorusGeometry(.728, .016, 6, 30, Math.PI * .52), [0, 0, 0], [Math.PI / 2, 0, 0]),
  ]))
  const arcs = own.keep(new T.InstancedMesh(arcShape, shared.obsidianMat, 9))
  const trims = own.keep(new T.InstancedMesh(trimShape, own.keep(new T.MeshBasicMaterial({ toneMapped: false })), 9))
  const cubes = own.keep(new T.InstancedMesh(own.keep(new T.BoxGeometry(.085, .085, .085)), own.keep(new T.MeshBasicMaterial({ toneMapped: false })), MAX_TASKS))
  const dummy = new T.Object3D()
  const tint = new T.Color()
  for (const mesh of [arcs, trims, cubes]) {
    mesh.userData.dynamic = true
    mesh.frustumCulled = false
    group.add(mesh)
  }
  arcs.castShadow = true
  for (let i = 0; i < 9; i++) trims.setColorAt(i, tint.set('#5CE1E6'))
  for (let i = 0; i < MAX_TASKS; i++) cubes.setColorAt(i, tint.set('#EBD3BB'))

  const plate = kit.plate([1.00, .30], [.10, .34, 1.06], [-.62, .10, 0], 640)
  const hitMesh = kit.hit('caos-supercomputer-hit', [1.9, 2.6, 1.9], [0, 1.3, 0])
  return {
    hitMesh,
    update(elapsed: number, running: number | null, queued: number | null, reducedMotion: boolean) {
      plate(`${running}|${queued}`, (c, w) => {
        c.fillStyle = '#5CE1E6'
        c.fillRect(0, 0, w, 8)
        for (const [i, [n, word]] of ([[running, 'running'], [queued, 'queued']] as const).entries()) {
          c.fillStyle = i ? '#EBD3BB' : '#5CE1E6'
          c.font = mono(700, 96)
          c.fillText(n === null ? '—' : String(n), 24 + i * 320, 118)
          c.fillStyle = '#C9D3DE'
          c.font = mono(600, 36)
          c.fillText(word, 24 + i * 320, 168)
        }
      })
      // Nobody has read the queue: nothing turns
      const t = reducedMotion || running === null ? 1.2 : elapsed
      const run = Math.min(MAX_TASKS, running ?? 0)
      const wait = Math.min(MAX_TASKS - run, queued ?? 0)
      coreMaterial.uniforms.clock.value = t
      coreMaterial.uniforms.power.value = running === null ? .16 : run ? Math.min(1, .62 + run * .08) : .36
      for (let i = 0; i < 9; i++) {
        const ring = Math.floor(i / 3)
        dummy.position.set(0, .78 + ring * .56, 0)
        dummy.rotation.set(0, (i % 3) * (Math.PI * 2 / 3) + t * (ring % 2 ? -.16 : .12) * (run ? 2.2 : 1) + ring * .7, 0)
        dummy.scale.setScalar(ring === 1 ? 1.08 : .96)
        dummy.updateMatrix()
        arcs.setMatrixAt(i, dummy.matrix)
        trims.setMatrixAt(i, dummy.matrix)
        trims.setColorAt(i, tint.set(run ? '#8DF2F6' : '#2E7F8C'))
      }
      for (let i = 0; i < MAX_TASKS; i++) {
        const isRun = i < run
        const shown = i < run + wait
        const k = isRun ? i / Math.max(1, run) : (i - run) / Math.max(1, wait)
        const a = k * Math.PI * 2 + t * (isRun ? 1.25 : .10)
        const radius = isRun ? .50 : 1.04
        dummy.position.set(Math.cos(a) * radius, isRun ? 1.35 + .30 * Math.sin(a * 1.5 + i) : .74 + .05 * Math.sin(t + i), Math.sin(a) * radius)
        dummy.rotation.set(isRun ? t : 0, a, 0)
        dummy.scale.setScalar(shown ? (isRun ? 1 : 1.15) : .0001)
        dummy.updateMatrix()
        cubes.setMatrixAt(i, dummy.matrix)
        cubes.setColorAt(i, tint.set(isRun ? '#D9FBFF' : '#EBD3BB'))
      }
      for (const mesh of [arcs, trims, cubes]) mesh.instanceMatrix.needsUpdate = true
      trims.instanceColor!.needsUpdate = true
      cubes.instanceColor!.needsUpdate = true
    },
    dispose: own.dispose,
  }
}
