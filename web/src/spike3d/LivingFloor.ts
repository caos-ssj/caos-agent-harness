import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeBakedGeometries } from './Batch'
import { ANALYSIS_TABLE_POS, COLUMN, COMPUTE_CORE_POS, archiveAnchor, brainReserve, frontCut, knownAnchor, localAnchor, mutationAnchor, northWall, portsAnchor, scopeAnchor, westWall } from './LabLayout'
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
  { at: mutationAnchor, w: 3.9, d: 3.2 }, { at: ANALYSIS_TABLE_POS, w: 4.6, d: 2.1 }, { at: scopeAnchor, w: 5.8, d: 1.8 },
  { at: COMPUTE_CORE_POS, w: 9.2, d: 2.0 }, { at: localAnchor, w: 4.5, d: 2.1 }, { at: archiveAnchor, w: 4.1, d: 1.95 }, { at: knownAnchor, w: 2.5, d: 2.5 }, { at: portsAnchor, w: 2.7, d: 2.7 }, { at: [brainReserve[0], 0, brainReserve[2]], w: 1.1, d: 1.1 },
]

/** The grid everything stands on: two aisles, two crossings, and the name of each column at the entrance. */
export function createFloor(parent: T.Group, shared: MachineMaterials) {
  const kit = livingKit(parent, 'caos-floor-plan', [0, 0, 0])
  kit.add(mergeBakedGeometries(BASES.map(({ at: [x, , z], w, d }) => part(new RoundedBoxGeometry(w, .05, d, 2, .02), [x, .026, z]))), shared.obsidianMat, true)
  // Each zone lies on its own field of stone: a shade lighter than the aisles, with its colour only at the corners
  const FIELD = [8.6, 8.8, 7.6], FX = [COLUMN.test, COLUMN.run, COLUMN.review - .4], fz0 = northWall + 1.0, fz1 = frontCut - .5
  kit.add(mergeBakedGeometries(FX.map((x, i) => part(new RoundedBoxGeometry(FIELD[i], .012, fz1 - fz0, 2, .005), [x, .006, (fz0 + fz1) / 2]))), kit.own.keep(new T.MeshStandardMaterial({ color: '#4C5560', roughness: .52, metalness: .10 }))).receiveShadow = true
  kit.edges(FX.flatMap((x, i) => [-1, 1].flatMap(sx => [fz0 + .02, fz1 - .02].flatMap((z, k) => [
    { geometry: new T.BoxGeometry(.9, .004, .022), color: ZONES[i].color, at: [x + sx * (FIELD[i] / 2 - .47), .015, z] as [number, number, number] },
    { geometry: new T.BoxGeometry(.022, .004, .9), color: ZONES[i].color, at: [x + sx * (FIELD[i] / 2 - .02), .015, z + (k ? -.45 : .45)] as [number, number, number] },
  ]))), .75)
  const line = (w: number, d: number, x: number, z: number) => part(new T.BoxGeometry(w, .006, d), [x, .054, z])
  kit.shine(mergeBakedGeometries(BASES.flatMap(({ at: [x, , z], w, d }) => [
    line(w - .10, .010, x, z + d / 2 - .05), line(w - .10, .010, x, z + .05 - d / 2), line(.010, d - .10, x + w / 2 - .05, z), line(.010, d - .10, x + .05 - w / 2, z),
  ])), kit.own.keep(new T.MeshBasicMaterial({ color: new T.Color(EDGE).multiplyScalar(.30), toneMapped: false })), 1)
  const x0 = westWall + .4, x1 = 9.1, z0 = northWall + .4, z1 = frontCut - .35
  const strip = (w: number, d: number, x: number, z: number) => ({ geometry: new T.BoxGeometry(w, .003, d), color: '#5C6B79', at: [x, .016, z] as [number, number, number] })
  kit.edges([
    ...AISLES.flatMap(x => [-.38, .38].map(dx => strip(.008, z1 - z0, x + dx, (z0 + z1) / 2))),
    ...CROSS.map(z => strip(x1 - x0, .008, (x0 + x1) / 2, z)),
  ], .42)
  // Work goes out of the table along one aisle; what waits for you comes to your side along the other
  const busy = { value: 0 }, waiting = { value: 0 }
  const lane = (x: number, w: number) => part(new T.PlaneGeometry(w, z1 - z0).rotateX(-Math.PI / 2), [x, .0175, (z0 + z1) / 2])
  const aisles = [mergeBakedGeometries([-.38, .38].map(dx => lane(AISLES[0] + dx, .05))), mergeBakedGeometries([-.38, .38].map(dx => lane(AISLES[1] + dx, .05)))]
  aisles.forEach((g, i) => kit.shine(g, kit.light({ level: i ? waiting : busy, hue: { value: new T.Color(i ? VIOLET : CYAN) } }, `
    varying vec2 vUv; varying vec3 vP; void main() { vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    uniform float clock; uniform float level; uniform vec3 hue; varying vec2 vUv; varying vec3 vP;
    void main() { float e = 1. - abs(vUv.x - .5) * 2.; float p = pow(fract(vP.z * ${i ? '-.16' : '.16'} + clock * .22), 12.); gl_FragColor = vec4(hue * e * level * (.10 + 1.7 * p), 1.); }`), 2))
  const canvas = document.createElement('canvas')
  canvas.width = 1536
  canvas.height = 192
  const c = canvas.getContext('2d')!
  const map = kit.own.keep(new T.CanvasTexture(canvas))
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  let says: readonly string[] = ['', '', '']
  const draw = () => {
    c.clearRect(0, 0, 1536, 192)
    ZONES.forEach((zone, i) => {
      c.textAlign = 'center'
      c.fillStyle = zone.color
      c.font = sans(600, 64)
      c.letterSpacing = '14px'
      c.fillText(zone.name, i * 512 + 263, 78)
      c.letterSpacing = '0px'
      c.fillStyle = '#C9D6E2'
      c.font = sans(500, 42)
      c.fillText(says[i], i * 512 + 256, 146, 500)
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
      position.push(zone.x + (u - .5) * 3.0, .018, z1 - .42 - v * 1.12)
      uv.push((i + u) / 3, v)
    }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
  })
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  const words = kit.own.keep(new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: .82, toneMapped: false }))
  // Read from away; close up, the camera would look through letters as large as the floor
  kit.shine(geometry, words, 2).onBeforeRender = (_r, _s, camera) => { words.opacity = .82 * Math.min(1, Math.max(0, (camera.position.z - frontCut - 3.5) / 3.0)) }
  return {
    update(elapsed: number, running: number, waits: number, reading: readonly string[], reducedMotion: boolean) {
      if (reading.some((r, i) => r !== says[i])) { says = reading; draw() }
      kit.clock.value = reducedMotion ? 3 : elapsed
      busy.value += ((running ? 1 : 0) - busy.value) * (reducedMotion ? 1 : .04)
      waiting.value += ((waits ? 1 : 0) - waiting.value) * (reducedMotion ? 1 : .04)
    },
    dispose() { disposed = true; kit.own.dispose() },
  }
}
