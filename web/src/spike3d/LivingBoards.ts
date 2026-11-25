import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Agent, OfficeLab, Task } from '../api'
import { mergeBakedGeometries } from './Batch'
import { COLUMN, ROW } from './LabLayout'
import { EDGE, MINT, RED, livingKit, sans } from './Living'
import { agentName, titleOf } from './labData'
import { part, type MachineMaterials } from './Machines'

export interface BoardsReading {
  lab: OfficeLab | null
  tasks: readonly Task[]
  runningIds: ReadonlySet<number>
  inbox: readonly Task[]
  queued: number | null
  agents: readonly Agent[]
  /** The public view shows who and how many, never what. */
  hide: boolean
  live?: Readonly<Record<string, string>>
}
export interface Row { left: string; right: string; hue: string; share?: number }
export interface Board { title: string; rows: Row[]; none: string }

/** What each board says, from what was read. Nothing here is drawn when nobody read it. */
export function boardsOf(r: BoardsReading): [Board, Board, Board] {
  const per = new Map<string, { decided: number; first: number }>()
  for (const t of r.lab?.trust ?? []) {
    if (!t.agent) continue
    const p = per.get(t.agent) ?? { decided: 0, first: 0 }
    p.decided += t.decided; p.first += t.first_pass
    per.set(t.agent, p)
  }
  const trust = [...per].filter(([, p]) => p.decided > 0).sort((a, b) => b[1].decided - a[1].decided).slice(0, 3)
  const running = r.tasks.filter(t => r.runningIds.has(t.id)).slice(0, 3)
  return [
    { title: 'ACCEPTED AT FIRST TRY', none: r.lab === null ? 'Not read' : 'No verdicts yet', rows: trust.map(([name, p]) => ({ left: agentName(name), right: `${p.first} of ${p.decided}`, hue: MINT, share: p.first / p.decided })) },
    { title: 'RUNNING NOW', none: r.queued === null ? 'Not read' : r.queued ? `Nothing running, ${r.queued} queued` : 'Nothing running', rows: running.map(t => ({ left: agentName(t.agent ?? t.queue), right: r.hide ? 'working' : titleOf(t), hue: '#7CCBE6' })) },
    { title: 'WAITING FOR YOU', none: 'Nothing waits for you', rows: r.inbox.slice(0, 3).map(t => ({ left: agentName(t.agent ?? t.queue), right: r.hide ? 'a delivery' : titleOf(t), hue: '#AB9CF0' })) },
  ]
}

export const BOARDS: readonly { at: readonly [number, number, number]; color: string }[] = [
  { at: [COLUMN.test + 3.85, 0, ROW.front + .1], color: '#7FD8B4' }, { at: [COLUMN.run + 3.35, 0, ROW.front + .1], color: '#7CCBE6' }, { at: [COLUMN.review - 3.35, 0, ROW.front + .1], color: '#AB9CF0' },
]
const W = 1.9, H = 1.18, PX = 768, PY = Math.round(PX * H / W), TILT = -.62, Y = 1.04

/** One lectern per zone: the lines somebody would ask from the door. */
export function createBoards(parent: T.Group, shared: MachineMaterials) {
  const kit = livingKit(parent, 'caos-zone-boards', [0, 0, 0])
  kit.add(mergeBakedGeometries(BOARDS.flatMap(({ at: [x, , z] }) => [
    part(new RoundedBoxGeometry(W + .10, H + .10, .05, 3, .02), [x, Y - .02, z - .045], [TILT, 0, 0]),
    part(new RoundedBoxGeometry(.16, .86, .10, 2, .03), [x, .43, z - .10]),
    part(new RoundedBoxGeometry(1.0, .05, .62, 2, .02), [x, .026, z - .06]),
  ])), shared.obsidianMat, true)
  const edge = (x: number, z: number, color: string) => ({ geometry: new T.BoxGeometry(W - .1, .012, .012).translate(0, -H / 2 - .035, .012), color, at: [x, Y, z] as [number, number, number], turn: [TILT, 0, 0] as [number, number, number] })
  kit.edges(BOARDS.map(b => edge(b.at[0], b.at[2], b.color)), 1.1)
  const canvas = document.createElement('canvas')
  canvas.width = PX * 3
  canvas.height = PY
  const c = canvas.getContext('2d')!
  const map = kit.own.keep(new T.CanvasTexture(canvas))
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  const screens = mergeBakedGeometries(BOARDS.map(({ at: [x, , z] }, i) => {
    const g = new T.PlaneGeometry(W, H)
    const uv = g.getAttribute('uv')
    for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / 3)
    return part(g, [x, Y, z], [TILT, 0, 0])
  }))
  const screen = kit.add(screens, kit.own.keep(new T.MeshBasicMaterial({ map, toneMapped: false })))
  screen.userData.dynamic = true
  const hits = BOARDS.map(({ at: [x, , z] }, i) => kit.hit(`caos-board-hit-${i}`, [W, 1.5, 1.1], [x, .75, z]))
  let sig = ''
  return {
    hits,
    update(reading: BoardsReading) {
      const boards = boardsOf(reading)
      const now = JSON.stringify(boards)
      if (now === sig) return
      sig = now
      c.fillStyle = '#0A0F16'
      c.fillRect(0, 0, canvas.width, canvas.height)
      boards.forEach((b, i) => {
        c.save()
        c.translate(i * PX, 0)
        c.beginPath(); c.rect(0, 0, PX, PY); c.clip()
        c.textAlign = 'left'
        c.fillStyle = BOARDS[i].color
        c.font = sans(600, 46)
        c.letterSpacing = '3px'
        c.fillText(b.title, 36, 66, PX - 72)
        c.letterSpacing = '0px'
        c.fillStyle = `${EDGE}33`
        c.fillRect(36, 88, PX - 72, 2)
        if (!b.rows.length) {
          c.fillStyle = '#B9C7D4'
          c.font = sans(500, 60)
          c.fillText(b.none, 36, 190, PX - 72)
        }
        b.rows.forEach((row, k) => {
          const y = 180 + k * 112
          c.textAlign = 'left'
          c.fillStyle = '#FFFFFF'
          c.font = sans(600, 60)
          c.fillText(row.left, 36, y, 180)
          c.fillStyle = '#C4D2DF'
          c.font = sans(500, 52)
          if (row.share === undefined) {
            let words = row.right
            while (words.length > 4 && c.measureText(words).width > PX - 290) words = words.slice(0, -2)
            c.fillText(words === row.right ? words : `${words.trimEnd()}…`, 240, y)
          } else {
            c.fillStyle = '#1E2935'
            c.fillRect(240, y - 32, 290, 24)
            c.fillStyle = row.share < .5 ? RED : row.hue
            c.fillRect(240, y - 32, 290 * row.share, 16)
            c.textAlign = 'right'
            c.fillStyle = '#C4D2DF'
            c.fillText(row.right, PX - 36, y, 180)
          }
        })
        c.restore()
      })
      map.needsUpdate = true
    },
    dispose: kit.own.dispose,
  }
}
