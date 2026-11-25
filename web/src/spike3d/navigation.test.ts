import { describe, expect, it } from 'vitest'
import { cast, queues, type Position } from './Cast'
import { balconyRail, balconySeat, balconySeat2, eastWall } from './LabLayout'
import {
  CHAT_PAIR_SPOTS,
  DOOR_OPEN_Z_MAX,
  DOOR_OPEN_Z_MIN,
  MACHINE_SPOTS,
  buildPolyline,
  isPointBlocked,
  isSegmentClear,
  planPath,
  samplePolyline,
  type MachineSpotId,
} from './Navigation'

function assertInteriorWalkClear(path: readonly Position[]) {
  expect(path.length).toBeGreaterThanOrEqual(2)
  // Every intermediate walking segment between interior waypoints stays clear of obstacles
  for (let i = 1; i < path.length - 2; i++) {
    const a = path[i]
    const b = path[i + 1]
    expect(isSegmentClear(a[0], a[2], b[0], b[2])).toBe(true)
  }
}

describe('A* room navigation and obstacle clearance', () => {
  it('keeps all 8 machine spots and social chat spots unobstructed', () => {
    for (const [id, spot] of Object.entries(MACHINE_SPOTS)) {
      expect(isPointBlocked(spot.position[0], spot.position[2]), `${id} spot should be free`).toBe(false)
    }
    for (const spot of CHAT_PAIR_SPOTS) {
      expect(isPointBlocked(spot.position[0], spot.position[2])).toBe(false)
    }
  })

  it('routes every agent from idle and working desks to every machine without hitting obstacles', () => {
    const machineIds = Object.keys(MACHINE_SPOTS) as MachineSpotId[]
    for (const q of queues) {
      const { desk: [dx, dz], side } = cast[q]
      const idle: Position = [dx + (q === 'person' ? 0.59 : 0.48), 0, dz + side * (q === 'person' ? 0.68 : 1.32)]
      for (const m of machineIds) {
        const target = MACHINE_SPOTS[m].position
        const path = planPath(idle, target)
        expect(path[0]).toEqual(idle)
        expect(path[path.length - 1]).toEqual(target)
        assertInteriorWalkClear(path)
      }
    }
  })

  it('routes through the real open sliding balcony door opening and never clips fixed glass', () => {
    const fromDesk: Position = [cast.claude.desk[0] + .48, 0, cast.claude.desk[1] - 1.32]
    for (const dest of [balconySeat, balconySeat2, balconyRail]) {
      const path = planPath(fromDesk, dest)
      expect(path[path.length - 1]).toEqual(dest)
      assertInteriorWalkClear(path)
      // Verify the eastWall crossing happens strictly inside the open leaf clearance
      let crossed = false
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i]
        const b = path[i + 1]
        if ((a[0] <= eastWall && b[0] >= eastWall) || (a[0] >= eastWall && b[0] <= eastWall)) {
          const t = (eastWall - a[0]) / Math.max(1e-6, b[0] - a[0])
          const crossZ = a[2] + (b[2] - a[2]) * t
          expect(crossZ).toBeGreaterThanOrEqual(DOOR_OPEN_Z_MIN - 0.05)
          expect(crossZ).toBeLessThanOrEqual(DOOR_OPEN_Z_MAX + 0.05)
          crossed = true
        }
      }
      expect(crossed).toBe(true)
    }
  })

  it('preserves seated y elevations at working desks and balcony sofa 2', () => {
    const path = planPath([cast.claude.desk[0] + .48, 0, cast.claude.desk[1] - 1.32], [cast.claude.desk[0], 0.145, cast.claude.desk[1] - .80])
    const poly = buildPolyline(path)
    const end = samplePolyline(poly, 1)
    expect(end.y).toBeCloseTo(0.145, 3)

    const back = planPath(balconySeat2, [cast.codex.desk[0] + .48, 0, cast.codex.desk[1] + 1.32])
    const polyBack = buildPolyline(back)
    expect(samplePolyline(polyBack, 0).y).toBeCloseTo(0.12, 3)
    expect(samplePolyline(polyBack, 1).y).toBeCloseTo(0, 3)
  })
})
