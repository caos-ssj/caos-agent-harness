import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeBakedGeometries } from './Batch'
import { ANALYSIS_TABLE_POS, COLUMN, COMPUTE_CORE_POS, archiveAnchor, brainReserve, frontCut, localAnchor, mutationAnchor, northWall, scopeAnchor, westWall } from './LabLayout'
import { CYAN, EDGE, VIOLET, livingKit, sans } from './Living'
import { part, type MachineMaterials } from './Machines'

const AISLES = [(COLUMN.test + COLUMN.run) / 2, (COLUMN.run + COLUMN.review) / 2] as const
const CROSS = [-3.6, 3.2] as const
const ZONES = [
  { name: 'TEST', x: COLUMN.test, color: '#7FD8B4' },
  { name: 'RUN', x: COLUMN.run, color: '#7CCBE6' },
  { name: 'REVIEW', x: COLUMN.review, color: '#AB9CF0' },
] as const

/** The same base for every piece: a low dark slab with one line of light around it. */
const BASES: readonly { at: readonly [number, number, number]; w: number; d: number }[] = [
  { at: mutationAnchor, w: 3.2, d: 2.6 }, { at: ANALYSIS_TABLE_POS, w: 3.2, d: 1.5 }, { at: scopeAnchor, w: 4.8, d: 1.5 },
  { at: COMPUTE_CORE_POS, w: 9.2, d: 2.0 }, { at: localAnchor, w: 3.4, d: 1.6 }, { at: archiveAnchor, w: 3.4, d: 1.6 }, { at: [brainReserve[0], 0, brainReserve[2]], w: 1.1, d: 1.1 },
]

/** The grid everything stands on: two aisles, two crossings, and the name of each column at the entrance. */
export function createFloor(parent: T.Group, shared: MachineMaterials) {
  const kit = livingKit(parent, 'caos-floor-plan', [0, 0, 0])
  kit.add(mergeBakedGeometries(BASES.map(({ at: [x, , z], w, d }) => part(new RoundedBoxGeometry(w, .05, d, 2, .02), [x, .026, z]))), shared.obsidianMat, true)
  const line = (w: number, d: number, x: number, z: number) => part(new T.BoxGeometry(w, .006, d), [x, .054, z])
  kit.shine(mergeBakedGeometries(BASES.flatMap(({ at: [x, , z], w, d }) => [
    line(w - .10, .010, x, z + d / 2 - .05), line(w - .10, .010, x, z + .05 - d / 2), line(.010, d - .10, x + w / 2 - .05, z), line(.010, d - .10, x + .05 - w / 2, z),
  ])), kit.own.keep(new T.MeshBasicMaterial({ color: new T.Color(EDGE).multiplyScalar(.30), toneMapped: false })), 1)
  const x0 = westWall + .4, x1 = 9.1, z0 = northWall + .4, z1 = frontCut - .35
  const strip = (w: number, d: number, x: number, z: number) => ({ geometry: new T.BoxGeometry(w, .003, d), color: '#5C6B79', at: [x, .010, z] as [number, number, number] })
  kit.edges([
    ...AISLES.flatMap(x => [-.38, .38].map(dx => strip(.008, z1 - z0, x + dx, (z0 + z1) / 2))),
    ...CROSS.map(z => strip(x1 - x0, .008, (x0 + x1) / 2, z)),
  ], .42)
  // Work goes out of the table along one aisle; what waits for you comes to your side along the other
  const busy = { value: 0 }, waiting = { value: 0 }
  const lane = (x: number, w: number) => part(new T.PlaneGeometry(w, z1 - z0).rotateX(-Math.PI / 2), [x, .0135, (z0 + z1) / 2])
  const aisles = [mergeBakedGeometries([-.38, .38].map(dx => lane(AISLES[0] + dx, .05))), mergeBakedGeometries([-.38, .38].map(dx => lane(AISLES[1] + dx, .05)))]
  aisles.forEach((g, i) => kit.shine(g, kit.light({ level: i ? waiting : busy, hue: { value: new T.Color(i ? VIOLET : CYAN) } }, `
    varying vec2 vUv; varying vec3 vP; void main() { vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    uniform float clock; uniform float level; uniform vec3 hue; varying vec2 vUv; varying vec3 vP;
    void main() { float e = 1. - abs(vUv.x - .5) * 2.; float p = pow(fract(vP.z * ${i ? '-.16' : '.16'} + clock * .22), 12.); gl_FragColor = vec4(hue * e * level * (.10 + 1.7 * p), 1.); }`), 2))
  const canvas = document.createElement('canvas')
  canvas.width = 1536
  canvas.height = 128
  const c = canvas.getContext('2d')!
  const map = kit.own.keep(new T.CanvasTexture(canvas))
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  const draw = () => {
    c.clearRect(0, 0, 1536, 128)
    ZONES.forEach((zone, i) => {
      c.textAlign = 'center'
      c.fillStyle = zone.color
      c.font = sans(600, 64)
      c.letterSpacing = '14px'
      c.fillText(zone.name, i * 512 + 263, 88)
      c.letterSpacing = '0px'
    })
    map.needsUpdate = true
  }
  draw()
  let disposed = false
  void document.fonts?.load(sans(600, 64)).then(() => { if (!disposed) draw() }, () => {})
  const geometry = new T.BufferGeometry()
  const position: number[] = [], uv: number[] = [], index: number[] = []
  ZONES.forEach((zone, i) => {
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      position.push(zone.x + (u - .5) * 2.0, .013, z1 - .52 - v * .50)
      uv.push((i + u) / 3, v)
    }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
  })
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  kit.shine(geometry, kit.own.keep(new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: .50, toneMapped: false })), 2)
  return {
    update(elapsed: number, running: number, waits: number, reducedMotion: boolean) {
      kit.clock.value = reducedMotion ? 3 : elapsed
      busy.value += ((running ? 1 : 0) - busy.value) * (reducedMotion ? 1 : .04)
      waiting.value += ((waits ? 1 : 0) - waiting.value) * (reducedMotion ? 1 : .04)
    },
    dispose() { disposed = true; kit.own.dispose() },
  }
}
