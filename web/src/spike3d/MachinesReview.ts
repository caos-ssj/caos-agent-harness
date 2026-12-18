import * as T from 'three'
import type { ActivityEvent } from '../api'
import { mergeBakedGeometries } from './Batch'
import { lit, machineKit, part, type MachineMaterials } from './Machines'
import { drawTimeline } from './LivingOffice'


// --- Wall: floating ribbon and holographic panels ----------------------------------------

export interface WallInput {
  events: readonly ActivityEvent[]
  review: number | null
  reducedMotion: boolean
}

const R = 2.55
const ARC = 1.86
const H = 1.34

/** A flat sheet bent around the person that looks at it: u runs left to right, front face towards +z. */
function bent(radius: number, arc: number, height: number, segments: number) {
  const g = new T.PlaneGeometry(1, height, segments, 1)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) * arc
    p.setXYZ(i, Math.sin(a) * radius, p.getY(i), -Math.cos(a) * radius)
  }
  g.computeVertexNormals()
  return g
}

export function createWallRibbon(parent: T.Group, center: readonly [number, number, number], shared: MachineMaterials) {
  // The centre of the arc stands 1.5 m in front of the sheet's middle
  const kit = machineKit(parent, 'caos-curved-wall', [center[0], 0, center[2] + .55])
  const base = new T.Shape()
  base.absarc(0, 0, R + .16, Math.PI / 2 - ARC / 2 - .06, Math.PI / 2 + ARC / 2 + .06, false)
  base.absarc(0, 0, R - .22, Math.PI / 2 + ARC / 2 + .06, Math.PI / 2 - ARC / 2 - .06, true)
  const plinth = (h: number) => new T.ExtrudeGeometry(base, { depth: h, bevelEnabled: false, curveSegments: 48 }).rotateX(-Math.PI / 2)
  const band = (y: number, h: number, r: number) => {
    const g = bent(r, ARC + .05, h, 64)
    return part(g, [0, y, 0])
  }
  kit.add(mergeBakedGeometries([
    part(plinth(.10), [0, 0, 0]), ...[-.5, .5].map(s => part(new T.CylinderGeometry(.018, .030, .86, 6), [Math.sin(ARC * s * .62) * R, .53, -Math.cos(ARC * s * .62) * R])),
  ]), shared.obsidianMat, true)
  const back = kit.add(mergeBakedGeometries([band(1.68, H + .16, R + .03)]), kit.own.keep(new T.MeshStandardMaterial({ color: '#10141C', roughness: .5, metalness: .3, side: T.DoubleSide })))
  back.castShadow = true
  kit.light([
    lit(bent(R - .004, ARC + .05, .022, 64), '#7F93A5', [0, 1.68 + H / 2 + .045, 0]),
    lit(bent(R - .004, ARC + .05, .022, 64), '#7F93A5', [0, 1.68 - H / 2 - .045, 0]),
    lit(bent(R - .21, ARC + .06, .012, 64), '#566676', [0, .105, 0]),
  ])
  const W_PX = 2048
  const H_PX = Math.round(W_PX * H / (R * ARC))
  const canvas = document.createElement('canvas')
  canvas.width = W_PX
  canvas.height = H_PX
  const ctx = canvas.getContext('2d')!
  const texture = kit.own.keep(new T.CanvasTexture(canvas))
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 8
  const sheet = kit.add(bent(R, ARC, H, 64), kit.own.keep(new T.MeshBasicMaterial({ map: texture, toneMapped: false })))
  sheet.position.y = 1.68

  const hitMesh = kit.hit('caos-curved-wall-hit', [4.2, 2.4, 1.6], [0, 1.2, -1.9])
  let lastDraw = -999

  function draw(input: WallInput) {
    drawTimeline(ctx, W_PX, H_PX, input.events, input.review)
    texture.needsUpdate = true
  }

  return {
    hitMesh,
    update(elapsed: number, input: WallInput, every: number) {
      if (lastDraw >= 0 && (input.reducedMotion || elapsed - lastDraw < every)) return
      lastDraw = elapsed
      draw(input)
    },
    dispose: kit.own.dispose,
  }
}
