import type { OfficePresenceItem } from '../api'

export type Pose = 'working' | 'attention' | 'research' | 'sleep' | 'idle' | 'absent'
export type Queue = 'claude' | 'opencode' | 'pickle' | 'agy' | 'haiku' | 'codex' | 'person'
export type FigureState = { pose: Pose; since: number | null }
export type Position = [x: number, y: number, z: number]

export const cast = {
  claude: {
    name: 'Kira',
    role: 'Programmer',
    specialty: 'Critical code, core architecture and implementation synthesis',
    zone: 'Zone 2 · Research and central console',
    object: 'Laptop',
    accent: '#00e5ff',
    jacket: '#273440',
    hair: 'Hair_Buns',
    hairColor: '#231f27',
    skin: '#d2a288',
    base: 'adulta',
    desk: [-2.35, -.55],
    side: -1,
    glasses: true,
  },
  opencode: {
    name: 'Nova',
    role: 'Archivist and explorer',
    specialty: 'Trace exploration, evidence pre-reading and research',
    zone: 'Zone 2 · Trace archive and analysis table',
    object: 'Binder',
    accent: '#a855f7',
    jacket: '#3e314f',
    hair: 'Hair_Long',
    hairColor: '#623b35',
    skin: '#c48c70',
    base: 'adulta',
    desk: [-2.35, -.55],
    side: 1,
  },
  pickle: {
    name: 'Lía',
    role: 'Testing and verification',
    specialty: 'Automated tests, mutation chamber and land gate',
    zone: 'Zone 3 · Experiments and validation',
    object: 'Magnifier',
    accent: '#10b981',
    jacket: '#344b49',
    hair: 'Hair_BuzzedFemale',
    hairColor: '#3c2c2a',
    skin: '#a16b52',
    base: 'adulta',
    desk: [-.47, -.55],
    side: -1,
  },
  agy: {
    name: 'Teo',
    role: 'Writer',
    specialty: 'Brand content, scripts, documentation and agency deliverables',
    zone: 'Zone 2 · Central console and documentation',
    object: 'Notebook and pen',
    accent: '#ff7a8a',
    jacket: '#5c4650',
    hair: 'Hair_SimpleParted',
    hairColor: '#4c3430',
    skin: '#d7a58a',
    base: 'adulto',
    desk: [-.47, -.55],
    side: 1,
  },
  haiku: {
    name: 'Max',
    role: 'Reviewer',
    specialty: 'Cross-review, blind verification and evidence checks',
    zone: 'Zone 1 · Orchestration and quality control',
    object: 'Clipboard and stamp',
    accent: '#ec4899',
    jacket: '#433746',
    hair: 'Hair_Buzzed',
    hairColor: '#453242',
    skin: '#bf896c',
    base: 'adulto',
    desk: [1.41, -.55],
    side: -1,
  },
  codex: {
    name: 'Orión',
    role: 'Systems engineer',
    specialty: 'Second pair of hands, large refactors and infrastructure',
    zone: 'Zone 3 · Compute and racks',
    object: 'Toolbox and wrench',
    accent: '#a3e635',
    jacket: '#4a5245',
    hair: 'Hair_SimpleParted',
    hairColor: '#2d292a',
    skin: '#a97860',
    base: 'adulto',
    desk: [1.41, -.55],
    side: 1,
  },
  person: {
    name: 'You',
    role: 'Direction',
    specialty: 'Global orchestration, task assignment and delivery approval',
    zone: 'Zone 1 · Direction, meeting and video wall',
    object: 'Tablet',
    accent: '#f2f6fc',
    jacket: '#657384',
    hair: 'Hair_Buzzed',
    hairColor: '#777981',
    skin: '#ba8e76',
    base: 'adulto',
    desk: [3.65, 2.75],
    side: 1,
  },
} as const
export type CastMember = typeof cast[Queue]
export const queues = Object.keys(cast) as Queue[]
export const poses: Record<Pose, string> = {
  working: 'Working', attention: 'Needs you', research: 'Researching',
  sleep: 'No quota', idle: 'Free', absent: 'No signal',
}
export function choosePose(status: OfficePresenceItem['status'] | undefined, research: boolean): Pose {
  if (status === 'trabajando') return research ? 'research' : 'working'
  if (status === 'te_necesita') return 'attention'
  if (status === 'sin_cuota') return 'sleep'
  if (status === 'libre') return 'idle'
  return 'absent'
}
