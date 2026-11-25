import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeBakedGeometries } from './Batch'
import { ANALYSIS_TABLE_POS, COLUMN, COMPUTE_CORE_POS, archiveAnchor, brainReserve, frontCut, localAnchor, mutationAnchor, northWall, scopeAnchor } from './LabLayout'
import { CYAN, livingKit, sans } from './Living'
import { part, type MachineMaterials } from './Machines'

const AISLES = [(COLUMN.test + COLUMN.run) / 2, (COLUMN.run + COLUMN.review) / 2] as const
const CROSS = [-2.95, 2.45] as const
const ZONES = [
  { name: 'TEST', x: COLUMN.test, color: '#6EE7B7' },
  { name: 'RUN', x: COLUMN.run, color: '#5CE1E6' },
  { name: 'REVIEW', x: COLUMN.review, color: '#A78BFA' },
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
  ])), kit.own.keep(new T.MeshBasicMaterial({ color: new T.Color(CYAN).multiplyScalar(.95), toneMapped: false })), 1)
  const x0 = -12.1, x1 = 9.1, z0 = northWall + .4, z1 = frontCut - .35
  const strip = (w: number, d: number, x: number, z: number) => ({ geometry: new T.BoxGeometry(w, .003, d), color: '#3F86A8', at: [x, .010, z] as [number, number, number] })
  kit.edges([
    ...AISLES.flatMap(x => [-.38, .38].map(dx => strip(.012, z1 - z0, x + dx, (z0 + z1) / 2))),
    ...CROSS.map(z => strip(x1 - x0, .012, (x0 + x1) / 2, z)),
  ], .55)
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
      position.push(zone.x + (u - .5) * 3.0, .013, z1 - .18 - v * .75)
      uv.push((i + u) / 3, v)
    }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
  })
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  kit.shine(geometry, kit.own.keep(new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: .85, toneMapped: false })), 2)
  return { dispose() { disposed = true; kit.own.dispose() } }
}
