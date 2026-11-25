import type { Position } from './Cast'
import {
  ANALYSIS_TABLE_POS,
  COMPUTE_CORE_POS,
  DATA_WALL_POS,
  DIRECTOR_DESK_POS,
  archiveAnchor,
  balconyEdge,
  balconyLampPos,
  balconyNorth,
  balconySouth,
  eastWall,
  frontCut,
  localAnchor,
  mutationAnchor,
  northWall,
  planAnchor,
  scopeAnchor,
  westWall,
} from './LabLayout'

/** Center Z of the actual clear sliding-door opening (fixed north glass ends at -1.21, open leaf at -1.045, south mullion at +0.52). */
export const DOOR_PASS_Z = -0.28
export const DOOR_OPEN_Z_MIN = -0.82
export const DOOR_OPEN_Z_MAX = 0.26

export type MachineSpotId =
  | 'mutation'
  | 'local_room'
  | 'oscilloscope'
  | 'archive'
  | 'reactor'
  | 'ab_table'
  | 'wall'
  | 'plan_board'

export interface SpotPose {
  position: Position
  yaw: number
}

/** Verified unobstructed standing spots facing each of the 8 laboratory stations. */
export const MACHINE_SPOTS: Record<MachineSpotId, SpotPose> = {
  mutation: { position: [-8.15, 0, 5.40], yaw: -2.216 },
  local_room: { position: [-8.60, 0, 2.05], yaw: -2.75 },
  oscilloscope: { position: [-3.10, 0, 5.15], yaw: 2.75 },
  archive: { position: [-8.70, 0, -3.80], yaw: 3.0 },
  reactor: { position: [-2.70, 0, -2.85], yaw: 2.8 },
  ab_table: { position: [-5.60, 0, .05], yaw: 3.14 },
  wall: { position: [3.40, 0, -2.10], yaw: 2.46 },
  plan_board: { position: [5.70, 0, 2.30], yaw: 2.36 },
}

/** Open conversation pair near the meeting area (clear of desks, chairs, and the balcony door path). */
export const CHAT_PAIR_SPOTS: readonly [SpotPose, SpotPose] = [
  { position: [.35, 0, 2.05], yaw: Math.PI / 2 },
  { position: [1.30, 0, 2.05], yaw: -Math.PI / 2 },
]

interface BoxObstacle {
  kind: 'box'
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

interface CircleObstacle {
  kind: 'circle'
  x: number
  z: number
  r: number
}

type Obstacle = BoxObstacle | CircleObstacle

const box = (minX: number, maxX: number, minZ: number, maxZ: number, pad = 0.22): BoxObstacle => ({
  kind: 'box',
  minX: minX - pad,
  maxX: maxX + pad,
  minZ: minZ - pad,
  maxZ: maxZ + pad,
})

const circle = (x: number, z: number, r: number, pad = 0.22): CircleObstacle => ({
  kind: 'circle',
  x,
  z,
  r: r + pad,
})

/** Individual obstacle footprints (never merged GLTF group AABBs). */
export const OBSTACLES: readonly Obstacle[] = [
  // Zone 3 · West/North equipment
  circle(mutationAnchor[0], mutationAnchor[2], 1.35, 0.12),
  box(localAnchor[0] - 1.70, localAnchor[0] + 1.70, localAnchor[2] - 1.10, localAnchor[2] + 1.10, 0.12),
  box(scopeAnchor[0] - 2.30, scopeAnchor[0] + 2.30, scopeAnchor[2] - 0.80, scopeAnchor[2] + 0.80, 0.12),
  box(archiveAnchor[0] - 1.50, archiveAnchor[0] + 1.50, archiveAnchor[2] - 0.80, archiveAnchor[2] + 0.50, 0.12),
  box(COMPUTE_CORE_POS[0] - 3.90, COMPUTE_CORE_POS[0] + 4.30, COMPUTE_CORE_POS[2] - 1.10, COMPUTE_CORE_POS[2] + 1.10, 0.10),
  box(COMPUTE_CORE_POS[0] - 0.70, COMPUTE_CORE_POS[0] + 1.20, COMPUTE_CORE_POS[2] + 0.70, COMPUTE_CORE_POS[2] + 1.60, 0.06),
  box(ANALYSIS_TABLE_POS[0] - 1.45, ANALYSIS_TABLE_POS[0] + 1.45, ANALYSIS_TABLE_POS[2] - 0.75, ANALYSIS_TABLE_POS[2] + 0.75, 0.10),

  // Zone 2 · Central console + its 6 chair footprints (keeps idle/attention spots at z=-1.87 and z=+0.77 clear)
  box(-3.26, 2.34, -1.56, 0.56, 0.14),

  // Zone 1 · Curved Wall + podium, Meeting table, Director desk, Plan Board
  box(DATA_WALL_POS[0] - 2.20, DATA_WALL_POS[0] + 2.20, DATA_WALL_POS[2] - 2.30, DATA_WALL_POS[2] - 0.80, 0.14),
  box(DIRECTOR_DESK_POS[0] - 1.35, DIRECTOR_DESK_POS[0] + 1.35, DIRECTOR_DESK_POS[2] - 0.10, DIRECTOR_DESK_POS[2] + 0.36, 0.08),
  circle(DIRECTOR_DESK_POS[0], DIRECTOR_DESK_POS[2] - 1.09, 0.70, 0.10),
  box(planAnchor[0] - 1.65, planAnchor[0] + 1.65, planAnchor[2] - 0.85, planAnchor[2] + 0.85, 0.10),

  // Zone 4 · Balcony furniture (leaves sofa seating and rail spots clear)
  circle(11.95, -0.58, 0.35, 0.16),
  circle(balconyLampPos[0], balconyLampPos[2], 0.20, 0.14),
  box(10.55, 11.75, -1.96, -1.52, 0.12),
  box(10.55, 11.65, 1.38, 1.88, 0.12),
]

const CELL = 0.25
const MIN_X = -12.25
const MAX_X = 14.0
const MIN_Z = -7.0
const MAX_Z = 6.5
const COLS = Math.round((MAX_X - MIN_X) / CELL) + 1
const ROWS = Math.round((MAX_Z - MIN_Z) / CELL) + 1

const toCol = (x: number) => Math.max(0, Math.min(COLS - 1, Math.round((x - MIN_X) / CELL)))
const toRow = (z: number) => Math.max(0, Math.min(ROWS - 1, Math.round((z - MIN_Z) / CELL)))
const cellX = (col: number) => MIN_X + col * CELL
const cellZ = (row: number) => MIN_Z + row * CELL

export function isPointBlocked(x: number, z: number): boolean {
  // Room & balcony outer bounds
  if (x < westWall + 0.46 || x > balconyEdge - 0.34) return true
  if (x <= eastWall + 0.30) {
    if (z < northWall + 0.38 || z > frontCut - 0.38) return true
  } else {
    if (z < balconyNorth + 0.32 || z > balconySouth - 0.32) return true
  }
  // East curtain wall except the open sliding-door passage
  if (x >= eastWall - 0.34 && x <= eastWall + 0.34) {
    if (z < DOOR_OPEN_Z_MIN || z > DOOR_OPEN_Z_MAX) return true
  }
  for (const obs of OBSTACLES) {
    if (obs.kind === 'box') {
      if (x >= obs.minX && x <= obs.maxX && z >= obs.minZ && z <= obs.maxZ) return true
    } else {
      const dx = x - obs.x
      const dz = z - obs.z
      if (dx * dx + dz * dz <= obs.r * obs.r) return true
    }
  }
  return false
}

// Precompute static walkability grid once (106 x 55 = 5,830 bytes)
const blockedGrid = new Uint8Array(COLS * ROWS)
for (let r = 0; r < ROWS; r++) {
  const z = cellZ(r)
  for (let c = 0; c < COLS; c++) {
    blockedGrid[r * COLS + c] = isPointBlocked(cellX(c), z) ? 1 : 0
  }
}

const isCellBlocked = (c: number, r: number) =>
  c < 0 || c >= COLS || r < 0 || r >= ROWS || blockedGrid[r * COLS + c] === 1

function nearestWalkable(col: number, row: number): [number, number] {
  if (!isCellBlocked(col, row)) return [col, row]
  for (let rad = 1; rad <= 12; rad++) {
    let best: [number, number] | null = null
    let bestDist = Infinity
    for (let dr = -rad; dr <= rad; dr++) {
      for (let dc = -rad; dc <= rad; dc++) {
        if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue
        const nc = col + dc
        const nr = row + dr
        if (isCellBlocked(nc, nr)) continue
        const d = dc * dc + dr * dr
        if (d < bestDist) {
          bestDist = d
          best = [nc, nr]
        }
      }
    }
    if (best) return best
  }
  return [col, row]
}

/** Dense ray check against real obstacle geometry so pulled segments never graze furniture or the east wall. */
export function isSegmentClear(ax: number, az: number, bx: number, bz: number): boolean {
  const dist = Math.hypot(bx - ax, bz - az)
  const steps = Math.max(2, Math.ceil(dist / 0.09))
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    if (isPointBlocked(ax + (bx - ax) * t, az + (bz - az) * t)) return false
  }
  return true
}

const DIRS: readonly [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
]

class MinHeap {
  private nodes: number[] = []
  private prios: number[] = []
  get size() { return this.nodes.length }
  push(node: number, prio: number) {
    let i = this.nodes.length
    this.nodes.push(node)
    this.prios.push(prio)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.prios[p] <= prio) break
      this.nodes[i] = this.nodes[p]
      this.prios[i] = this.prios[p]
      i = p
    }
    this.nodes[i] = node
    this.prios[i] = prio
  }
  pop(): number {
    const top = this.nodes[0]
    const lastNode = this.nodes.pop()!
    const lastPrio = this.prios.pop()!
    if (this.nodes.length > 0) {
      let i = 0
      const half = this.nodes.length >> 1
      while (i < half) {
        let child = (i << 1) + 1
        const right = child + 1
        if (right < this.nodes.length && this.prios[right] < this.prios[child]) child = right
        if (lastPrio <= this.prios[child]) break
        this.nodes[i] = this.nodes[child]
        this.prios[i] = this.prios[child]
        i = child
      }
      this.nodes[i] = lastNode
      this.prios[i] = lastPrio
    }
    return top
  }
}

function octile(c1: number, r1: number, c2: number, r2: number): number {
  const dx = Math.abs(c1 - c2)
  const dz = Math.abs(r1 - r2)
  return dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz)
}

/**
 * Plans a collision-free 3D walk polyline from `from` to `to`:
 * 1. 8-connected A* on the 0.25m obstacle grid (no corner cutting).
 * 2. Line-of-sight string pulling against exact obstacle footprints.
 * 3. Safe quadratic corner rounding (only accepted if completely unobstructed).
 * 4. Preserves exact start/end coordinates including seated `y` elevations.
 */
export function planPath(from: Position, to: Position): Position[] {
  const totalDist = Math.hypot(to[0] - from[0], to[2] - from[2])
  if (totalDist < 0.08) return [from, to]

  const sameSideOfEast = (from[0] < eastWall - 0.35 && to[0] < eastWall - 0.35) || (from[0] > eastWall + 0.35 && to[0] > eastWall + 0.35)
  if (sameSideOfEast && isSegmentClear(from[0], from[2], to[0], to[2])) {
    return [from, to]
  }

  const [sc, sr] = nearestWalkable(toCol(from[0]), toRow(from[2]))
  const [gc, gr] = nearestWalkable(toCol(to[0]), toRow(to[2]))
  const startIdx = sr * COLS + sc
  const goalIdx = gr * COLS + gc

  const gScore = new Float32Array(COLS * ROWS)
  gScore.fill(Infinity)
  const cameFrom = new Int32Array(COLS * ROWS)
  cameFrom.fill(-1)
  const closed = new Uint8Array(COLS * ROWS)

  const open = new MinHeap()
  gScore[startIdx] = 0
  open.push(startIdx, octile(sc, sr, gc, gr))

  let found = startIdx === goalIdx
  while (open.size > 0 && !found) {
    const cur = open.pop()
    if (cur === goalIdx) {
      found = true
      break
    }
    if (closed[cur]) continue
    closed[cur] = 1
    const cc = cur % COLS
    const cr = (cur - cc) / COLS
    const curG = gScore[cur]

    for (const [dc, dr, stepCost] of DIRS) {
      const nc = cc + dc
      const nr = cr + dr
      if (isCellBlocked(nc, nr)) continue
      // Prevent diagonal corner cutting around furniture or door jambs
      if (dc !== 0 && dr !== 0 && (isCellBlocked(cc + dc, cr) || isCellBlocked(cc, cr + dr))) continue
      if (!isSegmentClear(cellX(cc), cellZ(cr), cellX(nc), cellZ(nr))) continue
      const nIdx = nr * COLS + nc
      if (closed[nIdx]) continue
      const tentative = curG + stepCost
      if (tentative < gScore[nIdx]) {
        gScore[nIdx] = tentative
        cameFrom[nIdx] = cur
        open.push(nIdx, tentative + octile(nc, nr, gc, gr))
      }
    }
  }

  if (!found) {
    return [from, to]
  }

  // Reconstruct raw cell path
  const raw: [number, number][] = []
  for (let cur = goalIdx; cur !== -1; cur = cameFrom[cur]) {
    const c = cur % COLS
    const r = (cur - c) / COLS
    raw.push([cellX(c), cellZ(r)])
    if (cur === startIdx) break
  }
  raw.reverse()

  // String-pulling (greedy furthest clear waypoint)
  const pulled: [number, number][] = [raw[0]]
  let anchor = 0
  while (anchor < raw.length - 1) {
    let next = anchor + 1
    for (let probe = raw.length - 1; probe > anchor + 1; probe--) {
      if (isSegmentClear(raw[anchor][0], raw[anchor][1], raw[probe][0], raw[probe][1])) {
        next = probe
        break
      }
    }
    pulled.push(raw[next])
    anchor = next
  }

  // Safe corner rounding for natural human turns without spline overshoot
  const smooth: [number, number][] = [pulled[0]]
  for (let i = 1; i < pulled.length - 1; i++) {
    const prev = pulled[i - 1]
    const curr = pulled[i]
    const next = pulled[i + 1]
    const len1 = Math.hypot(curr[0] - prev[0], curr[1] - prev[1])
    const len2 = Math.hypot(next[0] - curr[0], next[1] - curr[1])
    const trim = Math.min(0.32, len1 * 0.35, len2 * 0.35)
    if (trim > 0.08) {
      const p1: [number, number] = [
        curr[0] + ((prev[0] - curr[0]) / len1) * trim,
        curr[1] + ((prev[1] - curr[1]) / len1) * trim,
      ]
      const p2: [number, number] = [
        curr[0] + ((next[0] - curr[0]) / len2) * trim,
        curr[1] + ((next[1] - curr[1]) / len2) * trim,
      ]
      const mid: [number, number] = [
        0.25 * p1[0] + 0.5 * curr[0] + 0.25 * p2[0],
        0.25 * p1[1] + 0.5 * curr[1] + 0.25 * p2[1],
      ]
      if (
        !isPointBlocked(mid[0], mid[1]) &&
        isSegmentClear(smooth[smooth.length - 1][0], smooth[smooth.length - 1][1], p1[0], p1[1]) &&
        isSegmentClear(p1[0], p1[1], mid[0], mid[1]) &&
        isSegmentClear(mid[0], mid[1], p2[0], p2[1])
      ) {
        smooth.push(p1, mid, p2)
        continue
      }
    }
    smooth.push(curr)
  }
  if (pulled.length > 1) smooth.push(pulled[pulled.length - 1])

  // Assemble final 3D polyline with exact start/end positions (and y = 0 along walking floor)
  const out: Position[] = [from]
  for (const [wx, wz] of smooth) {
    const last = out[out.length - 1]
    if (Math.hypot(wx - last[0], wz - last[2]) > 0.06) {
      out.push([wx, 0, wz])
    }
  }
  const last = out[out.length - 1]
  if (Math.hypot(to[0] - last[0], to[2] - last[2]) > 0.04 || Math.abs(to[1] - last[1]) > 0.01) {
    out.push(to)
  } else {
    out[out.length - 1] = to
  }
  return out
}

export interface PolylinePath {
  points: readonly Position[]
  cumLen: readonly number[]
  length: number
}

export function buildPolyline(points: readonly Position[]): PolylinePath {
  const cumLen: number[] = [0]
  let total = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    cumLen.push(total)
  }
  return { points, cumLen, length: total }
}

export function samplePolyline(path: PolylinePath, u: number): { x: number; y: number; z: number; tx: number; tz: number } {
  const { points, cumLen, length } = path
  if (points.length === 1 || length <= 1e-5) {
    const p = points[points.length - 1]
    return { x: p[0], y: p[1], z: p[2], tx: 0, tz: 1 }
  }
  const dist = Math.max(0, Math.min(length, u * length))
  let idx = 0
  while (idx < cumLen.length - 2 && cumLen[idx + 1] < dist) idx++
  const segLen = Math.max(1e-5, cumLen[idx + 1] - cumLen[idx])
  const localT = Math.max(0, Math.min(1, (dist - cumLen[idx]) / segLen))
  const a = points[idx]
  const b = points[idx + 1]
  const dx = b[0] - a[0]
  const dz = b[2] - a[2]
  const horiz = Math.hypot(dx, dz)
  const tx = horiz > 1e-4 ? dx / horiz : 0
  const tz = horiz > 1e-4 ? dz / horiz : 1
  return {
    x: a[0] + dx * localT,
    y: a[1] + (b[1] - a[1]) * localT,
    z: a[2] + dz * localT,
    tx,
    tz,
  }
}
