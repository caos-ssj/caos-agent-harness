import type { Position } from './Cast'

export const westWall = -12.5
export const eastWall = 9.5
export const northWall = -7.2
export const frontCut = 6.8
export const ceiling = 4.8
export const balconyEdge = 14.2
export const balconyNorth = -3.6
export const balconySouth = 3.8
export const doorZ = -1.18

// One grid for the whole office: three columns (Test, Run, Review) by three rows, every piece square to the walls.
export const COLUMN = { test: -8.6, run: -1.5, review: 5.6 } as const
export const ROW = { back: -4.8, middle: -.55, front: 4.2 } as const

// Run · the table of the agents and the globe, the lock behind it, the local models in front
export const consoleCenter: Position = [COLUMN.run, .95, ROW.middle]
/** The brain is a sculpture in the corner: it lights up with who works. */
export const brainReserve: Position = [8.55, 1.62, -5.95]
export const COMPUTE_CORE_POS: Position = [COLUMN.run, 0, ROW.back - .2]
export const localAnchor: Position = [COLUMN.run, 0, ROW.front + .1]

// Test · integrity behind, calibration beside the table, trust in front
export const mutationAnchor: Position = [COLUMN.test, 0, ROW.back]
export const ANALYSIS_TABLE_POS: Position = [COLUMN.test, 0, ROW.middle]
export const scopeAnchor: Position = [COLUMN.test, 0, ROW.front - .1]

// Review · the timeline behind, your office beside the table, memory in front
export const DATA_WALL_POS: Position = [COLUMN.review, 0, ROW.back + 1.1]
export const DIRECTOR_DESK_POS: Position = [COLUMN.review, 0, .75]
export const archiveAnchor: Position = [COLUMN.review, 0, ROW.front + .35]
// Two people hand something over in the aisle in front of the table
export const MEETING_POS: Position = [COLUMN.run, 0, 2.35]

// Zone 4 · Exterior Balcony (Rest & Decompression)
export const balconySeat: Position = [11.35, 0, -1.32]
export const balconySeat2: Position = [11.18, 0.12, 1.12]
export const balconyRail: Position = [13.48, 0, -0.85]
export const balconyLampPos: Position = [12.18, 0.78, -0.78]
