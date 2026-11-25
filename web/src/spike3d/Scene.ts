import { loadPilot } from './Pilot'
import * as T from 'three'
import { cast, queues, type FigureState, type Position, type Queue, type Pose } from './Cast'
import { addFurniture, buildRoom, softMap, type Display } from './NightRoom'
import { deskObject, loadFigures, type Figure } from './Figures'
import { controlCamera, isLabInstrumentId, type CameraPreset, type LabInstrumentId, type Pick as CameraPick } from './Camera'
import { phaseNow, type DayPhase } from './Period'
import { typeAtDesk } from './Typing'
import {
  easeIdle,
  newRoutineClock,
  performHandoff,
  performRoutine,
  poseAttention,
  poseBalcony,
  poseChat,
  poseInspect,
  routinePhase,
} from './Life'
import {
  CHAT_PAIR_SPOTS,
  MACHINE_SPOTS,
  buildPolyline,
  planPath,
  samplePolyline,
  type MachineSpotId,
  type PolylinePath,
} from './Navigation'
import { makeCat } from './Cat'
import { createCity } from './City'
import { createPostFX, isSoftwareWebGL } from './PostFX'
import { createLabInstallations, type LocalServerState } from './LabInstallations'
import { AdaptiveQualityController, RenderBudget, type QualityLevel, type QualityStatus } from './Quality'
import { batchStaticMeshes } from './Batch'
import {
  ANALYSIS_TABLE_POS,
  MEETING_POS,
  balconyRail,
  balconySeat,
  balconySeat2,
  brainReserve,
  consoleCenter,
  eastWall,
  localAnchor,
} from './LabLayout'
import { makeBrain } from './Brain'
import { makeTaskHolograms } from './Holograms'
import { makeReflections } from './Finish'
import { createLabZones } from './LabZones'
import type { AgentLink } from './labData'
import { measureFrames, measureGpu, type FramePerformance } from './Performance'
import type { ActivityEvent, Agent, OfficeLab, OfficeOrchestration, OrchestrationPlan, RunOverview, Task } from '../api'
import type { OpenDelivery } from './LivingOffice'
import type { HandoffPair } from './Meeting'

export type { Pose } from './Cast'

export type SceneState = {
  people: Record<Queue, FigureState>
  review: number | null
  pending: number | null
  running: number | null
  lastEvent: number | null
  participants: ReadonlySet<Queue>
  orchestrationCount: number | null
  phaseOverride?: DayPhase | null
  simVista?: CameraPreset | null
  tasks?: Task[]
  agents?: readonly Agent[]
  runningTaskIds?: ReadonlySet<number>
  activityEvents?: ActivityEvent[]
  week?: readonly number[] | null
  stalledIds?: ReadonlySet<number>
  lab?: OfficeLab | null
  handoffPair?: HandoffPair | null
  runs?: OfficeOrchestration[]
  draftPlan?: OrchestrationPlan | null
  finished?: OfficeOrchestration[]
  deliveryCount?: number
  localServers?: LocalServerState[]
  traceCount?: number | null
  inbox?: readonly Task[]
  openDelivery?: OpenDelivery | null
  overview?: RunOverview | null
  /** The engine stopped answering: nothing on screen is current. */
  offline?: boolean
  showLabels?: boolean
  publicView?: boolean
  live?: Readonly<Record<string, string>>
  known?: { kept: number; offered: number } | null
  ports?: readonly { name: string; on: boolean; kind: 'tool' | 'local' | 'server' }[] | null
  rainEnabled?: boolean
  links?: readonly AgentLink[]
}

type MachineDest = `machine:${MachineSpotId}`
type Destination =
  | Pose
  | 'balcony_seat'
  | 'balcony_seat2'
  | 'balcony_rail'
  | 'archive'
  | 'meeting'
  | 'handoff'
  | 'chat_a'
  | 'chat_b'
  | MachineDest
type Walk = { path: PolylinePath; target: T.Vector3; elapsed: number; duration: number }
type Seat = {
  queue: Queue
  figure?: Figure
  head?: T.Object3D
  signal: FigureState
  position: T.Vector3
  destination: Destination
  walk: Walk | null
  tangent: T.Vector3
  restUntil: number
  nextOut: number
  observedIdleAt: number
  lifeStep: number
  routine: ReturnType<typeof newRoutineClock>
  shadowIndex: number
  tool: T.Group
  frozenPoseKey?: string
  hasClipPose?: boolean
}

const isMachineDest = (d: Destination): d is MachineDest => d.startsWith('machine:')
const machineIdOf = (d: MachineDest): MachineSpotId => d.slice(8) as MachineSpotId
const isChatDest = (d: Destination) => d === 'chat_a' || d === 'chat_b'

const SPECIALTY_MACHINES: Record<Queue, readonly MachineSpotId[]> = {
  pickle: ['mutation', 'oscilloscope', 'archive'],
  codex: ['reactor', 'local_room', 'oscilloscope'],
  opencode: ['archive', 'ab_table', 'local_room'],
  haiku: ['wall', 'ab_table', 'mutation'],
  claude: ['reactor', 'wall', 'ab_table'],
  agy: ['wall', 'plan_board', 'oscilloscope'],
  person: ['plan_board', 'wall'],
}

const vector = (p: Position) => new T.Vector3(...p)
const EMPTY: FigureState = { pose: 'absent', since: null }
const HANDOFF_CENTER = new T.Vector3(consoleCenter[0], 0, consoleCenter[2])
const RESEARCH_CENTER = new T.Vector3(ANALYSIS_TABLE_POS[0], 0, ANALYSIS_TABLE_POS[2])
const localAttentionVec = new T.Vector3()

function seatPoint(
  queue: Queue,
  destination: Destination,
  handoffPair: HandoffPair | null,
): Position {
  const { desk: [x, z], side } = cast[queue]
  if (destination === 'handoff' && handoffPair) {
    if (queue === handoffPair.from) return [MEETING_POS[0] - 0.65, 0, MEETING_POS[2]]
    if (queue === handoffPair.to) return [MEETING_POS[0] + 0.65, 0, MEETING_POS[2]]
  }
  if (destination === 'balcony_seat') return [balconySeat[0], 0.12, balconySeat[2]]
  if (destination === 'balcony_seat2') return balconySeat2
  if (destination === 'balcony_rail') return balconyRail
  if (destination === 'archive') return MACHINE_SPOTS.archive.position
  if (destination === 'chat_a') return CHAT_PAIR_SPOTS[0].position
  if (destination === 'chat_b') return CHAT_PAIR_SPOTS[1].position
  if (isMachineDest(destination)) return MACHINE_SPOTS[machineIdOf(destination)].position
  // Who takes part in a plan stands by its own place, around the globe
  if (destination === 'research') {
    // Individual & collaborative research around the Zone 2 Holographic Analysis Table
    const spots: Record<Queue, Position> = {
      claude: [ANALYSIS_TABLE_POS[0] + 1.75, 0, ANALYSIS_TABLE_POS[2] + 0.15],
      opencode: [ANALYSIS_TABLE_POS[0] - 1.75, 0, ANALYSIS_TABLE_POS[2] + 0.10],
      pickle: [ANALYSIS_TABLE_POS[0] + 0.12, 0, ANALYSIS_TABLE_POS[2] - 1.02],
      agy: [ANALYSIS_TABLE_POS[0] - 0.58, 0, ANALYSIS_TABLE_POS[2] + 1.02],
      haiku: [ANALYSIS_TABLE_POS[0] + 1.25, 0, ANALYSIS_TABLE_POS[2] - 1.05],
      codex: [ANALYSIS_TABLE_POS[0] - 1.25, 0, ANALYSIS_TABLE_POS[2] - 1.05],
      person: [ANALYSIS_TABLE_POS[0] + 0.45, 0, ANALYSIS_TABLE_POS[2] + 1.04],
    }
    return spots[queue]
  }
  if (destination === 'sleep') return balconySeat2
  if (destination === 'working') return [x, 0.145, z + side * (queue === 'person' ? 0.47 : 0.80)]
  return [x + (queue === 'person' ? 0.59 : 0.48), 0, z + side * (queue === 'person' ? 0.68 : 1.32)]
}

export interface SceneCallbacks {
  onCharacter: (queue: Queue) => void
  onContextLost: () => void
  onReview: () => void
  onTray: () => void
  onWhiteboard: (part: string | null, x: number, y: number) => void
  onInstrument?: (instrument: LabInstrumentId) => void
  onTeam?: (id: 'memory' | 'connections') => void
  onHover?: (item: CameraPick, x: number, y: number) => void
  onFps: (fps: number) => void
  onPerformance: (sample: FramePerformance | null) => void
  onPhase: (phase: DayPhase) => void
  onFocused: () => void
  onQuality: (status: QualityStatus) => void
  labelNodes: () => Partial<Record<Queue, HTMLElement | null>>
  onReduced?: (reduced: boolean) => void
  /** Runs right after each frame, while the WebGL buffer is still readable. */
  onFrame?: (canvas: HTMLCanvasElement) => void
}

function placeOverlay(el: HTMLElement, { x, y, z }: T.Vector3, key: 'visible' | 'framed',
  limitX: number, lowY: number, highY: number) {
  const visible = z >= -1 && z <= 1 && Math.abs(x) < limitX && y > lowY && y < highY
  const state = visible ? 'true' : 'false'
  if (el.dataset[key] !== state) el.dataset[key] = state
  if (!visible) return
  const left = `${((x + 1) * 50).toFixed(1)}%`
  const top = `${((1 - y) * 50).toFixed(1)}%`
  if (el.style.left !== left) el.style.left = left
  if (el.style.top !== top) el.style.top = top
}

export function createScene(host: HTMLElement, callbacks: SceneCallbacks) {
  const params = new URLSearchParams(location.search)
  const excluded = new Set(params.get('medir') === '1' ? (params.get('sin') ?? '').split(',') : [])
  const finished = !excluded.has('materiales')
  const scene = new T.Scene()
  scene.background = new T.Color('#060607')
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  const isSoftware = isSoftwareWebGL(renderer)
  // The neutral curve takes the smallest channel out of every dark colour, and graphite came out navy: it keeps its grey with a tenth of that
  T.ShaderChunk.tonemapping_pars_fragment = T.ShaderChunk.tonemapping_pars_fragment.replace('float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;', 'float offset = 0.12 * ( x < 0.08 ? x - 6.25 * x * x : 0.04 );')
  renderer.toneMapping = T.NeutralToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  // three resets its counters after the shadow pass; with the composer they are reset once per frame, so the shadow calls are counted apart
  const shadowCost = { calls: 0, triangles: 0 }
  const drawShadows = renderer.shadowMap.render.bind(renderer.shadowMap)
  renderer.shadowMap.render = (...args) => {
    const { calls, triangles } = renderer.info.render
    drawShadows(...args)
    // Without the composer three already dropped them
    const counted = !renderer.info.autoReset
    // Every pass of the composer comes through here: only the first one draws shadows, and the rest must not erase what it cost
    if (calls === 0 || !counted) shadowCost.calls = shadowCost.triangles = 0
    if (counted) {
      shadowCost.calls += renderer.info.render.calls - calls
      shadowCost.triangles += renderer.info.render.triangles - triangles
    }
  }
  renderer.shadowMap.needsUpdate = true
  host.appendChild(renderer.domElement)
  // The GPU can drop the context (driver reset, sleep): say it instead of leaving a black canvas
  const onContextLost = (e: Event) => { e.preventDefault(); callbacks.onContextLost() }
  renderer.domElement.addEventListener('webglcontextlost', onContextLost)

  const qualityCtrl = new AdaptiveQualityController('alta', isSoftware, performance.now())
  const budget = new RenderBudget()
  let activeProfile = qualityCtrl.profile()
  let capturePixels: number | null = null
  renderer.setPixelRatio(isSoftware ? 1 : Math.min(devicePixelRatio, activeProfile.maxPixelRatio))

  const camera = new T.PerspectiveCamera(42, 1, 0.12, 180)
  const props = new T.Group()
  scene.add(props)
  const glowMap = softMap()
  const room = buildRoom(scene, props, renderer, finished)
  room.applyQuality(activeProfile)

  const { door } = room
  door.userData.dynamic = true
  const city = createCity(!excluded.has('ciudad'))
  scene.add(city.group)
  batchStaticMeshes(city.group, new Set())
  const postfx = createPostFX(renderer, scene, camera, activeProfile.useWebGLPostFX)
  const shadowGeo = new T.PlaneGeometry(1, 1)
  shadowGeo.rotateX(-Math.PI / 2)
  const shadowMat = new T.MeshBasicMaterial({
    map: glowMap,
    color: '#060607',
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  })
  const shadowInst = new T.InstancedMesh(shadowGeo, shadowMat, queues.length + 1)
  shadowInst.userData.dynamic = true
  shadowInst.frustumCulled = false
  const shadowMatrix = new T.Matrix4()
  const hiddenShadowMatrix = new T.Matrix4().makeScale(0, 0, 0)
  for (let i = 0; i < queues.length + 1; i++) shadowInst.setMatrixAt(i, hiddenShadowMatrix)
  shadowInst.instanceMatrix.needsUpdate = true
  props.add(shadowInst)
  const cat = makeCat(props, (x, z) => {
    shadowMatrix.makeScale(0.46, 1, 0.58)
    shadowMatrix.setPosition(x, 0.024, z)
    shadowInst.setMatrixAt(queues.length, shadowMatrix)
  })

  let pending: number | null = null
  const catTarget = new T.Vector3()
  const labelProjection = new T.Vector3()
  const labelSlots: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [0, 1],
    [0, -1],
    [-1.15, 0.35],
    [1.15, 0.35],
    [0, 1.85],
    [-1.35, -0.45],
    [1.35, -0.45],
  ]
  const occupiedLabels: { x: number; y: number; halfWidth: number; height: number }[] = []
  const projectedBrain = new T.Vector3()
  const brainAnchor = new T.Vector3(...brainReserve)
  const labelOffset = new T.Vector3(0, 1.55, 0)
  let phaseOverride: DayPhase | null = null
  let phase: DayPhase = phaseNow()
  room.phase(phase)
  callbacks.onPhase(phase)
  callbacks.onQuality(qualityCtrl.status())

  let checkTimeAt = 0
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let disposed = false
  let paused = typeof document !== 'undefined' && document.visibilityState === 'hidden'
  let frozenDirty = true
  let rafId = 0
  let softwareTimer = 0
  let unfreezeTimer = 0
  let scheduleFrame = () => {}
  let displays: Record<Queue, Display> | null = null
  let latestState: SceneState = {
    people: Object.fromEntries(queues.map(q => [q, EMPTY])) as Record<Queue, FigureState>,
    review: null,
    pending: null,
    running: null,
    lastEvent: null,
    participants: new Set(),
    orchestrationCount: null,
    tasks: [],
    runningTaskIds: new Set(),
    activityEvents: [],
    lab: null,
    handoffPair: null,
    simVista: null,
    phaseOverride: null,
    runs: [],
    draftPlan: null,
    deliveryCount: 0,
    localServers: [],
    traceCount: null,
    showLabels: false,
    rainEnabled: false,
  }

  const installations = createLabInstallations(props, room, null, glowMap, !excluded.has('pantallas'))
  const zones = excluded.has('zonas') ? null : createLabZones(props, glowMap)
  const brain = excluded.has('cerebro') ? null : makeBrain(props)
  const reflections = excluded.has('reflejos') || !finished ? null : makeReflections(props, glowMap, Boolean(brain))
  const cards = excluded.has('encargos') ? null : makeTaskHolograms(props, room.trayAnchor)
  reflections?.phase(phase)
  zones?.phase(phase)
  reflections?.quality(activeProfile.reflections || activeProfile.level === 'baja')
  brain?.quality(renderer.getPixelRatio())
  let posesByQueue = {} as Record<Queue, Pose>
  const emptyTaskIds = new Set<number>()

  const seats = queues.map((queue, shadowIndex): Seat => {
    const tool = deskObject(queue)
    tool.userData.dynamic = true
    const member = cast[queue]
    tool.position.set(
      member.desk[0] - 0.30,
      0.674 + 0.005,
      member.desk[1] + member.side * (queue === 'person' ? 0.17 : 0.42),
    )
    tool.rotation.y = member.side === 1 ? Math.PI : 0
    tool.traverse(o => {
      o.castShadow = false
    })
    props.add(tool)
    return {
      queue,
      position: vector(seatPoint(queue, 'absent', null)),
      destination: 'absent',
      walk: null,
      signal: EMPTY,
      tangent: new T.Vector3(0, 0, 1),
      restUntil: 0,
      nextOut: 1400 + shadowIndex * 1350,
      observedIdleAt: 0,
      lifeStep: shadowIndex,
      routine: newRoutineClock(),
      shadowIndex,
      tool,
    }
  })

  const applyQualityProfile = () => {
    activeProfile = budget.configure(qualityCtrl.profile())
    const pr = capturePixels && host.clientHeight
      ? Math.min(2.6, capturePixels / host.clientHeight)
      : (isSoftware ? 1 : Math.min(devicePixelRatio, activeProfile.maxPixelRatio)) * budget.pixelScale()
    renderer.setPixelRatio(pr)
    renderer.shadowMap.enabled = activeProfile.shadows
    room.applyQuality(activeProfile)
    reflections?.quality(activeProfile.reflections || activeProfile.level === 'baja')
    brain?.quality(pr)
    postfx.setEnabled(activeProfile.useWebGLPostFX)
    const w = host.clientWidth
    const h = host.clientHeight
    if (w && h) {
      renderer.setSize(w, h, false)
      postfx.resize(w, h)
    }
    renderer.shadowMap.needsUpdate = true
    const st = qualityCtrl.status()
    host.dataset.quality = st.level
    callbacks.onQuality(st)
    frozenDirty = true
    scheduleFrame()
  }
  host.dataset.quality = activeProfile.level

  // Characters, furniture and batches have no owner of their own. Disposing twice is harmless
  const disposeScene = () => {
    scene.traverse(obj => {
      if (!(obj instanceof T.Mesh || obj instanceof T.Sprite || obj instanceof T.Points || obj instanceof T.Line)) return
      obj.geometry?.dispose()
      for (const material of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        for (const value of Object.values(material)) if (value instanceof T.Texture) value.dispose()
        material.dispose()
      }
    })
    scene.clear()
  }
  const fail = () => {
    if (!disposed) host.dataset.assetError = 'true'
  }
  let pilot: Awaited<ReturnType<typeof loadPilot>> | null = null
  const furniture = (async () => {
    const loadedPilot = excluded.has('piloto') || !finished ? null :
      await loadPilot(excluded).catch(error => {
        console.warn('Could not load the central pilot.', error)
        return null
      })
    if (disposed) {
      loadedPilot?.dispose()
      return
    }
    pilot = loadedPilot
    if (pilot) {
      for (const part of ['Pilot_consola']) {
        pilot.model.getObjectByName(part)?.traverse(obj => obj.layers.enable(1))
      }
      scene.add(pilot.model)
      pilot.phase(phase)
      brain?.mountEmitter()
      room.setPilot(!excluded.has('piloto-suelo'))
    }
    host.dataset.pilot = pilot ? 'ready' : excluded.has('piloto') ? 'excluded' : 'fallback'
    const loaded = addFurniture(props, glowMap, finished, Boolean(pilot))
    displays = loaded
    installations.attachDisplays(loaded)
    seats.forEach(seat => displays?.[seat.queue].update(seat.signal.pose, phase))
    batchStaticMeshes(props, new Set([door]))
    renderer.shadowMap.needsUpdate = true
    frozenDirty = true
    scheduleFrame()
  })()
  const figures = loadFigures().then(loaded => {
    if (disposed) {
      for (const queue of queues) scene.add(loaded[queue].root)   // arrived late: the sweep below frees them
      disposeScene()
      return
    }
    for (const seat of seats) {
      seat.figure = loaded[seat.queue]
      seat.head = seat.figure.model.getObjectByName('Head')
      seat.figure.root.visible = seat.destination !== 'absent'
      seat.figure.root.traverse(obj => {
        if (obj instanceof T.SkinnedMesh && !obj.name.toLowerCase().includes('eye')) {
          obj.layers.enable(1)
        }
      })
      scene.add(seat.figure.root)
    }
    host.dataset.kiraReady = 'true'
    renderer.shadowMap.needsUpdate = true
    frozenDirty = true
    scheduleFrame()
  })
  void Promise.all([furniture, figures]).then(() => {
    if (!disposed) {
      host.dataset.roomReady = 'true'
      frozenDirty = true
      scheduleFrame()
    }
  }, fail)

  if (typeof document !== 'undefined' && document.fonts) {
    void document.fonts.ready.then(() => {
      if (!disposed) {
        window.setTimeout(() => {
          if (!disposed) {
            frozenDirty = true
            scheduleFrame()
          }
        }, 0)
      }
    })
  }

  function syncPhase(nextPhase: DayPhase) {
    if (nextPhase === phase) return
    phase = nextPhase
    room.phase(phase)
    pilot?.phase(phase)
    reflections?.phase(phase)
    zones?.phase(phase)
    callbacks.onPhase(phase)
    seats.forEach(seat => displays?.[seat.queue].update(seat.signal.pose, phase))
    renderer.shadowMap.needsUpdate = true
    frozenDirty = true
  }

  const isBalconyDest = (d: Destination) => d === 'balcony_seat' || d === 'balcony_seat2' || d === 'balcony_rail' || d === 'sleep'
  const isLifeDest = (d: Destination) => isBalconyDest(d) || isMachineDest(d) || isChatDest(d)
  const canRoam = (pose: Pose) => pose === 'idle'   // whoever needs you stays where you can find them

  function go(seat: Seat, to: Destination, snap = false) {
    const handoffPair = latestState.handoffPair ?? null
    const target = vector(seatPoint(seat.queue, to, handoffPair))
    const currentTarget = seat.walk?.target ?? seat.position
    if (to === seat.destination && !snap && currentTarget.distanceTo(target) < .08) return
    const from = seat.destination
    seat.destination = to
    if (
      snap ||
      reduced.matches ||
      (from === 'absent' && to !== 'meeting' && to !== 'handoff') ||
      to === 'absent' ||
      seat.position.distanceTo(target) < 0.09
    ) {
      seat.walk = null
      seat.position.copy(target)
      return
    }
    const here = seat.position
    const points = planPath([here.x, here.y, here.z], [target.x, target.y, target.z])
    const path = buildPolyline(points)
    const speed = isBalconyDest(to) || isBalconyDest(from) ? 1.12 : 1.38
    seat.walk = {
      path,
      target,
      elapsed: 0,
      duration: Math.max(0.55, path.length / speed),
    }
  }

  function update(state: SceneState) {
    latestState = state
    posesByQueue = Object.fromEntries(queues.map(queue => [queue, state.people[queue].pose])) as Record<Queue, Pose>
    brain?.state(state.people, state.runs ?? [], state.links ?? [])
    host.dataset.orbit = (state.runs ?? []).length ? 'activa' : 'inactiva'
    reflections?.sources(state.people, state.localServers ?? [])
    cards?.update(state.tasks ?? [], state.runningTaskIds ?? emptyTaskIds, state.runs ?? [],
      state.people, animElapsed, reduced.matches)
    phaseOverride = state.phaseOverride ?? null
    syncPhase(phaseOverride ?? phaseNow())

    const now = performance.now()
    if (
      state.review === null ||
      state.pending === null ||
      state.running === null ||
      state.orchestrationCount === null
    ) {
      pending = null
    } else {
      pending = state.review + state.pending + state.running + state.orchestrationCount
    }

    const handoff = state.handoffPair ?? null
    const snapHandoff = state.simVista === 'interaccion'
    const isBalconyVista = state.simVista === 'balcon'
    const isArchiveVista = state.simVista === 'archivo'
    const novaInAbMatch = (state.tasks ?? []).some(
      t =>
        (t.queue === 'opencode' || t.agent === 'opencode') &&
        (state.runningTaskIds?.has(t.id) || t.status === 'sending') &&
        /^\[(?:TORNEO A\/B · LADO|A\/B MATCH · SIDE) [AB]\]/i.test(t.text),
    )

    for (const seat of seats) {
      const next = state.people[seat.queue]
      const previous = seat.signal.pose
      seat.signal = next
      displays?.[seat.queue].update(next.pose, phase)

      if (isBalconyVista && seat.queue === 'codex') {
        go(seat, 'balcony_seat', true)
        continue
      }
      if (isBalconyVista && seat.queue === 'haiku') {
        go(seat, 'balcony_rail', true)
        continue
      }
      if (isArchiveVista && seat.queue === 'opencode') {
        go(seat, 'archive', true)
        continue
      }
      if (handoff && (seat.queue === handoff.from || seat.queue === handoff.to)) {
        go(seat, 'handoff', snapHandoff)
        continue
      }
      if (state.participants.has(seat.queue)) {
        go(seat, 'meeting')
        continue
      }
      // Nova walks to the Trace Archive during normal research, and uses the A/B Table during A/B matches
      if (seat.queue === 'opencode' && next.pose === 'research' && !novaInAbMatch) {
        go(seat, 'archive')
        continue
      }
      // Keep active waiting-room life rounds uninterrupted across periodic /api/state polls
      if (canRoam(next.pose) && next.pose === previous && isLifeDest(seat.destination)) {
        continue
      }
      if (
        next.pose !== previous ||
        seat.destination === 'meeting' ||
        seat.destination === 'handoff' ||
        seat.destination === 'archive' ||
        (isLifeDest(seat.destination) && !canRoam(next.pose))
      ) {
        if (canRoam(next.pose)) {
          seat.observedIdleAt = now
          seat.nextOut = animElapsed * 1000 + 1400 + seat.shadowIndex * 1350
        }
        seat.restUntil = 0
        go(seat, next.pose, false)
      }
    }
    renderer.shadowMap.needsUpdate = true
    frozenDirty = true
    scheduleFrame()
  }

  let rendering = false
  const markDirty = () => {
    frozenDirty = true
    if (!rendering) scheduleFrame()
  }

  const ray = new T.Raycaster()
  const screenHead = new T.Vector3()
  let picked: { part: string | null; x: number; y: number } = { part: null, x: 0, y: 0 }
  const view = controlCamera(
    renderer.domElement,
    camera,
    reduced,
    (x, y): CameraPick => {
      const rect = renderer.domElement.getBoundingClientRect()
      ray.setFromCamera(
        new T.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1),
        camera,
      )
      const people = seats.flatMap(seat => (seat.figure?.root.visible ? [seat.figure.root] : []))
      const interactiveObjects: T.Object3D[] = [
        installations.trayHitMesh,
        installations.whiteboardHitMesh,
        installations.globeHitMesh,
        installations.tvScreenMesh,
        ...people,
      ]
      const nearestDepthOk = (hit: T.Intersection) => {
        const depth = -screenHead.copy(hit.point).applyMatrix4(camera.matrixWorldInverse).z
        return depth >= camera.near && depth <= camera.far
      }
      const first = ray.intersectObjects(interactiveObjects, true).find(nearestDepthOk)
      if (first?.object === installations.trayHitMesh) return 'tray'
      if (first?.object === installations.whiteboardHitMesh || first?.object === installations.globeHitMesh) {
        picked = { part: installations.pickPart(camera, x - rect.left, y - rect.top, rect.width, rect.height), x: x - rect.left, y: y - rect.top }
        return 'whiteboard'
      }
      if (first?.object === installations.tvScreenMesh) return 'review'
      for (let item: T.Object3D | undefined = first?.object; item; item = item.parent ?? undefined) {
        if (item.userData.queue) return item.userData.queue as Queue
      }
      let nearest: Queue | null = null
      let closest = 18
      for (const seat of seats) {
        if (!seat.figure?.root.visible) continue
        const head = seat.head
        if (!head) continue
        head.getWorldPosition(screenHead)
        screenHead.y += 0.075
        screenHead.project(camera)
        if (screenHead.z < -1 || screenHead.z > 1) continue
        const px = rect.left + ((screenHead.x + 1) * rect.width) / 2
        const py = rect.top + ((1 - screenHead.y) * rect.height) / 2
        const distance = Math.hypot(px - x, py - y)
        if (distance < closest) {
          nearest = seat.queue
          closest = distance
        }
      }
      if (nearest) return nearest

      const instrumentTargets: T.Object3D[] = [
        installations.mutationHitMesh,
        installations.analysisTableHitMesh,
        installations.supercomputerHitMesh,
        installations.localRoomHitMesh,
        installations.archiveHitMesh,
        installations.oscilloscopeHitMesh,
        installations.curvedWallHitMesh,
        installations.knownHitMesh,
        installations.portsHitMesh,
        ...installations.boardHits,
        ...(brain ? [brain.hitMesh] : []),
      ]
      const instHit = ray.intersectObjects(instrumentTargets, false).find(nearestDepthOk)
      if (instHit?.object === installations.mutationHitMesh) return 'mutacion'
      if (instHit?.object === installations.analysisTableHitMesh) return 'mesa-holografica'
      if (instHit?.object === installations.supercomputerHitMesh) return 'supercomputador'
      if (instHit?.object === installations.localRoomHitMesh) return 'local'
      if (instHit?.object === installations.archiveHitMesh) return 'archivo'
      if (instHit?.object === installations.oscilloscopeHitMesh) return 'osciloscopio'
      if (instHit?.object === installations.curvedWallHitMesh) return 'muro-curvo'
      if (instHit?.object === installations.knownHitMesh) return 'memory'
      if (instHit?.object === installations.portsHitMesh) return 'connections'
      if (instHit && installations.boardHits.includes(instHit.object as T.Mesh)) return (['osciloscopio', 'cerebro', 'review'] as const)[installations.boardHits.indexOf(instHit.object as T.Mesh)]
      if (brain && instHit?.object === brain.hitMesh) return 'cerebro'
      return null
    },
    item => {
      if (item === 'review') callbacks.onReview()
      else if (item === 'tray') callbacks.onTray()
      else if (item === 'whiteboard') callbacks.onWhiteboard(picked.part, picked.x, picked.y)
      else if (item === 'memory' || item === 'connections') callbacks.onTeam?.(item)
      else if (isLabInstrumentId(item)) callbacks.onInstrument?.(item)
      else callbacks.onCharacter(item)
    },
    queue => {
      const seat = seats.find(seat => seat.queue === queue)
      const figure = seat?.figure
      if (!figure?.root.visible) return null
      const head = seat?.head
      if (!head) return null
      callbacks.onFocused()
      return {
        head: head.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, 0.082, 0)),
        yaw: figure.root.rotation.y,
      }
    },
    markDirty,
    (item, x, y) => {
      const rect = host.getBoundingClientRect()
      callbacks.onHover?.(item, x - rect.left, y - rect.top)
    },
  )

  function resize() {
    const w = host.clientWidth
    const h = host.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    postfx.resize(w, h)
    view.resize(w, h)
    frozenDirty = true
    scheduleFrame()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()

  let lastReduced = reduced.matches

  const stopUnfreezeWatch = () => {
    if (unfreezeTimer) {
      window.clearInterval(unfreezeTimer)
      unfreezeTimer = 0
    }
  }

  const startUnfreezeWatch = () => {
    if (unfreezeTimer || disposed) return
    unfreezeTimer = window.setInterval(() => {
      if (disposed) {
        stopUnfreezeWatch()
        return
      }
      if (!reduced.matches) {
        stopUnfreezeWatch()
        onReducedChange()
      }
    }, 120)
  }

  const onReducedChange = () => {
    const frozen = reduced.matches
    if (frozen) {
      for (const seat of seats) {
        if (seat.walk) {
          seat.position.copy(vector(seatPoint(seat.queue, seat.destination, latestState.handoffPair ?? null)))
          seat.walk = null
        }
      }
      startUnfreezeWatch()
    } else {
      stopUnfreezeWatch()
      last = performance.now()
    }
    if (frozen !== lastReduced) {
      lastReduced = frozen
      callbacks.onReduced?.(frozen)
    }
    renderer.shadowMap.needsUpdate = true
    frozenDirty = true
    scheduleFrame()
  }
  reduced.addEventListener('change', onReducedChange)

  // Pause rendering completely when page/window is hidden (zero wasted GPU cycles!)
  const onVisibilityChange = () => {
    const nextPaused = document.visibilityState === 'hidden'
    if (nextPaused === paused) return
    paused = nextPaused
    host.dataset.paused = paused ? 'true' : 'false'
    if (paused) {
      if (rafId) {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
      if (softwareTimer) {
        window.clearTimeout(softwareTimer)
        softwareTimer = 0
      }
    } else {
      last = performance.now()
      sample = last
      frames = 0
      qualityCtrl.resetWarmup(last)
      frozenDirty = true
      scheduleFrame()
    }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange)
  }

  function manageLabLife(now: number) {
    if (reduced.matches || latestState.simVista === 'balcon' || latestState.simVista === 'archivo' || latestState.simVista === 'interaccion') return

    // 1. Finish completed station inspections, balcony breaks, and brief chats
    for (const seat of seats) {
      if (!canRoam(seat.signal.pose) || !isLifeDest(seat.destination) || seat.walk) continue
      if (!seat.restUntil) {
        const dwell = isBalconyDest(seat.destination)
          ? 14000 + (seat.shadowIndex % 3) * 2000
          : isChatDest(seat.destination)
            ? 9000 + (seat.shadowIndex % 2) * 2000
            : 9500 + (seat.shadowIndex % 3) * 1800
        seat.restUntil = now + dwell
      }
      if (now >= seat.restUntil) {
        seat.restUntil = 0
        seat.lifeStep++
        seat.nextOut = now + 4800 + (seat.shadowIndex * 1200) % 4200
        go(seat, seat.signal.pose)
      }
    }

    // 2. Start staggered machine rounds, balcony breaks, and brief social chats for idle or waiting-review agents
    const occupiedDests = new Set<Destination>(seats.map(s => s.destination))
    const balconyCount = () => seats.filter(s => isBalconyDest(s.destination) || s.position.x > eastWall).length

    for (const seat of seats) {
      if (!canRoam(seat.signal.pose) || (seat.destination !== 'idle' && seat.destination !== 'attention') || seat.walk) continue
      if (now < seat.nextOut) continue

      // Occasional balcony break (max 2 visitors, agents only)
      if (seat.queue !== 'person' && seat.lifeStep % 4 === 2 && balconyCount() < 2) {
        const spot: Destination | null = !occupiedDests.has('balcony_seat')
          ? 'balcony_seat'
          : !occupiedDests.has('balcony_seat2')
            ? 'balcony_seat2'
            : !occupiedDests.has('balcony_rail')
              ? 'balcony_rail'
              : null
        if (spot) {
          occupiedDests.add(spot)
          seat.restUntil = 0
          go(seat, spot)
          continue
        }
      }

      // Occasional 2-person hallway chat when both chat spots and a peer are free
      if (seat.queue !== 'person' && seat.lifeStep % 5 === 3 && !occupiedDests.has('chat_a') && !occupiedDests.has('chat_b')) {
        const peer = seats.find(
          other =>
            other !== seat &&
            other.queue !== 'person' &&
            canRoam(other.signal.pose) &&
            (other.destination === 'idle' || other.destination === 'attention') &&
            !other.walk,
        )
        if (peer) {
          occupiedDests.add('chat_a')
          occupiedDests.add('chat_b')
          seat.restUntil = 0
          peer.restUntil = 0
          go(seat, 'chat_a')
          go(peer, 'chat_b')
          continue
        }
      }

      // Routine inspection round at one of the agent's specialty machines
      const prefs = SPECIALTY_MACHINES[seat.queue]
      let targetMachine: MachineSpotId | null = null
      for (let i = 0; i < prefs.length; i++) {
        const candidate = prefs[(seat.lifeStep + i) % prefs.length]
        if (!occupiedDests.has(`machine:${candidate}`)) {
          targetMachine = candidate
          break
        }
      }
      if (targetMachine) {
        const dest: Destination = `machine:${targetMachine}`
        occupiedDests.add(dest)
        seat.restUntil = 0
        go(seat, dest)
      } else {
        seat.nextOut = now + 3500
      }
    }
  }

  function applyClip(seat: Seat, figure: Figure, animMs: number, dt: number) {
    const moving = seat.walk !== null
    const seated =
      !moving &&
      (seat.destination === 'working' ||
        seat.destination === 'sleep' ||
        seat.destination === 'balcony_seat' ||
        seat.destination === 'balcony_seat2')
    const clip = moving ? 'Walk_Loop' : seated ? 'Sitting_Idle_Loop' : 'Idle_Loop'
    const handoff = latestState.handoffPair ?? null
    const inHandoff = !moving && seat.destination === 'handoff' && handoff !== null
    const poseKey = `${clip}|${seat.destination}|${seat.signal.pose}|${inHandoff ? `${handoff.from}->${handoff.to}` : ''}`

    if (reduced.matches) {
      if (seat.frozenPoseKey === poseKey) {
        return inHandoff
      }
      seat.frozenPoseKey = poseKey
      if (seat.hasClipPose) figure.restoreClipPose()
      if (figure.active !== clip) {
        figure.actions[figure.active]?.stop()
        const after = figure.actions[clip]
        after.setEffectiveWeight(1).reset().play()
        if (clip === 'Idle_Loop') {
          const index = queues.indexOf(seat.queue)
          after.time = (index * 0.61) % after.getClip().duration
        }
        figure.active = clip
      }
      figure.animationMixer.update(0.0001)
      figure.captureClipPose()
      seat.hasClipPose = true
    } else {
      seat.frozenPoseKey = ''
      if (seat.hasClipPose) figure.restoreClipPose()
      if (figure.active !== clip) {
        const before = figure.actions[figure.active]
        const after = figure.actions[clip]
        after.setEffectiveWeight(1).reset().play()
        if (clip === 'Idle_Loop') {
          const index = queues.indexOf(seat.queue)
          after.time = (index * 0.61) % after.getClip().duration
          after.setEffectiveTimeScale(0.88 + index * 0.035)
        }
        if (seat.destination === 'working') before?.stop()
        else if (before) {
          before.fadeOut(0.17)
          after.fadeIn(0.17)
        }
        figure.active = clip
      }
      figure.animationMixer.update(dt)
      figure.captureClipPose()
      seat.hasClipPose = true
    }

    if (clip === 'Idle_Loop') {
      easeIdle(figure.model, seat.queue, animMs, !reduced.matches)
      if (seat.destination === 'balcony_rail') poseBalcony(figure.model, animMs, !reduced.matches)
      else if (seat.destination === 'attention') poseAttention(figure.model, animMs, !reduced.matches)
      else if (isMachineDest(seat.destination) || seat.destination === 'archive') {
        poseInspect(figure.model, animMs, !reduced.matches, seat.shadowIndex)
      } else if (isChatDest(seat.destination)) {
        poseChat(figure.model, animMs, !reduced.matches, seat.shadowIndex)
      }
    }

    const head = figure.model.getObjectByName('Head')
    if (head && !moving) {
      if (seat.destination === 'sleep') head.rotateX(-0.46)
      else if (seat.queue === 'person') {
        const attention = seats.find(other => other.queue !== 'person' && other.signal.pose === 'attention')
        if (attention) head.rotateY(attention.position.x > seat.position.x ? 0.32 : -0.32)
      } else if (seat.destination === 'balcony_rail') {
        head.rotateX(-0.10)
      } else if (seat.destination === 'balcony_seat') {
        head.rotateY(0.18)
      } else if (seat.destination === 'archive') {
        head.rotateX(-0.18)
      }
    }

    if (seated && seat.destination === 'working') {
      typeAtDesk(figure.model, seat.queue, animMs, !reduced.matches)
    }

    if (inHandoff) {
      const role = seat.queue === handoff.from ? 'giver' : 'receiver'
      performHandoff(figure.root, figure.model, role, animMs, !reduced.matches)
      figure.handoffProp.visible = role === 'giver'
    } else {
      figure.handoffProp.visible = false
    }

    const phaseR = routinePhase(
      seat.routine,
      seat.queue,
      !moving && !reduced.matches && !inHandoff && seat.destination === 'idle' && seat.signal.pose === 'idle',
      animMs,
    )
    if (phaseR !== null) performRoutine(figure.root, figure.model, seat.queue, phaseR)

    figure.carry.visible =
      (!moving && (seat.destination === 'research' || seat.destination === 'archive' || isMachineDest(seat.destination))) ||
      (phaseR !== null && seat.queue !== 'codex' && (seat.queue !== 'claude' || phaseR > 0.42))
    figure.instrument.visible = phaseR !== null
    return phaseR !== null || inHandoff
  }

  let last = performance.now()
  let sample = last
  let frames = 0
  let lastMeasuredFps = 0
  const timings = measureFrames()
  const gl = renderer.getContext()
  const gpuTimings = 'beginQuery' in gl ? measureGpu(gl, timings.addGpu) : null
  let measuring = false
  let animElapsed = 0
  /** The clock of the machines: full speed while something is really being done, almost still when nothing is. */
  let workElapsed = 0, workRate = .25
  let shadowTick = 0

  scheduleFrame = () => {
    if (disposed || paused || rafId !== 0) return
    if (softwareTimer) {
      window.clearTimeout(softwareTimer)
      softwareTimer = 0
    }
    rafId = requestAnimationFrame(render)
  }

  function render(now: number) {
    rafId = 0
    if (disposed || paused) return
    const cpuStart = measuring ? performance.now() : 0
    const interval = now - last
    const dt = Math.min(Math.max(0, interval / 1000), 0.2)
    last = now
    const frozen = reduced.matches
    if (frozen !== lastReduced) {
      lastReduced = frozen
      callbacks.onReduced?.(frozen)
      if (frozen) {
        frozenDirty = true
        startUnfreezeWatch()
      } else {
        stopUnfreezeWatch()
      }
    }
    if (frozen && !frozenDirty) {
      startUnfreezeWatch()
      return
    }
    if (!frozen) {
      animElapsed += dt
      const busy = (latestState.runningTaskIds?.size ?? 0) > 0 || (latestState.runs?.length ?? 0) > 0 || latestState.simVista != null
      workRate += ((busy ? 1 : .25) - workRate) * Math.min(1, dt * .8)
      workElapsed += dt * workRate
    }
    const animMs = animElapsed * 1000

    if (now >= checkTimeAt) {
      checkTimeAt = now + 5000
      syncPhase(phaseOverride ?? phaseNow())
    }

    rendering = true
    try {
      view.step(dt)
    } finally {
      rendering = false
    }
    manageLabLife(animMs)

    let doorOpening = false
    const routines: Queue[] = []
    const handoff = latestState.handoffPair ?? null

    for (const seat of seats) {
      if (seat.walk && frozen) {
        seat.position.copy(vector(seatPoint(seat.queue, seat.destination, handoff)))
        seat.walk = null
      }
      if (seat.walk) {
        const walk = seat.walk
        // Gentle yield if another visible agent is immediately ahead on our path (e.g. doorway)
        let speedScale = 1
        for (const other of seats) {
          if (other === seat || !other.figure?.root.visible) continue
          const dx = other.position.x - seat.position.x
          const dz = other.position.z - seat.position.z
          const d2 = dx * dx + dz * dz
          if (d2 < 0.34 && d2 > 1e-4) {
            const ahead = dx * seat.tangent.x + dz * seat.tangent.z
            if (ahead > 0.12 && (other.walk === null || seat.shadowIndex > other.shadowIndex)) {
              speedScale = 0.25
              break
            }
          }
        }
        walk.elapsed = Math.min(walk.duration, walk.elapsed + dt * speedScale)
        const t = walk.elapsed / walk.duration
        const progress = t * t * (3 - 2 * t)
        const sample = samplePolyline(walk.path, progress)
        seat.position.set(sample.x, sample.y, sample.z)
        seat.tangent.set(sample.tx, 0, sample.tz)
        if (t === 1) seat.walk = null
      }
      const figure = seat.figure
      if (figure) {
        const visible = seat.destination !== 'absent'
        figure.root.visible = visible
        if (visible) {
          figure.root.position.copy(seat.position)
          const handoffAngle =
            seat.destination === 'handoff' && handoff
              ? Math.atan2(HANDOFF_CENTER.x - seat.position.x, HANDOFF_CENTER.z - seat.position.z)
              : 0
          const researchAngle =
            seat.destination === 'research'
              ? Math.atan2(RESEARCH_CENTER.x - seat.position.x, RESEARCH_CENTER.z - seat.position.z)
              : Math.PI
          const angle = seat.walk
            ? Math.atan2(seat.tangent.x, seat.tangent.z)
            : seat.destination === 'handoff'
              ? handoffAngle
              : seat.destination === 'meeting'
                ? Math.atan2(HANDOFF_CENTER.x - seat.position.x, HANDOFF_CENTER.z - seat.position.z)
                : seat.destination === 'research'
                  ? researchAngle
                  : seat.destination === 'archive'
                    ? MACHINE_SPOTS.archive.yaw
                    : isMachineDest(seat.destination)
                      ? MACHINE_SPOTS[machineIdOf(seat.destination)].yaw
                      : seat.destination === 'chat_a'
                        ? CHAT_PAIR_SPOTS[0].yaw
                        : seat.destination === 'chat_b'
                          ? CHAT_PAIR_SPOTS[1].yaw
                          : seat.destination === 'balcony_seat'
                            ? 1.12
                            : seat.destination === 'balcony_seat2'
                              ? 2.48
                              : seat.destination === 'balcony_rail'
                                ? Math.PI / 2 - 0.18
                                : seat.destination === 'working'
                                  ? cast[seat.queue].side > 0
                                    ? Math.PI
                                    : 0
                                  : seat.destination === 'attention'
                                    ? Math.atan2(cast.person.desk[0] - seat.position.x, cast.person.desk[1] - seat.position.z)
                                    : cast[seat.queue].side > 0
                                      ? -2.35
                                      : 0.58
          const delta = T.MathUtils.euclideanModulo(angle - figure.root.rotation.y + Math.PI, 2 * Math.PI) - Math.PI
          figure.root.rotation.y += delta * (frozen || seat.destination === 'working' ? 1 : 1 - Math.exp(-8 * dt))
          if (applyClip(seat, figure, animMs, dt)) routines.push(seat.queue)
        } else {
          routinePhase(seat.routine, seat.queue, false, animMs)
        }
        if (visible) {
          shadowMatrix.makeScale(0.9, 1, 0.67)
          shadowMatrix.setPosition(seat.position.x + 0.06, 0.012, seat.position.z + 0.08)
          shadowInst.setMatrixAt(seat.shadowIndex, shadowMatrix)
        } else {
          shadowInst.setMatrixAt(seat.shadowIndex, hiddenShadowMatrix)
        }
      }
      seat.tool.visible =
        seat.destination !== 'research' &&
        seat.destination !== 'archive' &&
        !isLifeDest(seat.destination) &&
        !routines.includes(seat.queue)
      if (Math.abs(seat.position.x - eastWall) < 1.85 && seat.position.z > -1.35 && seat.position.z < 0.85) {
        doorOpening = true
      }
    }

    const currentVisitor = seats.find(seat => seat.position.x > eastWall && seat.signal.pose !== 'absent')?.queue ?? ''
    if (host.dataset.balcony !== currentVisitor) host.dataset.balcony = currentVisitor
    door.position.z = T.MathUtils.lerp(door.position.z, doorOpening ? -1.55 : 0, frozen ? 1 : Math.min(1, dt * 7))
    const routineKeys = routines.join(',')
    if (host.dataset.routines !== routineKeys) host.dataset.routines = routineKeys
    const meetingKeys = seats
      .filter(seat => (seat.destination === 'meeting' || seat.destination === 'handoff') && !seat.walk)
      .map(seat => seat.queue)
      .join(',')
    if (host.dataset.meeting !== meetingKeys) host.dataset.meeting = meetingKeys

    // Single shared Amber PointLight positioned strictly on active 'attention' researcher or Sala Local tower
    const attention =
      seats.find(seat => seat.queue !== 'person' && seat.signal.pose === 'attention') ??
      seats.find(seat => seat.signal.pose === 'attention')
    if (attention) {
      room.setAttentionPos(attention.position)
    } else {
      const localNeedsIdx = (latestState.localServers ?? []).findIndex(s => s.needsYou)
      if (localNeedsIdx >= 0) {
        room.setAttentionPos(localAttentionVec.set(localAnchor[0] + (Math.min(localNeedsIdx, 2) - 1) * 0.74, 0, localAnchor[2]))
      } else {
        room.setAttentionPos(null)
      }
    }

    if (attention) {
      catTarget.copy(attention.position).add(new T.Vector3(0.28, 0.022, cast[attention.queue].side * 0.32))
    }
    const catState = cat.update(animMs, dt, attention ? catTarget : null, pending, !frozen)
    shadowInst.instanceMatrix.needsUpdate = true
    if (host.dataset.cat !== catState) host.dataset.cat = catState

    const novaSeat = seats.find(s => s.queue === 'opencode')
    const novaInArchive =
      (novaSeat?.destination === 'archive' || novaSeat?.destination === 'machine:archive') && !novaSeat.walk

    city.update(animElapsed, phase, frozen, {
      rainScale: activeProfile.rainScale,
      forceRain: Boolean(latestState.rainEnabled || latestState.simVista === 'balcon'),
    })
    brain?.update(animElapsed, frozen)
    reflections?.update(animElapsed, frozen)
    const holograms = cards?.tick(animElapsed, frozen)
    if (holograms) {
      const active = `${holograms.count}/${holograms.folding}`
      if (host.dataset.holograms !== active) host.dataset.holograms = active
    }
    installations.update({
      elapsed: workElapsed,
      phase,
      reducedMotion: frozen,
      quality: activeProfile,
      tasks: latestState.tasks ?? [],
      agents: latestState.agents ?? [],
      runningIds: latestState.runningTaskIds ?? emptyTaskIds,
      live: latestState.publicView ? undefined : latestState.live,
      known: latestState.known,
      ports: latestState.ports,
      hidePorts: latestState.publicView === true,
      screenDetail: camera.position.distanceToSquared(room.tvAnchor.position) < 13.2 ** 2,
      events: latestState.activityEvents ?? [],
      week: latestState.week ?? null,
      stalledIds: latestState.stalledIds ?? emptyTaskIds,
      lab: latestState.lab ?? null,
      poses: posesByQueue,
      tv: {
        review: latestState.review,
        pending: latestState.pending,
        running: latestState.running,
        lastEvent: latestState.lastEvent,
        events: latestState.activityEvents ?? [],
        lab: latestState.lab ?? null,
      },
      runs: latestState.runs ?? [],
      draftPlan: latestState.draftPlan ?? null,
      finished: latestState.finished ?? [],
      examples: latestState.publicView !== true && latestState.simVista == null,
      deliveryCount: latestState.deliveryCount ?? 0,
      localServers: latestState.localServers ?? [],
      novaInArchive,
      traceCount: latestState.offline ? null : latestState.traceCount ?? null,
      inbox: latestState.inbox ?? [],
      openDelivery: latestState.openDelivery ?? null,
      overview: latestState.offline ? null : latestState.overview ?? null,
      simVista: latestState.simVista ?? null,
    })

    const showLabels = latestState.showLabels !== false
    const labelMap = callbacks.labelNodes()
    const brainInView = Boolean(brain && showLabels)
    let brainHalfWidth = 0, brainHalfHeight = 0
    if (brainInView) {
      const depth = -projectedBrain.copy(brainAnchor).applyMatrix4(camera.matrixWorldInverse).z
      if (depth > .1) {
        projectedBrain.copy(brainAnchor).project(camera)
        brainHalfWidth = camera.projectionMatrix.elements[0] * .68 / depth
        brainHalfHeight = camera.projectionMatrix.elements[5] * .54 / depth
      }
    }
    occupiedLabels.length = 0
    const xUnit = 2 / Math.max(1, host.clientWidth)
    const yUnit = 2 / Math.max(1, host.clientHeight)
    for (const seat of seats) {
      const el = labelMap[seat.queue]
      if (!el) continue
      if (!showLabels || !seat.figure?.root.visible) {
        if (el.dataset.visible !== 'false') el.dataset.visible = 'false'
        continue
      }
      if (seat.head) seat.head.getWorldPosition(labelProjection)
      else labelProjection.copy(seat.position).add(labelOffset)
      labelProjection.y += .26
      labelProjection.project(camera)
      const detail = view.detailedLabel(seat.queue)
      const width = detail ? 99 : Math.max(58, 23 + cast[seat.queue].name.length * 7)
      const halfWidth = width * xUnit / 2
      const height = (detail ? 54 : 25) * yUnit
      const x = labelProjection.x
      const y = labelProjection.y
      const placed = labelSlots.find(([slotX, slotY]) => {
        const cx = x + slotX * halfWidth * 1.15
        const bottom = y + slotY * 30 * yUnit
        if (Math.abs(cx) + halfWidth > .96 || bottom < -.91 || bottom + height > .96) return false
        if (brainHalfWidth > 0 && Math.abs(cx - projectedBrain.x) < brainHalfWidth + halfWidth &&
            bottom < projectedBrain.y + brainHalfHeight && bottom + height > projectedBrain.y - brainHalfHeight) return false
        return !occupiedLabels.some(label => Math.abs(cx - label.x) < halfWidth + label.halfWidth &&
          bottom < label.y + label.height && bottom + height > label.y)
      })
      if (placed === undefined || Math.abs(labelProjection.z) > 1) {
        if (el.dataset.visible !== 'false') el.dataset.visible = 'false'
        continue
      }
      labelProjection.x += placed[0] * halfWidth * 1.15
      labelProjection.y += placed[1] * 30 * yUnit
      occupiedLabels.push({ x: labelProjection.x, y: labelProjection.y, halfWidth, height })
      el.dataset.detail = detail ? 'true' : 'false'
      placeOverlay(el, labelProjection, 'visible', .96, -.92, .94)
    }

    if (!frozen && activeProfile.shadows) {
      const movingScene = doorOpening || seats.some(s => s.walk !== null) || catState === 'camina' || catState === 'pasea'
      shadowTick++
      const interval = movingScene ? activeProfile.shadowIntervalMoving : activeProfile.shadowIntervalIdle
      if (shadowTick % interval === 0) {
        renderer.shadowMap.needsUpdate = true
      }
    }

    pilot?.beginFrame()
    if (measuring && !frozen) gpuTimings?.begin()
    try {
      postfx.render(phase, animElapsed, frozen)
    } finally {
      if (measuring && !frozen) gpuTimings?.end()
    }
    callbacks.onFrame?.(renderer.domElement)
    if (frozen) {
      frozenDirty = false
      startUnfreezeWatch()
      return
    }
    if (measuring) timings.add(interval, performance.now() - cpuStart)
    frames++
    if (now - sample >= 1600) {
      lastMeasuredFps = Math.round((frames * 1000) / (now - sample))
      callbacks.onFps(lastMeasuredFps)
      if (measuring) {
        const window = timings.summarize()
        if (window) callbacks.onPerformance({
          ...window, fps: lastMeasuredFps, software: isSoftware,
          calls: renderer.info.render.calls - shadowCost.calls, triangles: renderer.info.render.triangles - shadowCost.triangles, shadowCalls: shadowCost.calls,
          pixelRatio: renderer.getPixelRatio(), pilot: pilot?.costs(),
        })
      }
      const adapting = capturePixels === null && !isSoftware && !paused && !frozen && !excluded.has('adaptacion')
      const adjusted = budget.record(lastMeasuredFps, activeProfile.level, adapting)
      if (adjusted) {
        qualityCtrl.resetWarmup(now)
        applyQualityProfile()
      } else if (qualityCtrl.recordFps(lastMeasuredFps, now, { paused, reducedMotion: frozen })) {
        budget.reset()
        applyQualityProfile()
      }
      ;(window as unknown as Record<string, unknown>).__caosPerf = {
        fps: lastMeasuredFps,
        quality: qualityCtrl.status(),
        drawCalls: renderer.info.render.calls - shadowCost.calls,
        shadowCalls: shadowCost.calls,
        triangles: renderer.info.render.triangles - shadowCost.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        pixelRatio: renderer.getPixelRatio(),
        paused,
      }
      sample = now
      frames = 0
    }
    if (isSoftware) {
      if (softwareTimer) window.clearTimeout(softwareTimer)
      softwareTimer = window.setTimeout(() => {
        softwareTimer = 0
        scheduleFrame()
      }, 220)
    } else {
      scheduleFrame()
    }
  }

  if (reduced.matches) startUnfreezeWatch()
  scheduleFrame()

  return {
    update,
    overview: view.overview,
    focus: view.focus,
    startTour(onEnd?: () => void) {
      view.startTour(onEnd)
      frozenDirty = true
      scheduleFrame()
    },
    stopTour: view.stopTour,
    /** Output height in pixels while saving; null goes back to the quality profile. */
    setCapture(pixels: number | null) {
      capturePixels = pixels
      applyQualityProfile()
    },
    redraw() {
      frozenDirty = true
      scheduleFrame()
    },
    setInset(pixels: number) {
      view.setInset(pixels)
      frozenDirty = true
      scheduleFrame()
    },
    focusPreset(vista: CameraPreset, instant = false) {
      view.focusPreset(vista, instant)
      frozenDirty = true
      scheduleFrame()
    },
    setMeasuring(enabled: boolean) {
      measuring = enabled
      gpuTimings?.reset()
      timings.reset()
      callbacks.onPerformance(null)
    },
    setQuality(level: QualityLevel) {
      gpuTimings?.reset()
      timings.reset()
      callbacks.onPerformance(null)
      qualityCtrl.setManual(level)
      budget.reset()
      applyQualityProfile()
    },
    triggerTaskCreated(queue: string) {
      installations.triggerTaskCreated(queue)
      frozenDirty = true
      scheduleFrame()
    },
    triggerChangeLanded() {
      installations.triggerChangeLanded()
      frozenDirty = true
      scheduleFrame()
    },
    setReducedMotion(next: boolean) {
      if (next !== lastReduced || (next && frozenDirty)) {
        onReducedChange()
      }
    },
    dispose() {
      disposed = true
      if (rafId) cancelAnimationFrame(rafId)
      if (softwareTimer) window.clearTimeout(softwareTimer)
      stopUnfreezeWatch()
      observer.disconnect()
      reduced.removeEventListener('change', onReducedChange)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange)
      }
      view.dispose()
      gpuTimings?.reset()
      installations.dispose()
      zones?.dispose()
      brain?.dispose()
      reflections?.dispose()
      cards?.dispose()
      cat.dispose()
      city.dispose()
      pilot?.dispose()
      room.dispose()
      shadowInst.dispose()
      shadowGeo.dispose()
      shadowMat.dispose()
      props.traverse(obj => {
        if (!(obj instanceof T.InstancedMesh)) return
        obj.dispose()
        if (obj.name === 'caos-desk-leds' && obj.material instanceof T.Material) obj.material.dispose()
      })
      for (const seat of seats) seat.figure?.animationMixer.stopAllAction()
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost)
      postfx.dispose()
      disposeScene()
      renderer.dispose()
      glowMap.dispose()
      renderer.domElement.remove()
    },
  }
}
