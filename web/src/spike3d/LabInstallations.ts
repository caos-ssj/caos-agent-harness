import * as T from 'three'
import type {
  ActivityEvent,
  Agent,
  OfficeLab,
  OfficeOrchestration,
  OrchestrationPlan,
  RunOverview,
  Task,
} from '../api'
import { cast, poses as poseLabel, queues, type Pose, type Queue } from './Cast'
import { activeSeats, toAgent } from './seats'
import { ANALYSIS_TABLE_POS, COMPUTE_CORE_POS, DATA_WALL_POS, DIRECTOR_DESK_POS } from './LabLayout'
import { createDies, createMemory, createOffice, type OpenDelivery } from './LivingOffice'
import { createLock, lockReading } from './LivingRun'
import { createLongTable, createRoute } from './LivingTable'
import { routeOf } from './route'
import { createFloor } from './LivingFloor'
import { createBoards } from './LivingBoards'
import { createKnown, createPorts, type KnownReading, type Port } from './LivingTeam'
import { knownAnchor, portsAnchor } from './LabLayout'
import { createCalibration, createIntegrity, createTrust } from './LivingTest'
import { createWallRibbon } from './MachinesReview'
import { createFlights } from './MachinesRun'
import { addBox, type Display, type RoomRig } from './NightRoom'
import { localClock, type DayPhase } from './Period'
import type { CameraPreset } from './Camera'
import type { QualityProfile } from './Quality'
import { EVENT_LABEL, mutationScore, taskTitle } from './labData'
import type { LocalServerState } from './localState'

export type { LocalServerState }

interface SharedLabMaterials {
  silverBody: T.MeshStandardMaterial
  silverHighlight: T.MeshStandardMaterial
  silverValley: T.MeshStandardMaterial
  obsidianMat: T.MeshStandardMaterial
  borderMat: T.MeshStandardMaterial
}

function createSharedLabMaterials(): SharedLabMaterials {
  return {
    silverBody: new T.MeshStandardMaterial({ color: '#9A9996', roughness: 0.30, metalness: 0.76 }),
    silverHighlight: new T.MeshStandardMaterial({ color: '#E2DFDA', roughness: 0.22, metalness: 0.84 }),
    silverValley: new T.MeshStandardMaterial({ color: '#565553', roughness: 0.44, metalness: 0.64 }),
    obsidianMat: new T.MeshStandardMaterial({ color: '#2A313D', roughness: 0.48, metalness: 0.36 }),
    borderMat: new T.MeshStandardMaterial({ color: '#2C2F38', roughness: 0.48, metalness: 0.32 }),
  }
}

const LOCAL_TIME = new Intl.DateTimeFormat('en-US', {
 
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/**
 * Real Event Effect #2: Architectural light pulse sweeping through the room when a change lands.
 */
function createLandingPulse(parent: T.Group) {
  const uniforms = {
    uProgress: { value: -1.0 },
    uInnerColor: { value: new T.Color('#EBD3BB') },
    uOuterColor: { value: new T.Color('#CBE2F6') },
  }
  const mat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform vec3 uInnerColor;
      uniform vec3 uOuterColor;
      varying vec2 vUv;
      void main() {
        if (uProgress < 0.0 || uProgress > 1.0) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float dist = length(p);
        float radius = mix(0.08, 1.05, uProgress);
        float ring = exp(-pow((dist - radius) * 14.0, 2.0));
        float innerGlow = exp(-pow((dist - radius * 0.72) * 8.0, 2.0)) * 0.35;
        float fade = (1.0 - smoothstep(0.55, 1.0, uProgress)) * smoothstep(0.0, 0.08, uProgress);
        vec3 col = mix(uInnerColor, uOuterColor, smoothstep(0.2, 0.9, uProgress));
        float alpha = (ring * 0.68 + innerGlow) * fade;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  })
  const geo = new T.PlaneGeometry(13.2, 8.6)
  const mesh = new T.Mesh(geo, mat)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(-0.2, 0.024, -0.35)
  mesh.visible = false
  parent.add(mesh)

  let startedAt = -999
  let lastClock = 0
  const duration = 2.2

  return {
    trigger() {
      startedAt = lastClock
    },
    update(elapsed: number, simVista: CameraPreset | null, reducedMotion: boolean) {
      lastClock = elapsed
      let progress = -1
      if (elapsed - startedAt >= 0 && elapsed - startedAt <= duration) {
        progress = (elapsed - startedAt) / duration
      } else if (simVista === 'efecto-aterrizaje') {
        progress = reducedMotion ? 0.48 : ((elapsed * 0.46) % 1)
      }
      if (progress >= 0 && progress <= 1) {
        mesh.visible = true
        uniforms.uProgress.value = progress
      } else {
        mesh.visible = false
        uniforms.uProgress.value = -1
      }
    },
    dispose() {
      geo.dispose()
      mat.dispose()
    },
  }
}

/**
 * Subtle rising coffee steam wisps on the Balcony coffee table.
 */
function createBalconySteam(parent: T.Group, tablePos: T.Vector3, glowMap: T.Texture) {
  const sprites: Array<{ sp: T.Sprite; mat: T.SpriteMaterial; baseX: number; baseZ: number; phase: number }> = []
  const mugCoords: Array<[number, number]> = [
    [tablePos.x + 0.12, tablePos.z + 0.06],
    [tablePos.x + 0.02, tablePos.z + 0.18],
  ]
  for (let m = 0; m < mugCoords.length; m++) {
    for (let i = 0; i < 2; i++) {
      const mat = new T.SpriteMaterial({
        map: glowMap,
        color: '#E6ECEF',
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      })
      const sp = new T.Sprite(mat)
      sp.scale.set(0.11, 0.16, 1)
      parent.add(sp)
      sprites.push({ sp, mat, baseX: mugCoords[m][0], baseZ: mugCoords[m][1], phase: m * 0.5 + i * 0.5 })
    }
  }
  return {
    update(elapsed: number, reducedMotion: boolean) {
      for (const item of sprites) {
        const t = reducedMotion ? 0.45 : (elapsed * 0.38 + item.phase) % 1
        item.sp.position.set(
          item.baseX + Math.sin(t * Math.PI * 2 + item.phase) * 0.018,
          tablePos.y + 0.11 + t * 0.22,
          item.baseZ,
        )
        const s = 0.08 + t * 0.12
        item.sp.scale.set(s, s * 1.4, 1)
        item.mat.opacity = Math.sin(t * Math.PI) * 0.20
      }
    },
    dispose() {
      for (const s of sprites) s.mat.dispose()
    },
  }
}

interface ScreenCanvasEntry {
  queue: Queue
  display: Display
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  texture: T.CanvasTexture
  lastSig: string
}

interface DeskSource {
  tasks: readonly Task[]
  runningIds: ReadonlySet<number>
  events: readonly ActivityEvent[]
}
export interface DeskWork {
  now: { id: number; text: string } | null
  queued: number
  review: number
  accepted: number
  events: string[]
  sig: string
}

/** What a desk can say about its agent. Every figure comes from the board; nothing is drawn for decoration. */
export function deskWork(queue: Queue, { tasks, runningIds, events }: DeskSource): DeskWork {
  const mine = tasks.filter(t => (t.agent ?? t.queue) === queue || t.queue === queue)
  const running = mine.find(t => runningIds.has(t.id))
  const now = running ? { id: running.id, text: taskTitle(running.text, 40) } : null
  const queued = mine.filter(t => t.status === 'pending').length
  const review = mine.filter(t => t.state === 'to_review' || t.state === 'verify').length
  const accepted = mine.filter(t => t.state === 'ok').length
  const lines = events.filter(e => e.agent === queue).slice(0, 2).map(e => `${EVENT_LABEL[e.kind]}${e.task_id ? ` #${e.task_id}` : ''} · ${e.text}`)
  return { now, queued, review, accepted, events: lines, sig: `${now?.id ?? ''}${now?.text ?? ''}|${queued}|${review}|${accepted}|${lines.join('/')}` }
}

function createLivingDisplays(displays: Record<Queue, Display>) {
  // High-density 384x224 workstation screens (fine detail visible on zoom!) + staggered updates
  const entries: ScreenCanvasEntry[] = queues.map(queue => {
    const display = displays[queue]
    const canvas = document.createElement('canvas')
    canvas.width = 384
    canvas.height = 224
    const ctx = canvas.getContext('2d')!
    const texture = new T.CanvasTexture(canvas)
    texture.colorSpace = T.SRGBColorSpace
    texture.anisotropy = 4
    if (display.panelMaterial) {
      display.panelMaterial.map = texture
      display.panelMaterial.emissiveMap = texture
      display.panelMaterial.color.set('#ffffff')
      display.panelMaterial.needsUpdate = true
    }
    return { queue, display, canvas, ctx, texture, lastSig: '' }
  })

  function drawScreen(
    entry: ScreenCanvasEntry,
    pose: Pose,
    work: DeskWork,
  ) {
    const { ctx, canvas, queue, texture } = entry
    const w = canvas.width
    const h = canvas.height
    const active = pose !== 'absent' && pose !== 'sleep'
    const attention = pose === 'attention'
    const accent = cast[queue].accent

    ctx.fillStyle = attention ? '#140E03' : active ? '#080A0E' : '#050608'
    ctx.fillRect(0, 0, w, h)

    if (!active) {
      ctx.strokeStyle = '#22242C'
      ctx.lineWidth = 2
      ctx.strokeRect(5, 5, w - 10, h - 10)
      ctx.fillStyle = '#484B54'
      ctx.font = '400 54px "UnifrakturMaguntia", serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('C', w / 2, h / 2 + 2)
      texture.needsUpdate = true
      return
    }

    // Subtle C monogram watermark
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '400 88px "UnifrakturMaguntia", serif'
    ctx.fillStyle = attention ? 'rgba(255, 176, 0, 0.16)' : 'rgba(220, 216, 210, 0.08)'
    ctx.fillText('C', w * 0.84, h * 0.62)
    ctx.restore()

    // Top bar: C monogram + station identity + live status pill
    ctx.fillStyle = '#10131A'
    ctx.fillRect(0, 0, w, 34)
    ctx.fillStyle = attention ? '#FFB000' : '#E2DFDA'
    ctx.font = '400 24px "UnifrakturMaguntia", serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('C', 10, 26)

    ctx.fillStyle = attention ? '#FFE066' : '#EDEAE5'
    ctx.font = '700 12px "JetBrains Mono", monospace'
    ctx.fillText(
      attention
        ? `${cast[queue].name.toUpperCase()} · NEEDS YOU`
        : `${cast[queue].name.toUpperCase()} · ${toAgent(queue).toUpperCase().slice(0, 22)}`,
      34,
      22,
    )

    ctx.fillStyle = attention ? '#FFB000' : accent
    ctx.fillRect(0, 33, w, 2)

    // What this agent is doing, as the board tells it; with nothing to tell, the screen says so
    ctx.textAlign = 'left'
    ctx.fillStyle = attention ? '#FFE066' : accent
    ctx.font = '700 26px "JetBrains Mono", monospace'
    ctx.fillText(poseLabel[pose].toUpperCase(), 14, 72)
    ctx.fillStyle = '#EDEAE5'
    ctx.font = '500 13px "JetBrains Mono", monospace'
    ctx.fillText(work.now ? `#${work.now.id} ${work.now.text}` : 'No task running', 14, 98, w - 28)

    const figures: Array<[string, number]> = [['QUEUED', work.queued], ['TO REVIEW', work.review], ['ACCEPTED', work.accepted]]
    figures.forEach(([name, n], k) => {
      const x = 14 + k * 122
      ctx.strokeStyle = '#242832'
      ctx.lineWidth = 1
      ctx.strokeRect(x, 114, 112, 48)
      ctx.fillStyle = n ? '#EDEAE5' : '#6F7683'
      ctx.font = '700 22px "JetBrains Mono", monospace'
      ctx.fillText(String(n), x + 8, 140)
      ctx.fillStyle = '#9EA4B0'
      ctx.font = '600 10px "JetBrains Mono", monospace'
      ctx.fillText(name, x + 8, 155)
    })
    ctx.font = '500 11px "JetBrains Mono", monospace'
    ctx.fillStyle = '#9EA4B0'
    if (!work.events.length) ctx.fillText('No events from this agent yet', 14, 184)
    work.events.forEach((line, k) => ctx.fillText(line, 14, 182 + k * 16, w - 28))

    texture.needsUpdate = true
  }

  let disposed = false
  if (typeof document !== 'undefined' && document.fonts) {
    void Promise.all([
      document.fonts.load('400 24px "UnifrakturMaguntia"', 'C'),
      document.fonts.load('500 12px "JetBrains Mono"', '0123456789'),
    ]).then(() => {
      if (disposed) return
      for (const entry of entries) entry.lastSig = ''
    })
  }

  const baseColor = new T.Color()
  let lastSource: DeskSource = { tasks: [], runningIds: new Set(), events: [] }
  const work = Object.fromEntries(queues.map(q => [q, deskWork(q, lastSource)])) as Record<Queue, DeskWork>
  return {
    update(
      elapsed: number,
      posesByQueue: Record<Queue, Pose>,
      phase: DayPhase,
      reducedMotion: boolean,
      source: DeskSource,
    ) {
      const day = phase === 'día'
      let uploadsThisFrame = 0
      if (source.tasks !== lastSource.tasks || source.events !== lastSource.events || source.runningIds !== lastSource.runningIds) {
        lastSource = { tasks: source.tasks, events: source.events, runningIds: source.runningIds }
        for (const queue of queues) work[queue] = deskWork(queue, source)
      }
      for (const [idx, entry] of entries.entries()) {
        const pose = posesByQueue[entry.queue]
        // A screen is drawn again only when what it says changes
        const sig = `${cast[entry.queue].name}|${pose}|${work[entry.queue].sig}`
        if (entry.lastSig !== sig && uploadsThisFrame < 2) {
          entry.lastSig = sig
          drawScreen(entry, pose, work[entry.queue])
          uploadsThisFrame++
        }
        if (entry.display.setLedColor || entry.display.ledMaterial) {
          const active = pose !== 'absent' && pose !== 'sleep'
          const attention = pose === 'attention'
          if (attention) {
            const pulse = reducedMotion ? 0.9 : 0.58 + 0.42 * Math.sin(elapsed * 6.0 + idx)
            baseColor.set('#FFB000').multiplyScalar(pulse)
          } else if (active) {
            const pulse = reducedMotion ? 0.78 : 0.65 + 0.32 * Math.sin(elapsed * 2.4 + idx * 0.9)
            baseColor.set(cast[entry.queue].accent).multiplyScalar((day ? 0.72 : 1.0) * pulse)
          } else {
            baseColor.set('#2C303A')
          }
          if (entry.display.setLedColor) entry.display.setLedColor(baseColor)
          else if (entry.display.ledMaterial) entry.display.ledMaterial.color.copy(baseColor)
        }
      }
    },
    dispose() {
      disposed = true
      for (const entry of entries) entry.texture.dispose()
    },
  }
}

/**
 * Checkpoint 1b Signature Pieces & Luminous Floor Channels:
 * (1) Luminous floor channels linking Console, Racks, Local Room, Compute Core, Analysis Table, Mutation & Curved Data Wall.
 * (2) Compute Core / Supercomputer Tower at (-2.35, 0, -4.15) with live cryogenic core & tensor load bars.
 * (3) Holographic Analysis Table with Scanner at (-3.15, 0, -2.05) projecting 3D holographic data when researching.
 * (4) Curved Data-Visualisation Wall Room at (4.85, 0, -2.25) with 3 panoramic screens:
 *     - Advancing terminal/code lines
 *     - Models & traces delegation network ("who delegates to whom")
 *     - Real-time telemetry charts reacting to real harness state
 */
export interface WallTVInput {
  review: number | null
  pending: number | null
  running: number | null
  lastEvent: number | null
  events: ActivityEvent[]
  lab: OfficeLab | null
}

function createWallTV(props: T.Group, anchor: RoomRig['tvAnchor'], minimal: boolean, shared: SharedLabMaterials) {
  const tvMat = new T.MeshStandardMaterial({ color: '#13151B', metalness: 0.64, roughness: 0.34 })
  const bezel = addBox(
    props,
    [anchor.size[0] + 0.16, anchor.size[1] + 0.14, 0.145],
    [anchor.position.x, anchor.position.y, anchor.position.z - 0.082],
    tvMat,
  )
  bezel.castShadow = false
  const topTrimMesh = addBox(
    props,
    [anchor.size[0] + 0.18, 0.018, 0.156],
    [anchor.position.x, anchor.position.y + anchor.size[1] / 2 + 0.072, anchor.position.z - 0.082],
    shared.silverHighlight,
  )
  topTrimMesh.castShadow = false
  const botTrimMesh = addBox(
    props,
    [anchor.size[0] + 0.18, 0.014, 0.156],
    [anchor.position.x, anchor.position.y - anchor.size[1] / 2 - 0.072, anchor.position.z - 0.082],
    shared.silverBody,
  )
  botTrimMesh.castShadow = false
  // Architectural ceiling suspension struts anchoring the Wall TV to the north structural beam
  for (const dx of [-1.12, 1.12]) {
    addBox(
      props,
      [0.055, 0.68, 0.075],
      [anchor.position.x + dx, anchor.position.y + anchor.size[1] / 2 + 0.38, anchor.position.z - 0.082],
      shared.silverBody,
    ).castShadow = false
  }

  // Optimized 768x402 texture (44% smaller GPU upload per tick while staying razor-sharp!)
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 402
  const ctx = canvas.getContext('2d')!
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4

  const screenMat = new T.MeshBasicMaterial({ map: texture })
  const screenGeo = new T.PlaneGeometry(anchor.size[0], anchor.size[1])
  const screenMesh = new T.Mesh(screenGeo, screenMat)
  screenMesh.position.copy(anchor.position)
  props.add(screenMesh)

  let lastDraw = -999
  let lastSig = ''
  let lastEvents: ActivityEvent[] | null = null
  let lastState: WallTVInput = { review: null, pending: null, running: null, lastEvent: null, events: [], lab: null }

  function formatTicker(events: ActivityEvent[]): string {
    if (!events.length) return 'CAOS · NO RECENT EVENTS ON THE BOARD'
    return events
      .slice(0, 8)
      .map(ev => {
        const who = cast[ev.agent as Queue]?.name ?? ev.agent
        const time = LOCAL_TIME.format(ev.ts * 1000)
        const text = (ev.text || ev.note || ev.kind).replace(/\s+/g, ' ').trim().slice(0, 44)
        return `[${time}] ${who.toUpperCase()} · #${ev.task_id} ${text}`
      })
      .join('   ◆   ')
  }

  function draw(state: WallTVInput, elapsed: number, reducedMotion: boolean, detail: boolean) {
    const w = canvas.width
    const h = canvas.height
    const clock = localClock()

    ctx.fillStyle = '#080A0F'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#2C303A'
    ctx.lineWidth = 3
    ctx.strokeRect(6, 6, w - 12, h - 12)

    ctx.fillStyle = '#E2DFDA'
    ctx.font = '400 40px "UnifrakturMaguntia", serif'
    ctx.fillText('C', 32, 54)

    ctx.fillStyle = '#9EA4AE'
    ctx.font = '500 18px "JetBrains Mono", monospace'
    ctx.fillText('CAOS / LAB', 74, 49)

    ctx.textAlign = 'right'
    ctx.fillStyle = '#EBD3BB'
    ctx.fillText(`${clock.label}`, w - 32, 49)
    ctx.textAlign = 'left'

    ctx.fillStyle = '#2C303A'
    ctx.fillRect(32, 70, w - 64, 2)

    if (minimal && !detail) {
      const value = state.review ?? state.running ?? state.pending
      const stateLabel = state.review === null
        ? (state.running !== null ? 'RUNNING' : state.pending !== null ? 'QUEUED' : 'NO READING')
        : state.review === 0 ? 'ALL CLEAR · 0 TO DECIDE' : 'TO DECIDE · CLICK TO REVIEW'
      // Left hero counter + right telemetry summary bars so the main TV looks rich even from overview
      ctx.fillStyle = state.review ? '#ebd3bb' : '#e5eef7'
      ctx.font = '700 148px "JetBrains Mono", monospace'
      ctx.fillText(value === null ? '—' : String(value), 36, 222, 320)
      ctx.font = '700 22px "JetBrains Mono", monospace'
      ctx.fillStyle = '#ebd3bb'
      ctx.fillText(stateLabel, 38, 264, 420)

      // Right mini telemetry table (COLA / EN CURSO / MUTACIONES)
      ctx.fillStyle = '#12161F'
      ctx.fillRect(420, 94, 316, 178)
      ctx.strokeStyle = '#323846'
      ctx.lineWidth = 2
      ctx.strokeRect(420, 94, 316, 178)
      const sideRows: ReadonlyArray<readonly [string, string, string]> = [
        ['QUEUED', state.pending === null ? '—' : String(state.pending), '#DCD8D2'],
        ['RUNNING', state.running === null ? '—' : String(state.running), '#5CE1E6'],
        ['MUTATION', mutationScore(state.lab), '#6EE7B7'],
      ]
      sideRows.forEach(([lbl, val, col], rIdx) => {
        const ry = 138 + rIdx * 52
        ctx.fillStyle = '#9EA4AE'
        ctx.font = '600 16px "JetBrains Mono", monospace'
        ctx.fillText(lbl, 438, ry)
        ctx.textAlign = 'right'
        ctx.fillStyle = col
        ctx.font = '700 24px "JetBrains Mono", monospace'
        ctx.fillText(val, 716, ry + 2)
        ctx.textAlign = 'left'
      })

      // Bottom live event ticker bar
      ctx.fillStyle = '#11141B'
      ctx.fillRect(18, 306, w - 36, 68)
      ctx.strokeStyle = '#2C303A'
      ctx.lineWidth = 2
      ctx.strokeRect(18, 306, w - 36, 68)
      ctx.save()
      ctx.beginPath()
      ctx.rect(28, 310, w - 56, 60)
      ctx.clip()
      const tickerText = formatTicker(state.events)
      ctx.font = '500 18px "JetBrains Mono", monospace'
      const textWidth = ctx.measureText(tickerText).width
      const gap = 108
      const cycle = Math.max(1, textWidth + gap)
      const offset = reducedMotion ? 0 : (elapsed * 52) % cycle
      ctx.fillStyle = '#EDEAE5'
      ctx.fillText(tickerText, 34 - offset, 348)
      if (!reducedMotion && textWidth > w - 90) {
        ctx.fillText(tickerText, 34 - offset + cycle, 348)
      }
      ctx.restore()
      texture.needsUpdate = true
      return
    }

    const columns = [
      ['DECIDE', state.review, state.review !== null && state.review > 0 ? '#EBD3BB' : '#EDEAE5'],
      ['QUEUE', state.pending, '#EDEAE5'],
      ['RUNNING', state.running, '#EDEAE5'],
    ] as const
    columns.forEach(([label, value, color], idx) => {
      const x = 36 + idx * 238
      ctx.font = '700 98px "JetBrains Mono", monospace'
      ctx.fillStyle = color
      ctx.fillText(value === null ? '—' : String(value), x, 206, 195)
      ctx.fillStyle = '#9EA4AE'
      ctx.font = '500 18px "JetBrains Mono", monospace'
      ctx.fillText(label, x, 246)
    })

    ctx.fillStyle = '#6C7380'
    ctx.font = '400 16px "JetBrains Mono", monospace'
    ctx.fillText(
      `LAST CHANGE ${state.lastEvent === null ? '—' : LOCAL_TIME.format(state.lastEvent * 1000)}`,
      36,
      292,
    )

    ctx.fillStyle = '#11141B'
    ctx.fillRect(18, 318, w - 36, 64)
    ctx.strokeStyle = '#2C303A'
    ctx.lineWidth = 2
    ctx.strokeRect(18, 318, w - 36, 64)

    ctx.save()
    ctx.beginPath()
    ctx.rect(28, 322, w - 56, 56)
    ctx.clip()

    const tickerText = formatTicker(state.events)
    ctx.font = '500 18px "JetBrains Mono", monospace'
    const textWidth = ctx.measureText(tickerText).width
    const gap = 108
    const cycle = Math.max(1, textWidth + gap)
    const offset = reducedMotion ? 0 : (elapsed * 52) % cycle
    ctx.fillStyle = '#EDEAE5'
    ctx.fillText(tickerText, 34 - offset, 356)
    if (!reducedMotion && textWidth > w - 90) {
      ctx.fillText(tickerText, 34 - offset + cycle, 356)
    }
    ctx.restore()

    texture.needsUpdate = true
  }

  let disposed = false
  if (typeof document !== 'undefined' && document.fonts) {
    void Promise.all([
      document.fonts.load('400 40px "UnifrakturMaguntia"', 'C'),
      document.fonts.load('700 32px "JetBrains Mono"', '0123456789'),
    ]).then(() => {
      if (!disposed) lastDraw = -999
    })
  }

  return {
    screenMesh,
    update(elapsed: number, state: WallTVInput, reducedMotion: boolean, intervalSec: number, detail: boolean) {
      lastState = state
      const showDetail = detail || !minimal
      // The same events with other words (public view) must redraw too
      const reworded = state.events !== lastEvents
      lastEvents = state.events
      const sig = `${state.lab?.mutation.caught ?? '—'}|${state.review}|${state.pending}|${state.running}|${state.lastEvent}|${showDetail}`
      const needsTick = showDetail && !reducedMotion && elapsed - lastDraw >= intervalSec
      if (sig !== lastSig || reworded || needsTick || lastDraw < 0) {
        lastSig = sig
        lastDraw = elapsed
        draw(lastState, elapsed, reducedMotion, showDetail)
      }
    },
    dispose() {
      disposed = true
      tvMat.dispose()
      screenGeo.dispose()
      screenMat.dispose()
      texture.dispose()
    },
  }
}

/** What each zone says under its name: the one line somebody would ask from the door. */
function zoneReading(i: LabInstallationsUpdate): [string, string, string] {
  const decided = (i.lab?.trust ?? []).reduce((n, t) => n + t.decided, 0)
  const on = i.localServers.filter(s => s.online).length
  return [
    i.lab === null ? 'not read' : `${mutationScore(i.lab)} faults caught · ${decided} verdicts`,
    i.tv.running === null ? 'not read' : `${i.tv.running} running · ${i.tv.pending ?? 0} queued · ${on} local`,
    i.tv.review === null ? 'not read' : `${i.tv.review} waiting for you · ${i.traceCount ?? 0} on file`,
  ]
}

export interface LabInstallationsUpdate {
  elapsed: number
  phase: DayPhase
  reducedMotion: boolean
  quality: QualityProfile
  tasks: Task[]
  agents: readonly Agent[]
  runningIds: ReadonlySet<number>
  known?: KnownReading | null
  ports?: readonly Port[] | null
  hidePorts?: boolean
  /** Seat -> what its agent reports now. Empty in the public view. */
  live?: Readonly<Record<string, string>>
  events: ActivityEvent[]
  week: readonly number[] | null
  stalledIds: ReadonlySet<number>
  lab: OfficeLab | null
  poses: Record<Queue, Pose>
  tv: WallTVInput
  screenDetail: boolean
  runs: OfficeOrchestration[]
  draftPlan: OrchestrationPlan | null
  /** Plans that ended and wait for a decision. */
  finished: readonly OfficeOrchestration[]
  /** An empty instrument shows an example that says so. Never in the public view. */
  examples: boolean
  deliveryCount: number
  localServers: LocalServerState[]
  novaInArchive: boolean
  traceCount: number | null
  inbox: readonly Task[]
  openDelivery: OpenDelivery | null
  overview: RunOverview | null
  simVista: CameraPreset | null
}

export interface LabInstallationsRig {
  tvScreenMesh: T.Mesh
  trayHitMesh: T.Mesh
  whiteboardHitMesh: T.Mesh
  globeHitMesh: T.Mesh
  /** The part of the plan nearest to a point of the screen. */
  pickPart: (camera: T.Camera, px: number, py: number, width: number, height: number) => string | null
  mutationHitMesh: T.Mesh
  oscilloscopeHitMesh: T.Mesh
  archiveHitMesh: T.Mesh
  localRoomHitMesh: T.Mesh
  supercomputerHitMesh: T.Mesh
  analysisTableHitMesh: T.Mesh
  curvedWallHitMesh: T.Mesh
  knownHitMesh: T.Mesh
  portsHitMesh: T.Mesh
  /** Test, Run, Review. */
  boardHits: T.Mesh[]
  attachDisplays(displays: Record<Queue, Display>): void
  triggerTaskCreated(queue: string): void
  triggerChangeLanded(): void
  update(input: LabInstallationsUpdate): void
  dispose(): void
}

export function createLabInstallations(
  props: T.Group,
  room: RoomRig,
  initialDisplays: Record<Queue, Display> | null,
  glowMap: T.Texture,
  summaryScreens: boolean,
): LabInstallationsRig {
  const sharedMats = createSharedLabMaterials()
  const flights = createFlights(props, room.trayAnchor, room.localRoomAnchor)
  const landingPulse = createLandingPulse(props)
  const integrity = createIntegrity(props, room.mutationBayAnchor, 0, sharedMats)
  const trust = createTrust(props, room.oscilloscopeAnchor, 0, sharedMats)
  const office = createOffice(props, DIRECTOR_DESK_POS, sharedMats)
  const orchestration = createRoute(props)
  const memory = createMemory(props, room.traceArchiveAnchor, sharedMats)
  const dies = createDies(props, room.localRoomAnchor, sharedMats)
  const lock = createLock(props, new T.Vector3(...COMPUTE_CORE_POS), sharedMats)
  const calibration = createCalibration(props, ANALYSIS_TABLE_POS, sharedMats)
  const wall = createWallRibbon(props, DATA_WALL_POS, sharedMats)
  const table = createLongTable(props, sharedMats)
  const floor = createFloor(props, sharedMats)
  const known = createKnown(props, knownAnchor, sharedMats)
  const boards = createBoards(props, sharedMats)
  const ports = createPorts(props, portsAnchor, sharedMats)
  const steam = createBalconySteam(props, room.balconyTablePos, glowMap)
  // The hanging screen repeated the wall and the office: it stays built, out of sight, for the summary view
  const tvGroup = new T.Group()
  tvGroup.visible = false
  props.add(tvGroup)
  const tv = createWallTV(tvGroup, room.tvAnchor, summaryScreens, sharedMats)
  tv.screenMesh.raycast = () => undefined
  let livingDisplays = initialDisplays ? createLivingDisplays(initialDisplays) : null

  return {
    tvScreenMesh: tv.screenMesh,
    trayHitMesh: office.hitMesh,
    whiteboardHitMesh: orchestration.hitMesh,
    globeHitMesh: orchestration.globeHit,
    pickPart: orchestration.pick,
    mutationHitMesh: integrity.hitMesh,
    oscilloscopeHitMesh: trust.hitMesh,
    archiveHitMesh: memory.hitMesh,
    localRoomHitMesh: dies.hitMesh,
    supercomputerHitMesh: lock.hitMesh,
    analysisTableHitMesh: calibration.hitMesh,
    curvedWallHitMesh: wall.hitMesh,
    knownHitMesh: known.hitMesh,
    portsHitMesh: ports.hitMesh,
    boardHits: boards.hits,
    attachDisplays(displays: Record<Queue, Display>) {
      livingDisplays?.dispose()
      livingDisplays = createLivingDisplays(displays)
    },
    triggerTaskCreated(queue: string) {
      flights.triggerDispatch(queue)
    },
    triggerChangeLanded() {
      landingPulse.trigger()
    },
    update(input: LabInstallationsUpdate) {
      flights.update(input.elapsed, input.tasks, input.runningIds, input.stalledIds, input.simVista, input.reducedMotion)
      landingPulse.update(input.elapsed, input.simVista, input.reducedMotion)
      integrity.update(input.elapsed, input.lab, input.reducedMotion)
      trust.update(input.elapsed, input.lab, input.examples, input.reducedMotion)
      const run = input.runs[0]
      office.update(input.elapsed, {
        inbox: input.inbox, needsYou: input.tv.review, running: input.tv.running, queued: input.tv.pending, lab: input.lab, open: input.openDelivery,
        plan: run ? { done: run.subtasks.filter(x => x.state === 'delivered').length, all: run.subtasks.length } : null,
      }, input.reducedMotion)
      orchestration.update(input.elapsed, routeOf(input.runs, input.finished, input.draftPlan, input.tasks, input.examples), input.tv.pending === null, input.reducedMotion)
      memory.update(input.tasks, input.traceCount, input.novaInArchive, input.elapsed, input.reducedMotion)
      dies.update(input.localServers, input.elapsed, input.reducedMotion, input.simVista !== null && input.simVista !== 'live')
      lock.update(input.elapsed, lockReading(input.tasks, input.runningIds, input.tv.pending, input.overview), input.overview === null, input.examples, input.reducedMotion)
      calibration.update(input.elapsed, input.tasks, input.examples, input.reducedMotion)
      wall.update(input.elapsed, { events: input.events, review: input.tv.review, reducedMotion: input.reducedMotion }, input.quality.tvUpdateSec)
      table.update(input.elapsed, input.poses, activeSeats(), input.tasks, input.runningIds, input.reducedMotion, input.live)
      boards.update({ lab: input.lab, tasks: input.tasks, runningIds: input.runningIds, inbox: input.inbox, queued: input.tv.pending, agents: input.agents, hide: input.hidePorts === true })
      known.update(input.known ?? null, input.elapsed, input.reducedMotion)
      ports.update(input.ports ?? null, input.hidePorts === true, input.elapsed, input.reducedMotion)
      floor.update(input.elapsed, input.runningIds.size, input.tv.review ?? 0, zoneReading(input), input.reducedMotion)
      steam.update(input.elapsed, input.reducedMotion)
      tv.update(input.elapsed, input.tv, input.reducedMotion, input.quality.tvUpdateSec, input.screenDetail)
      livingDisplays?.update(
        input.elapsed,
        input.poses,
        input.phase,
        input.reducedMotion,
        input,
      )
    },
    dispose() {
      for (const machine of [flights, landingPulse, integrity, trust, office, orchestration, memory, dies, lock, calibration, wall, table, floor, known, ports, boards]) machine.dispose()
      steam.dispose()
      tv.dispose()
      livingDisplays?.dispose()
      sharedMats.silverBody.dispose()
      sharedMats.silverHighlight.dispose()
      sharedMats.silverValley.dispose()
      sharedMats.obsidianMat.dispose()
      sharedMats.borderMat.dispose()
    },
  }
}
