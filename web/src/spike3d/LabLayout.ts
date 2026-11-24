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

// Zone 2 · Center (Research & Core Console)
export const consoleCenter: Position = [-0.45, 0.95, -0.55]
export const brainReserve: Position = [-0.45, 1.85, -0.55]
export const ANALYSIS_TABLE_POS: Position = [-4.55, 0, -1.95]
export const archiveAnchor: Position = [-9.0, 0, -4.9]

// Zone 3 · West/North Wing (Experimentation, Compute & Validation)
export const COMPUTE_CORE_POS: Position = [-2.35, 0, -4.35]
export const localAnchor: Position = [-8.5, 0, 1.55]
// In the open floor of the test wing, turned to the overview: nothing stands between it and the camera
export const scopeAnchor: Position = [-3.85, 0, 3.80]
export const scopeYaw = .22
export const mutationAnchor: Position = [-9.7, 0, 4.25]

// Zone 1 · East Wing (Orchestration, Direction & Meeting)
export const DATA_WALL_POS: Position = [5.35, 0, -2.55]
export const MEETING_POS: Position = [4.55, 0, 0.88]
export const DIRECTOR_DESK_POS: Position = [3.65, 0, 2.75]
// The plan tree stands where the meeting table was: people gather around it
export const planAnchor: Position = [4.55, 0, .88]

// Zone 4 · Exterior Balcony (Rest & Decompression)
export const balconySeat: Position = [11.35, 0, -1.32]
export const balconySeat2: Position = [11.18, 0.12, 1.12]
export const balconyRail: Position = [13.48, 0, -0.85]
export const balconyLampPos: Position = [12.18, 0.78, -0.78]
