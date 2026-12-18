import type { Position } from './Cast'

export const westWall = -20.5
export const eastWall = 9.5
export const northWall = -9.4
export const frontCut = 8.8
export const ceiling = 4.8
export const balconyEdge = 14.2
export const balconyNorth = -3.6
export const balconySouth = 3.8
export const doorZ = -1.18

// One grid for the whole office: three columns (Test, Run, Review) by three rows, every piece square to the walls.
export const COLUMN = { test: -15.6, run: -5.0, review: 5.6 } as const
export const ROW = { back: -6.8, middle: -.55, front: 5.9 } as const

// Run · the table of the agents and the globe, the lock behind it, the local models in front
export const consoleCenter: Position = [COLUMN.run, .95, ROW.middle]
/** The brain is a sculpture in the corner: it lights up with who works. */
export const brainReserve: Position = [8.55, 1.62, -8.1]
export const COMPUTE_CORE_POS: Position = [COLUMN.run, 0, ROW.back - .2]
export const localAnchor: Position = [COLUMN.run, 0, ROW.front + .1]

// Test · integrity behind, calibration beside the table, trust in front
export const mutationAnchor: Position = [COLUMN.test, 0, ROW.back]
export const ANALYSIS_TABLE_POS: Position = [COLUMN.test, 0, ROW.middle]
export const scopeAnchor: Position = [COLUMN.test, 0, ROW.front - .1]

// Review · the timeline behind, your office beside the table, memory in front
export const DATA_WALL_POS: Position = [COLUMN.review, 0, ROW.back + 1.1]
export const DIRECTOR_DESK_POS: Position = [COLUMN.review, 0, .75]
export const archiveAnchor: Position = [COLUMN.review, 0, ROW.front + .05]
// The team: what is known and what it is plugged into, between the columns, along the glass
export const knownAnchor: Position = [1.95, 0, ROW.back - .1]
export const portsAnchor: Position = [-12.1, 0, ROW.back - .1]
// Two people hand something over in the aisle in front of the table
export const MEETING_POS: Position = [COLUMN.run, 0, 2.95]

/** The avenues around the tower, and the river: nothing is built on them. */
export const STREET = { north: northWall - 5.2, south: frontCut + 5.0, west: westWall - 5.6, east: 15.6, river: northWall - 12.4 } as const

// Zone 4 · Exterior Balcony (Rest & Decompression)
export const balconySeat: Position = [11.35, 0, -1.32]
export const balconySeat2: Position = [11.18, 0.12, 1.12]
export const balconyRail: Position = [13.48, 0, -0.85]
export const balconyLampPos: Position = [12.18, 0.78, -0.78]
