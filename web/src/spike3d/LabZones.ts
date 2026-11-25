import * as T from 'three'
import {
  ANALYSIS_TABLE_POS,
  COMPUTE_CORE_POS,
  DATA_WALL_POS,
  archiveAnchor,
  consoleCenter,
  localAnchor,
  mutationAnchor,
  scopeAnchor,
} from './LabLayout'
import { mergeBakedGeometries } from './Batch'
import type { DayPhase } from './Period'

/** Sector colors. Amber #FFB000 is reserved for "te necesita" and never appears here. */
export const SECTOR_COLOR = {
  qa: '#6EE7B7',
  computo: '#5CE1E6',
  local: '#A78BFA',
  mando: '#EBD3BB',
} as const
export type Sector = keyof typeof SECTOR_COLOR

const NEUTRAL = new T.Color('#C6D3DF')

interface Platform {
  sector: Sector
  x: number
  z: number
  w: number
  d: number
}

const PLATFORMS: readonly Platform[] = [
  { sector: 'qa', x: mutationAnchor[0], z: mutationAnchor[2], w: 3.4, d: 3.0 },
  { sector: 'qa', x: ANALYSIS_TABLE_POS[0], z: ANALYSIS_TABLE_POS[2], w: 3.4, d: 2.4 },
  { sector: 'qa', x: scopeAnchor[0], z: scopeAnchor[2], w: 4.2, d: 2.2 },
  { sector: 'computo', x: COMPUTE_CORE_POS[0], z: COMPUTE_CORE_POS[2], w: 7.0, d: 2.4 },
  { sector: 'computo', x: consoleCenter[0], z: consoleCenter[2], w: 6.4, d: 3.4 },
  { sector: 'computo', x: localAnchor[0], z: localAnchor[2], w: 3.4, d: 2.2 },
  { sector: 'local', x: DATA_WALL_POS[0], z: DATA_WALL_POS[2] - 1.5, w: 4.2, d: 2.4 },
  { sector: 'local', x: archiveAnchor[0], z: archiveAnchor[2], w: 3.4, d: 2.2 },
]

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
      color.set(SECTOR_COLOR[p.sector]).lerp(NEUTRAL, .92)
      for (let v = 0; v < 4; v++) color.toArray(colors, (i * 4 + v) * 3)
    })
    merged.setAttribute('color', new T.BufferAttribute(colors, 3))
    return merged
  }

  return {
    /** Restrain additive floor glow pools in daylight so bright surfaces never wash out. */
    phase(time: DayPhase) {
      poolMat.opacity = time === 'día' ? .03 : time === 'noche' ? .075 : .06
    },
    dispose() {
      pools.dispose()
      poolMat.dispose()
      group.removeFromParent()
    },
  }
}
