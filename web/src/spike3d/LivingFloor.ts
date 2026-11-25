import * as T from 'three'
import { COLUMN, frontCut, northWall } from './LabLayout'
import { livingKit, sans } from './Living'

const AISLES = [(COLUMN.test + COLUMN.run) / 2, (COLUMN.run + COLUMN.review) / 2] as const
const CROSS = [-2.95, 2.45] as const
const ZONES = [
  { name: 'TEST', x: COLUMN.test, color: '#6EE7B7' },
  { name: 'RUN', x: COLUMN.run, color: '#5CE1E6' },
  { name: 'REVIEW', x: COLUMN.review, color: '#A78BFA' },
] as const

/** The grid everything stands on: two aisles, two crossings, and the name of each column at the entrance. */
export function createFloor(parent: T.Group) {
  const kit = livingKit(parent, 'caos-floor-plan', [0, 0, 0])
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
