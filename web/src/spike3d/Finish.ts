import * as T from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { cast, queues, type FigureState, type Queue } from './Cast'
import {
  ANALYSIS_TABLE_POS,
  COMPUTE_CORE_POS,
  DATA_WALL_POS,
  MEETING_POS,
  balconyLampPos,
  brainReserve,
  consoleCenter,
  localAnchor,
  mutationAnchor,
} from './LabLayout'
import type { LocalServerState } from './LabInstallations'
import type { DayPhase } from './Period'

export function makeEnvironment(renderer: T.WebGLRenderer) {
  const pmrem = new T.PMREMGenerator(renderer)
  const make = (palette: string[], day: boolean, skyBand = '#d8dadf', warmStrip = '#ebd3bb') => {
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 128
    const c = canvas.getContext('2d')!
    const sky = c.createLinearGradient(0, 0, 0, 128)
    palette.forEach((color, i) => sky.addColorStop(i / (palette.length - 1), color))
    c.fillStyle = sky
    c.fillRect(0, 0, 256, 128)
    // Brushed-silver architectural ceiling rails & ONE warm champagne hero reflection strip
    c.fillStyle = skyBand
    c.fillRect(42, 36, 56, 3)
    c.fillRect(148, 36, 56, 3)
    c.fillStyle = warmStrip
    c.fillRect(104, 34, 34, 4)
    // City skyline silhouettes & window reflections along the horizon
    c.fillStyle = day ? '#b8cde0' : '#6e727a'
    for (const [x, y, h] of [
      [12, 58, 14],
      [26, 52, 18],
      [38, 56, 14],
      [96, 44, 28],
      [114, 52, 20],
      [130, 55, 16],
      [182, 48, 22],
      [216, 48, 24],
      [234, 60, 12],
    ]) {
      c.fillRect(x, y, 6, h)
    }
    c.fillStyle = day ? '#e8f4ff' : '#5ce1e6'
    c.fillRect(64, 56, 10, 4)
    c.fillRect(196, 54, 14, 4)
    const map = new T.CanvasTexture(canvas)
    map.colorSpace = T.SRGBColorSpace
    const target = pmrem.fromEquirectangular(map)
    map.dispose()
    return target
  }
  const night = make(['#121622', '#2d3340', '#485060', '#1e222c', '#11141b'], false)
  const day = make(['#6498cc', '#b2d4ec', '#ebf4fc', '#788696', '#424b58'], true, '#f6f9fd', '#f9f1e4')
  const dayInterior = make(['#6e7b8c', '#b4c9df', '#eef4fa', '#76808e', '#48505c'], true, '#f8fbff', '#fff4e2')
  const dawn = make(['#3a4a78', '#a6768c', '#f4be8c', '#584e62', '#282636'], false, '#f2dcd0', '#ffd6a8')
  const dusk = make(['#282b56', '#8c506a', '#eb8452', '#46384e', '#201e2c'], false, '#e0bcb0', '#f6b286')
  pmrem.dispose()
  return {
    forPhase: (phase: DayPhase) => {
      if (phase === 'día') return day.texture
      if (phase === 'amanecer') return dawn.texture
      if (phase === 'atardecer') return dusk.texture
      return night.texture
    },
    forFloor: (phase: DayPhase) => {
      if (phase === 'día') return dayInterior.texture
      if (phase === 'amanecer') return dawn.texture
      if (phase === 'atardecer') return dusk.texture
      return night.texture
    },
    dispose() {
      night.dispose()
      day.dispose()
      dayInterior.dispose()
      dawn.dispose()
      dusk.dispose()
    },
  }
}

export function makeFinishMaps() {
  const aoCanvas = document.createElement('canvas')
  aoCanvas.width = aoCanvas.height = 96
  const a = aoCanvas.getContext('2d')!
  const fade = a.createRadialGradient(48, 48, 13, 48, 48, 48)
  fade.addColorStop(0, '#000000c9')
  fade.addColorStop(.6, '#08090ca8')
  fade.addColorStop(1, '#08090c00')
  a.fillStyle = fade
  a.fillRect(0, 0, 96, 96)
  const ao = new T.CanvasTexture(aoCanvas)

  // High-resolution 512x512 honed architectural slate-concrete slab texture with fine metallic silver joints
  const slabCanvas = document.createElement('canvas')
  slabCanvas.width = slabCanvas.height = 512
  const s = slabCanvas.getContext('2d')!
  s.fillStyle = '#5e646f'
  s.fillRect(0, 0, 512, 512)
  const step = 128
  for (let y = 0; y < 512; y += step) {
    for (let x = 0; x < 512; x += step) {
      const v = 112 + ((x * 7 + y * 13) % 14)
      const grad = s.createLinearGradient(x, y, x + step, y + step)
      grad.addColorStop(0, `rgb(${v},${v + 2},${v + 6})`)
      grad.addColorStop(0.5, `rgb(${v + 7},${v + 9},${v + 13})`)
      grad.addColorStop(1, `rgb(${v - 3},${v - 1},${v + 3})`)
      s.fillStyle = grad
      s.fillRect(x + 2, y + 2, step - 4, step - 4)
      // Subtle micro-bevel edge highlight along each slab
      s.strokeStyle = 'rgba(232, 236, 244, 0.22)'
      s.lineWidth = 1
      s.strokeRect(x + 2.5, y + 2.5, step - 5, step - 5)
    }
  }
  // Fine architectural joint grooves + brushed-silver micro-inlay at intersections
  s.strokeStyle = '#434852'
  s.lineWidth = 3
  for (let i = 0; i <= 512; i += step) {
    s.beginPath()
    s.moveTo(i, 0)
    s.lineTo(i, 512)
    s.moveTo(0, i)
    s.lineTo(512, i)
    s.stroke()
  }
  s.fillStyle = 'rgba(232, 228, 222, 0.44)'
  for (let y = 0; y <= 512; y += step) {
    for (let x = 0; x <= 512; x += step) {
      s.fillRect(x - 4, y - 1, 8, 2)
      s.fillRect(x - 1, y - 4, 2, 8)
    }
  }
  const slab = new T.CanvasTexture(slabCanvas)
  slab.colorSpace = T.SRGBColorSpace
  slab.wrapS = slab.wrapT = T.RepeatWrapping
  slab.repeat.set(7, 4.6)
  slab.anisotropy = 4

  // Matching 512x512 roughness map: satin honed stone on tiles, matte in joints
  const roughCanvas = document.createElement('canvas')
  roughCanvas.width = roughCanvas.height = 512
  const r = roughCanvas.getContext('2d')!
  r.fillStyle = '#686868'
  r.fillRect(0, 0, 512, 512)
  for (let y = 0; y < 512; y += step) {
    for (let x = 0; x < 512; x += step) {
      const shade = 92 + ((x * 19 + y * 11) % 26)
      r.fillStyle = `rgb(${shade},${shade},${shade})`
      r.fillRect(x + 3, y + 3, step - 6, step - 6)
    }
  }
  r.strokeStyle = '#e8e8e8'
  r.lineWidth = 4
  for (let i = 0; i <= 512; i += step) {
    r.beginPath()
    r.moveTo(i, 0)
    r.lineTo(i, 512)
    r.moveTo(0, i)
    r.lineTo(512, i)
    r.stroke()
  }
  const roughness = new T.CanvasTexture(roughCanvas)
  roughness.wrapS = roughness.wrapT = T.RepeatWrapping
  roughness.repeat.set(9, 6)
  roughness.anisotropy = 4

  return {
    ao,
    slab,
    roughness,
    dispose() {
      ao.dispose()
      slab.dispose()
      roughness.dispose()
    },
  }
}

export function makeReflections(parent: T.Group, glow: T.Texture, includeBrain: boolean) {
  const group = new T.Group()
  parent.add(group)
  const geometry = new T.PlaneGeometry(1, 1)

  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')!
  const strip = ctx.createLinearGradient(0, 0, 0, 128)
  strip.addColorStop(0, '#ffffff00')
  strip.addColorStop(.36, '#ffffff28')
  strip.addColorStop(.72, '#ffffffc4')
  strip.addColorStop(1, '#ffffff00')
  ctx.fillStyle = strip
  ctx.save()
  ctx.transform(1, 0, 0, -1, 0, 128)
  ctx.fillRect(20, 8, 88, 108)
  ctx.restore()
  const mirroredStrip = new T.CanvasTexture(c)

  type MirrorKind = 'screen' | 'rail' | 'highlight' | 'signature' | 'equipment'
  interface MirrorSpec {
    kind: MirrorKind
    x: number
    z: number
    w: number
    length: number
    turn: number
    baseOpacity: number
    currentHex: string
    visible: boolean
  }
  const stripSpecs: MirrorSpec[] = []
  const glowSpecs: MirrorSpec[] = []
  const pushMirror = (
    kind: MirrorKind,
    x: number,
    z: number,
    w: number,
    length: number,
    color: string,
    map: T.Texture,
    turn = 0,
    baseOpacity = .22,
  ) => {
    const target = map === mirroredStrip ? stripSpecs : glowSpecs
    const idx = target.length
    target.push({ kind, x, z, w, length, turn, baseOpacity, currentHex: color, visible: true })
    return idx
  }

  // 1. Workstation screen floor reflections
  const screenIndices = queues.map(queue => {
    const { desk: [x, z], side, accent } = cast[queue]
    return pushMirror('screen', x, z + side * 1.05, .58, 1.72, accent, mirroredStrip, side < 0 ? Math.PI : 0, .22)
  })
  // 2. Central brain & champagne hero light floor reflections
  const signatureIdx = includeBrain ? pushMirror('signature', brainReserve[0], brainReserve[2] + .88, 1.35, 2.45, '#74d8f0', glow, 0, .30) : -1
  for (const z of [-1.85, .95]) pushMirror('rail', -2.20, z + .38, 7.8, 1.05, '#d4d8e0', glow, 0, .22)
  pushMirror('highlight', consoleCenter[0] + .32, 1.36, 3.25, 2.55, '#ebd3bb', glow, 0, .30)

  // 3. Equipment & installation floor reflections across all 4 zones
  const localDefaults = ['#5ce1e6', '#a78bfa', '#ebd3bb'] as const
  const localIndices = [-0.74, 0, 0.74].map((dx, i) =>
    pushMirror('equipment', localAnchor[0] + dx, localAnchor[2] + .85, .95, 1.65, localDefaults[i], mirroredStrip, 0, .26),
  )
  const equipmentDefs: [number, number, number, number, string, T.Texture, number, number][] = [
    [-7.20, -3.75, 1.25, 2.15, '#5ce1e6', mirroredStrip, 0, .28],
    [-5.96, -3.75, 1.25, 2.15, '#8ab4f8', mirroredStrip, 0, .26],
    [-4.72, -3.75, 1.25, 2.15, '#ebd3bb', mirroredStrip, 0, .26],
    [COMPUTE_CORE_POS[0], COMPUTE_CORE_POS[2] + .95, 2.25, 2.25, '#5ce1e6', glow, 0, .28],
    [ANALYSIS_TABLE_POS[0], ANALYSIS_TABLE_POS[2] + .55, 2.10, 1.85, '#ebd3bb', glow, 0, .28],
    [mutationAnchor[0], mutationAnchor[2], 2.15, 2.15, '#74d8f0', glow, 0, .30],
    [DATA_WALL_POS[0] - 1.35, DATA_WALL_POS[2] - .55, 1.85, 2.25, '#5ce1e6', mirroredStrip, -0.35, .28],
    [DATA_WALL_POS[0], DATA_WALL_POS[2] - .75, 2.05, 2.35, '#ebd3bb', mirroredStrip, 0, .30],
    [DATA_WALL_POS[0] + 1.35, DATA_WALL_POS[2] - .55, 1.85, 2.25, '#a78bfa', mirroredStrip, 0.35, .28],
    [MEETING_POS[0], MEETING_POS[2], 2.40, 2.20, '#d8e4f0', glow, 0, .22],
    [balconyLampPos[0], balconyLampPos[2], 2.10, 2.10, '#ebd3bb', glow, 0, .24],
    [5.40, -5.65, 3.60, 1.95, '#d8dce4', glow, 0, .22],
  ]
  for (const args of equipmentDefs) pushMirror('equipment', ...args)

  const makeReflectMat = (map: T.Texture) =>
    new T.MeshBasicMaterial({
      map,
      color: '#ffffff',
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: T.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      fog: false,
    })

  const stripMat = makeReflectMat(mirroredStrip)
  const glowMat = makeReflectMat(glow)
  const stripInst = new T.InstancedMesh(geometry, stripMat, stripSpecs.length)
  const glowInst = new T.InstancedMesh(geometry, glowMat, glowSpecs.length)
  stripInst.userData.dynamic = true
  glowInst.userData.dynamic = true
  stripInst.frustumCulled = false
  glowInst.frustumCulled = false

  const dummy = new T.Object3D()
  const tmpColor = new T.Color()
  const initInst = (inst: T.InstancedMesh, specs: MirrorSpec[]) => {
    specs.forEach((spec, i) => {
      dummy.rotation.set(-Math.PI / 2, 0, spec.turn)
      dummy.position.set(spec.x, .0035, spec.z)
      dummy.scale.set(spec.w, spec.length, 1)
      dummy.updateMatrix()
      inst.setMatrixAt(i, dummy.matrix)
      inst.setColorAt(i, tmpColor.set(spec.currentHex).multiplyScalar(spec.baseOpacity))
    })
    inst.instanceMatrix.needsUpdate = true
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true
    inst.computeBoundingSphere()
    group.add(inst)
  }
  initInst(stripInst, stripSpecs)
  initInst(glowInst, glowSpecs)

  // 4. Small low-resolution real-time planar Reflector ONLY under the central console in High (Alta) quality (disabled in Day so bright sky never blooms)
  const reflectorGeo = new T.PlaneGeometry(6.8, 3.1)
  const consoleReflector = new Reflector(reflectorGeo, {
    clipBias: 0.003,
    textureWidth: 128,
    textureHeight: 128,
    color: 0x16181e,
  })
  consoleReflector.rotation.x = -Math.PI / 2
  consoleReflector.position.set(consoleCenter[0] - .35, .0042, consoleCenter[2] + .15)
  consoleReflector.userData.dynamic = true
  // Restrict the reflector's virtual camera to Layer 1 (console, brain, characters, hero lights) and throttle updates when camera is steady
  consoleReflector.camera.layers.set(1)
  let reflectorFrame = 0
  let lastCamHash = ''
  const origReflectorBefore = consoleReflector.onBeforeRender
  consoleReflector.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    const me = camera.matrixWorld.elements
    const camHash = `${me[12].toFixed(3)},${me[13].toFixed(3)},${me[14].toFixed(3)},${me[0].toFixed(3)},${me[5].toFixed(3)},${me[10].toFixed(3)}`
    const moved = camHash !== lastCamHash
    lastCamHash = camHash
    reflectorFrame++
    if (!moved && reflectorFrame > 2 && reflectorFrame % 4 !== 0) return
    const prevCalls = renderer.info.render.calls
    const prevTris = renderer.info.render.triangles
    const prevLines = renderer.info.render.lines
    const prevPoints = renderer.info.render.points
    origReflectorBefore.call(this, renderer, scene, camera, geometry, material, group)
    renderer.info.render.calls += prevCalls
    renderer.info.render.triangles += prevTris
    renderer.info.render.lines += prevLines
    renderer.info.render.points += prevPoints
  }
  const refMat = consoleReflector.material as T.ShaderMaterial
  refMat.transparent = true
  refMat.depthWrite = false
  refMat.blending = T.AdditiveBlending
  group.add(consoleReflector)

  let enabled = true
  let isHighQuality = true
  let currentPhase: DayPhase = 'noche'
  const syncReflector = () => {
    consoleReflector.visible = enabled && isHighQuality && currentPhase !== 'día'
  }
  const phaseOpacity = (spec: MirrorSpec, phase: DayPhase) => {
    const day = phase === 'día'
    const twilight = phase === 'amanecer' || phase === 'atardecer'
    if (spec.kind === 'rail') return day ? .08 : twilight ? .18 : .28
    if (spec.kind === 'screen') return day ? .06 : twilight ? .15 : .22
    if (spec.kind === 'highlight') return day ? .06 : twilight ? .18 : .28
    if (spec.kind === 'signature') return day ? .16 : twilight ? .24 : .30
    return spec.baseOpacity * (day ? .26 : twilight ? .62 : 1.0)
  }
  return {
    phase(phase: DayPhase) {
      currentPhase = phase
      highlights(phase)
      syncReflector()
    },
    sources(people: Record<Queue, FigureState>, localServers: LocalServerState[] = []) {
      let matrixDirty = false
      let colorDirty = false
      queues.forEach((queue, i) => {
        const idx = screenIndices[i]
        const spec = stripSpecs[idx]
        const pose = people[queue].pose
        const nextVisible = pose !== 'absent' && pose !== 'sleep'
        const nextHex = pose === 'attention' ? '#ffb000' : cast[queue].accent
        if (nextVisible !== spec.visible) {
          spec.visible = nextVisible
          dummy.rotation.set(-Math.PI / 2, 0, spec.turn)
          dummy.position.set(spec.x, .0035, spec.z)
          dummy.scale.set(nextVisible ? spec.w : 0, nextVisible ? spec.length : 0, nextVisible ? 1 : 0)
          dummy.updateMatrix()
          stripInst.setMatrixAt(idx, dummy.matrix)
          matrixDirty = true
        }
        if (nextHex !== spec.currentHex) {
          spec.currentHex = nextHex
          stripInst.setColorAt(idx, tmpColor.set(nextHex).multiplyScalar(phaseOpacity(spec, currentPhase)))
          colorDirty = true
        }
      })
      localIndices.forEach((idx, i) => {
        const spec = stripSpecs[idx]
        const srv = localServers[i]
        const nextHex = srv?.needsYou ? '#ffb000' : localDefaults[i]
        if (nextHex !== spec.currentHex) {
          spec.currentHex = nextHex
          stripInst.setColorAt(idx, tmpColor.set(nextHex).multiplyScalar(phaseOpacity(spec, currentPhase)))
          colorDirty = true
        }
      })
      if (matrixDirty) stripInst.instanceMatrix.needsUpdate = true
      if (colorDirty && stripInst.instanceColor) stripInst.instanceColor.needsUpdate = true
    },
    update(elapsed: number, reduced: boolean) {
      if (signatureIdx >= 0) {
        const base = currentPhase === 'día' ? .16 : currentPhase === 'noche' ? .30 : .24
        const op = reduced ? base : base + .04 * Math.sin(elapsed * 1.9635)
        glowInst.setColorAt(signatureIdx, tmpColor.set('#74d8f0').multiplyScalar(op))
        if (glowInst.instanceColor) glowInst.instanceColor.needsUpdate = true
      }
    },
    quality(active: boolean, highQuality = true) {
      enabled = group.visible = active
      isHighQuality = highQuality
      syncReflector()
    },
    get enabled() {
      return enabled
    },
    dispose() {
      geometry.dispose()
      reflectorGeo.dispose()
      consoleReflector.getRenderTarget().dispose()
      refMat.dispose()
      mirroredStrip.dispose()
      stripMat.dispose()
      glowMat.dispose()
      stripInst.dispose()
      glowInst.dispose()
    },
  }
  function highlights(phase: DayPhase) {
    stripSpecs.forEach((spec, i) => {
      stripInst.setColorAt(i, tmpColor.set(spec.currentHex).multiplyScalar(phaseOpacity(spec, phase)))
    })
    glowSpecs.forEach((spec, i) => {
      glowInst.setColorAt(i, tmpColor.set(spec.currentHex).multiplyScalar(phaseOpacity(spec, phase)))
    })
    if (stripInst.instanceColor) stripInst.instanceColor.needsUpdate = true
    if (glowInst.instanceColor) glowInst.instanceColor.needsUpdate = true
  }
}

export function makeRackIndicators(parent: T.Group) {
  const group = new T.Group()
  parent.add(group)
  const glassGeo = new T.CylinderGeometry(.046, .046, 1.98, 10)
  const feedGeo = new T.CylinderGeometry(.026, .026, 1.94, 8)
  const indicatorGeo = new T.BoxGeometry(.36, .016, .024)
  const glassMat = new T.MeshStandardMaterial({
    color: '#6798b0',
    roughness: .12,
    metalness: .35,
    transparent: true,
    opacity: .38,
    depthWrite: false,
  })
  const tubes = new T.InstancedMesh(glassGeo, glassMat, 6)
  const liquidMaterial = new T.MeshBasicMaterial({ color: '#ffffff' })
  const liquid = new T.InstancedMesh(feedGeo, liquidMaterial, 6)
  const leds = new T.InstancedMesh(indicatorGeo, liquidMaterial, 24)
  const signGeo = new T.PlaneGeometry(.68, .14)
  const labels: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>[] = []
  const root = new T.Matrix4()
  const nodes = ['qwen', 'llama', 'libre'] as const
  const color = new T.Color()
  const canvas = document.createElement('canvas')
  canvas.width = 384
  canvas.height = 88
  const labelMaps = nodes.map((name, index) => {
    const image = canvas.cloneNode() as HTMLCanvasElement
    const map = new T.CanvasTexture(image)
    map.colorSpace = T.SRGBColorSpace
    const x = [-7.2, -5.96, -4.72][index]
    const label = new T.Mesh(signGeo, new T.MeshBasicMaterial({ map }))
    label.position.set(x, 2.38, -4.41)
    label.userData.dynamic = true
    labels.push(label)
    group.add(label)
    return { name, map, context: image.getContext('2d')! }
  })
  for (const [i, x] of [-7.2, -5.96, -4.72].entries()) {
    for (const [offset, dx] of [-.294, .294].entries()) {
      root.makeTranslation(x + dx, 1.24, -4.375)
      tubes.setMatrixAt(i * 2 + offset, root)
      root.makeTranslation(x + dx, 1.24, -4.375)
      liquid.setMatrixAt(i * 2 + offset, root)
    }
    for (let k = 0; k < 8; k++) {
      leds.setMatrixAt(i * 8 + k, root.makeTranslation(x, .36 + .245 * k, -4.415))
    }
  }
  group.add(tubes, liquid, leds)
  let signature = ''
  return {
    update(local: LocalServerState[], simActive = false) {
      const next = nodes.map((_, i) => local[i])
      const sig =
        `${simActive ? 'sim' : 'live'}:` +
        next
          .map(state =>
            state
              ? `${state.name}|${state.working}|${state.pending}|${state.online}|${state.needsYou ? 1 : 0}|${state.simulated ? 1 : 0}|${state.model ?? ''}`
              : '—',
          )
          .join('/')
      if (sig === signature) return
      signature = sig
      next.forEach((state, i) => {
        const needsYou = Boolean(state?.needsYou)
        const working = simActive && !state?.simulated ? [3, 2, 1][i] : (state?.working ?? 0)
        const pending = simActive && !state?.simulated ? [1, 1, 2][i] : (state?.pending ?? 0)
        const hot = needsYou ? '#FFB000' : ['#5CE1E6', '#8AB4F8', '#EBD3BB'][i]
        const warm = needsYou ? '#B87D00' : ['#2A8CA0', '#4A6FA5', '#8C7D70'][i]
        const ready = (simActive && !state?.simulated) ? true : state?.online === true
        liquid.setColorAt(i * 2, color.set(needsYou ? '#FFB000' : working ? hot : ready ? '#48CAE4' : '#1E2D38'))
        liquid.setColorAt(i * 2 + 1, color.set(needsYou ? '#FFB000' : working ? hot : ready ? '#38A3B8' : '#1E2D38'))
        const activeBlades = needsYou ? 6 : working > 0 ? Math.min(8, 3 + working * 2) : ready ? 3 : 0
        for (let k = 0; k < 8; k++) {
          leds.setColorAt(
            i * 8 + k,
            color.set(k < activeBlades ? hot : k < activeBlades + pending + 1 ? warm : '#181A20'),
          )
        }
        const { context: c, map, name } = labelMaps[i]
        const displayName = state?.name ?? name
        c.fillStyle = '#090A0D'
        c.fillRect(0, 0, 384, 88)
        c.strokeStyle = needsYou ? '#FFB000' : '#3E4047'
        c.lineWidth = 3
        c.strokeRect(3, 3, 378, 82)
        c.fillStyle = hot
        c.fillRect(12, 12, 6, 64)
        c.fillStyle = '#EDEAE5'
        c.font = '700 26px "JetBrains Mono", monospace'
        c.fillText((state?.model || (state ? displayName : 'No model')).toUpperCase(), 28, 36, 230)
        c.fillStyle = needsYou ? '#FFB000' : '#EBD3BB'
        c.font = '600 18px "JetBrains Mono", monospace'
        if (needsYou) c.fillText('NEEDS YOU', 262, 34, 110)
        c.fillStyle = needsYou ? '#FFE066' : '#B8C4D0'
        c.font = '500 19px "JetBrains Mono", monospace'
        c.fillText(
          needsYou
            ? `NEEDS YOU · ${working} RUN · ${pending} QUEUED`
            : state || simActive
              ? `${working} RUNNING · ${pending} QUEUED`
              : 'NO READING',
          28,
          68,
          342,
        )
        map.needsUpdate = true
      })
      if (liquid.instanceColor) liquid.instanceColor.needsUpdate = true
      if (leds.instanceColor) leds.instanceColor.needsUpdate = true
    },
    dispose() {
      tubes.dispose()
      liquid.dispose()
      leds.dispose()
      glassGeo.dispose()
      glassMat.dispose()
      feedGeo.dispose()
      indicatorGeo.dispose()
      liquidMaterial.dispose()
      signGeo.dispose()
      labels.forEach(label => label.material.dispose())
      labelMaps.forEach(entry => entry.map.dispose())
    },
  }
}
