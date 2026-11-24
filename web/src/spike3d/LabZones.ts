import * as T from 'three'
import { mutationScore } from './labData'
import type { OfficeLab } from '../api'
import type { LabInstrumentId } from './Camera'
import {
  ANALYSIS_TABLE_POS,
  COMPUTE_CORE_POS,
  DATA_WALL_POS,
  archiveAnchor,
  brainReserve,
  localAnchor,
  mutationAnchor,
  scopeAnchor,
} from './LabLayout'
import { mergeBakedGeometries, mergeColoredParts, type ColoredGeometryPart } from './Batch'
import type { LocalServerState } from './localState'
import type { DayPhase } from './Period'

/** Sector colors. Amber #FFB000 is reserved for "te necesita" and never appears here. */
export const SECTOR_COLOR = {
  qa: '#6EE7B7',
  computo: '#5CE1E6',
  local: '#A78BFA',
  mando: '#EBD3BB',
} as const
export type Sector = keyof typeof SECTOR_COLOR

export interface InstrumentInfo {
  id: LabInstrumentId
  code: string
  name: string
  use: string
  sector: Sector
  /** Base of the sign: world position just above the machine. */
  sign: readonly [number, number, number]
}

/** One source of truth for the permanent signs, the hover chip and (later) the equipment bar. */
export const INSTRUMENTS: readonly InstrumentInfo[] = [
  { id: 'mutacion', code: '01', name: 'MUTATION', use: 'Proves the tests can fail', sector: 'qa',
    sign: [mutationAnchor[0] - .15, 2.48, mutationAnchor[2] + .1] },
  { id: 'local', code: '02', name: 'LOCAL ROOM', use: 'Models on this machine', sector: 'local',
    sign: [localAnchor[0] - .45, 1.98, localAnchor[2] + .55] },
  { id: 'osciloscopio', code: '03', name: 'OSCILLOSCOPE', use: 'Pulse of the agents', sector: 'qa',
    sign: [scopeAnchor[0] - .10, 2.42, scopeAnchor[2] - .30] },
  { id: 'archivo', code: '04', name: 'ARCHIVE', use: 'Traces of every task', sector: 'local',
    sign: [archiveAnchor[0] - .10, 2.38, archiveAnchor[2] - .10] },
  { id: 'supercomputador', code: '05', name: 'REACTOR', use: 'Run queue', sector: 'computo',
    sign: [COMPUTE_CORE_POS[0] - .15, 2.98, COMPUTE_CORE_POS[2] + .15] },
  { id: 'mesa-holografica', code: '06', name: 'A/B TABLE', use: 'Compares two agents', sector: 'computo',
    sign: [ANALYSIS_TABLE_POS[0] - .55, 1.72, ANALYSIS_TABLE_POS[2] + .25] },
  { id: 'cerebro', code: '07', name: 'BRAIN', use: 'Who delegates to whom', sector: 'mando',
    sign: [brainReserve[0] + .22, 2.75, brainReserve[2]] },
  { id: 'muro-curvo', code: '08', name: 'WALL', use: 'State of the team', sector: 'mando',
    sign: [DATA_WALL_POS[0] + .12, 2.65, DATA_WALL_POS[2] - .55] },
]

export interface ZoneReadings {
  lab: OfficeLab | null
  localServers: readonly LocalServerState[]
  /** null = nobody has read it: the sign says «—», never zero. */
  traceCount: number | null
  running: number | null
  queued: number | null
  activeAgents: number | null
  orchestrations: number | null
  review: number | null
}

/** Live figure for a sign. Without a reading it says "—": a sign never invents a number. */
export function signReading(id: LabInstrumentId, r: ZoneReadings): string {
  switch (id) {
    case 'mutacion':
      return mutationScore(r.lab)
    case 'local':
      // `online` also turns true when a task needs review, so it does not prove a server is up: count work instead
      if (!r.localServers.length) return '—'
      return `${r.localServers.reduce((n, s) => n + s.working, 0)} running · ${r.localServers.reduce((n, s) => n + s.pending, 0)} queued`
    case 'osciloscopio':
      if (r.activeAgents === null) return '—'
      return r.activeAgents === 1 ? '1 active agent' : `${r.activeAgents} active agents`
    case 'archivo':
      return r.traceCount === null ? '—' : `${r.traceCount} ${r.traceCount === 1 ? 'delivery' : 'deliveries'}`
    case 'supercomputador':
      return r.running === null || r.queued === null ? '—' : `${r.running} running · ${r.queued} queued`
    case 'mesa-holografica':
      return ''
    case 'cerebro':
      if (r.orchestrations === null) return '—'
      return r.orchestrations ? `${r.orchestrations} ${r.orchestrations === 1 ? 'plan' : 'plans'} running` : 'no delegation'
    case 'muro-curvo':
      return r.review === null ? '—' : `${r.review} to decide`
  }
}

interface Platform {
  sector: Sector
  x: number
  z: number
  w: number
  d: number
}

const PLATFORMS: readonly Platform[] = [
  { sector: 'qa', x: mutationAnchor[0], z: mutationAnchor[2], w: 3.1, d: 2.9 },
  { sector: 'local', x: localAnchor[0], z: localAnchor[2] + .05, w: 3.4, d: 2.3 },
  { sector: 'qa', x: scopeAnchor[0], z: scopeAnchor[2], w: 3.3, d: 2.9 },
  { sector: 'local', x: archiveAnchor[0] + .05, z: archiveAnchor[2] + .05, w: 2.5, d: 2.3 },
  { sector: 'computo', x: -4.35, z: -4.1, w: 6.3, d: 3.5 },
  { sector: 'mando', x: -.45, z: -.5, w: 7.1, d: 3.5 },
  { sector: 'mando', x: 5.2, z: -1.95, w: 5.2, d: 4.1 },
]

const CHAMFER = .42
const TRIM = .07

/** Chamfered outline, counter-clockwise seen from above. */
function outline({ w, d }: Platform, inset: number): [number, number][] {
  const x = w / 2 - inset
  const z = d / 2 - inset
  const c = CHAMFER - inset * .41
  return [[-x + c, -z], [x - c, -z], [x, -z + c], [x, z - c], [x - c, z], [-x + c, z], [-x, z - c], [-x, -z + c]]
}

function shape(points: [number, number][]) {
  return new T.Shape(points.map(([x, z]) => new T.Vector2(x, -z)))
}

function flat(source: T.Shape, x: number, y: number, z: number, color: string): ColoredGeometryPart {
  return {
    geometry: new T.ShapeGeometry(source),
    position: [x, y, z],
    rotation: [-Math.PI / 2, 0, 0],
    color,
    disposeSource: true,
  }
}

/** World width of a sign at a camera distance: constant on screen between two limits. */
export const signWidth = (depth: number) => Math.min(2.05, Math.max(.36, depth * .088))

const CELL_W = 512
const CELL_H = 160
const COLS = 2
const ROWS = INSTRUMENTS.length / COLS

export function createLabZones(parent: T.Group, glowMap: T.Texture) {
  const group = new T.Group()
  group.name = 'caos-lab-zones'
  group.userData.dynamic = true
  parent.add(group)

  // 1 draw call: light pools painted on the floor (the baked floor ignores dynamic lights)
  const pools = mergeGlow()
  const poolMat = new T.MeshBasicMaterial({
    map: glowMap,
    vertexColors: true,
    transparent: true,
    opacity: .62,
    blending: T.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  })
  const poolMesh = new T.Mesh(pools, poolMat)
  poolMesh.renderOrder = 1
  group.add(poolMesh)

  // 1 draw call: sector deck luminous outlines on the floor
  const trims: ColoredGeometryPart[] = []
  for (const p of PLATFORMS) {
    const ring = shape(outline(p, 0))
    ring.holes.push(shape(outline(p, TRIM)))
    trims.push(flat(ring, p.x, .021, p.z, SECTOR_COLOR[p.sector]))
  }
  const trimGeo = mergeColoredParts(trims)
  const trimMat = new T.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: .78,
    depthWrite: false,
    toneMapped: false,
    side: T.DoubleSide,
  })
  const trimMesh = new T.Mesh(trimGeo, trimMat)
  trimMesh.renderOrder = 2
  group.add(trimMesh)

  function mergeGlow() {
    const color = new T.Color()
    const plane = new T.PlaneGeometry(1, 1)
    const merged = mergeBakedGeometries(PLATFORMS.map(p => ({
      geometry: plane,
      position: [p.x, .016, p.z] as [number, number, number],
      rotation: [-Math.PI / 2, 0, 0] as [number, number, number],
      scale: [p.w * 1.5, p.d * 1.5, 1] as [number, number, number],
    })))
    plane.dispose()
    const colors = new Float32Array(merged.getAttribute('position').count * 3)
    PLATFORMS.forEach((p, i) => {
      color.set(SECTOR_COLOR[p.sector])
      for (let v = 0; v < 4; v++) color.toArray(colors, (i * 4 + v) * 3)
    })
    merged.setAttribute('color', new T.BufferAttribute(colors, 3))
    return merged
  }

  // 1 draw call: the 8 permanent signs. Yaw-billboarded, with a screen-size floor so they read from the overview
  const canvas = document.createElement('canvas')
  canvas.width = CELL_W * COLS
  canvas.height = CELL_H * ROWS
  const ctx = canvas.getContext('2d')!
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  const signGeo = new T.BufferGeometry()
  {
    const centers: number[] = []
    const corners: number[] = []
    const uvs: number[] = []
    const index: number[] = []
    INSTRUMENTS.forEach((item, i) => {
      const u = (i % COLS) / COLS
      const v = 1 - (Math.floor(i / COLS) + 1) / ROWS
      for (const [cx, cy] of [[-.5, 0], [.5, 0], [.5, 1], [-.5, 1]]) {
        centers.push(item.sign[0], item.sign[1] + .18, item.sign[2])
        corners.push(cx, cy)
        uvs.push(u + (cx + .5) / COLS, v + cy / ROWS)
      }
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
    })
    signGeo.setAttribute('position', new T.Float32BufferAttribute(centers, 3))
    signGeo.setAttribute('corner', new T.Float32BufferAttribute(corners, 2))
    signGeo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
    signGeo.setIndex(index)
  }
  const signMat = new T.ShaderMaterial({
    uniforms: { map: { value: texture }, aspect: { value: CELL_H / CELL_W } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      attribute vec2 corner;
      uniform float aspect;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
        float width = clamp(-mv.z * 0.088, 0.36, 2.05);
        mv.xy += vec2(corner.x * width, corner.y * width * aspect);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D map;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(map, vUv);
        if (c.a < 0.02) discard;
        gl_FragColor = c;
        #include <colorspace_fragment>
      }`,
  })
  const signMesh = new T.Mesh(signGeo, signMat)
  signMesh.frustumCulled = false
  signMesh.renderOrder = 12
  group.add(signMesh)

  let signature = ''
  let hovered: LabInstrumentId | null = null
  let disposed = false
  let readings: ZoneReadings = {
    lab: null, localServers: [], traceCount: null, running: null, queued: null, activeAgents: null, orchestrations: null, review: null,
  }

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.textBaseline = 'alphabetic'
    INSTRUMENTS.forEach((item, i) => {
      const x = (i % COLS) * CELL_W
      const y = Math.floor(i / COLS) * CELL_H
      const color = SECTOR_COLOR[item.sector]
      const hot = hovered === item.id
      ctx.fillStyle = hot ? 'rgba(14, 18, 26, .97)' : 'rgba(7, 9, 14, .92)'
      ctx.fillRect(x + 6, y + 6, CELL_W - 12, CELL_H - 12)
      ctx.strokeStyle = color
      ctx.globalAlpha = hot ? 1 : .72
      ctx.lineWidth = hot ? 5 : 3
      ctx.strokeRect(x + 6, y + 6, CELL_W - 12, CELL_H - 12)
      ctx.globalAlpha = 1
      ctx.fillStyle = color
      ctx.fillRect(x + 6, y + 6, 12, CELL_H - 12)
      ctx.textAlign = 'left'
      ctx.font = '700 60px "JetBrains Mono", monospace'
      ctx.fillStyle = '#F4F1EC'
      ctx.fillText(item.name, x + 34, y + 74, CELL_W - 124)
      ctx.textAlign = 'right'
      ctx.font = '600 34px "JetBrains Mono", monospace'
      ctx.fillStyle = color
      ctx.fillText(item.code, x + CELL_W - 26, y + 62)
      ctx.textAlign = 'left'
      ctx.font = '600 37px "JetBrains Mono", monospace'
      ctx.fillStyle = color
      ctx.fillText(signReading(item.id, readings) || item.use, x + 34, y + 128, CELL_W - 60)
    })
    texture.needsUpdate = true
  }
  draw()
  void document.fonts?.load('700 60px "JetBrains Mono"', 'MUTATION 01').then(() => { if (!disposed) draw() }, () => {})

  return {
    update(next: ZoneReadings) {
      const sig = INSTRUMENTS.map(item => signReading(item.id, next)).join('|')
      if (sig === signature) return
      signature = sig
      readings = next
      draw()
    },
    /** The sign under a screen point, using the same size rule as the vertex shader. */
    hit(camera: T.PerspectiveCamera, px: number, py: number, width: number, height: number): LabInstrumentId | null {
      if (!signMesh.visible) return null
      let best: LabInstrumentId | null = null
      let nearest = Infinity
      for (const item of INSTRUMENTS) {
        const v = new T.Vector3(item.sign[0], item.sign[1] + .18, item.sign[2]).applyMatrix4(camera.matrixWorldInverse)
        const depth = -v.z
        if (depth <= camera.near || depth >= nearest) continue
        const w = signWidth(depth)
        const low = new T.Vector3(v.x - w / 2, v.y, v.z).applyMatrix4(camera.projectionMatrix)
        const high = new T.Vector3(v.x + w / 2, v.y + w * (CELL_H / CELL_W), v.z).applyMatrix4(camera.projectionMatrix)
        const x = (px / width) * 2 - 1
        const y = 1 - (py / height) * 2
        if (x < low.x || x > high.x || y < low.y || y > high.y) continue
        nearest = depth
        best = item.id
      }
      return best
    },
    /** Returns true when the highlighted sign changed and the scene must repaint. */
    hover(id: LabInstrumentId | null) {
      if (id === hovered) return false
      hovered = id
      draw()
      return true
    },
    /** Hide floating signs in clean public/video mode, show in interactive mode. */
    setSignsVisible(visible: boolean) {
      signMesh.visible = visible
    },
    /** Restrain additive floor glow pools in daylight so bright surfaces never wash out. */
    phase(time: DayPhase) {
      poolMat.opacity = time === 'día' ? .26 : time === 'noche' ? .62 : .42
      trimMat.opacity = time === 'día' ? .92 : time === 'noche' ? .78 : .85
    },
    dispose() {
      disposed = true
      pools.dispose()
      poolMat.dispose()
      trimGeo.dispose()
      trimMat.dispose()
      signGeo.dispose()
      signMat.dispose()
      texture.dispose()
      group.removeFromParent()
    },
  }
}
