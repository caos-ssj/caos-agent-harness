import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  setBackendConnection,
  watchEvents,
  type ActivityEvent,
  type LiveState,
  type Toolbelt, type ProjectNotes, type ToolInfo,
  type OfficeLab,
  type OfficeOrchestration,
  type OrchestrationPlan,
  type ProvidersResponse,
  type RunOverview,
  type StateResponse,
  type TaskDetail,
} from '../api'
import { isDesktop, openExternalUrl, openLab3DInBrowser, waitForDesktopBackend } from '../desktop'
import { cast, choosePose, poses, queues, type FigureState, type Pose, type Queue } from './Cast'
import { isLabInstrumentId, type CameraPreset, type LabInstrumentId, type Pick as CameraPick } from './Camera'
import { resolveLocalServers, type LocalServerState } from './localState'
import { detectHandoffPairs, participantsFor, type HandoffPair } from './Meeting'
import { localClock, phaseLabel, type DayPhase } from './Period'
import type { QualityLevel, QualityStatus } from './Quality'
import { FlatLab, type Reading } from './FlatLab'
import { canDraw, rememberView, startsFlat } from './flat'
import { createScene } from './Scene'
import { ArchiveConsole, LocalConsole, MatchConsole, TrayConsole } from './WorkConsoles'
import { AgentCard } from './AgentCard'
import { EMPTY_PLAN, PlanConsole, planProblems } from './PlanConsole'
import { useKept } from './kept'
import { PublicControls } from './PublicControls'
import { GuideTour, STOPS } from './GuideTour'
import { liveLine } from './LiveWork'
import { MemoryConsole } from './MemoryConsole'
import { AgentsConsole, ConnectionsConsole, portsOf, ExpertsConsole } from './TeamConsole'
import { publicEvents, publicRuns, publicTasks } from './publicView'
import { createRecorder, FORMATS, type Format } from './Recorder'
import { SettingsMenu, type Ambience } from './SettingsMenu'
import { delegationHistory, stalledTasks } from './labData'
import type { OpenDelivery } from './LivingOffice'
import { BrainConsole, EquipmentBar, GroupTabs, MutationConsole, TimelineConsole } from './InstrumentConsole'
import { PartActions, type PartHandlers } from './RouteView'
import { StalledList } from './Stalled'
import { TaskPanel } from './TaskPanel'
import { chime } from './Sound'
import { routeOf } from './route'
import { CommandBar, type Ask } from './CommandBar'
import { TOOL, isTeam, type TeamId, groupOf, zoneOf, type ToolId } from './names'
import { LockConsole } from './LockConsole'
import { Guide, Keys } from './Panel'
import { TrustConsole } from './TrustConsole'
import type { FramePerformance } from './Performance'
import { activeSeats, api, extraAgents, seatOptions, simulateSeats, toAgent } from './seats'
import './spike.css'
import './panel.css'

export { choosePose } from './Cast'

/** Sources that watch the agents' terminals; with one of them, no signal really means nobody is there. */
const MONITORS = new Set(['Herdr', 'agent-board'])

type Panel = 'agent' | 'trace' | 'review' | 'tray' | 'whiteboard' | 'instrument' | 'stalled' | 'team'

const INSTRUMENT_PRESET_MAP: Record<LabInstrumentId, CameraPreset> = {
  mutacion: 'mutacion',
  'mesa-holografica': 'mesa-holografica',
  supercomputador: 'supercomputador',
  local: 'local',
  archivo: 'archivo',
  osciloscopio: 'osciloscopio',
  'muro-curvo': 'muro-curvo',
  cerebro: 'cerebro',
}

const TEAM_PRESET: Record<TeamId, CameraPreset> = { agents: 'cerebro', experts: 'cerebro', memory: 'memoria', connections: 'conexiones' }
const ZONE_COLOR: Record<string, string> = { test: '#6EE7B7', run: '#5CE1E6', review: '#A78BFA', team: '#F0A9C0' }

function chipFor(item: Exclude<CameraPick, null>) {
  if (isLabInstrumentId(item) || item === 'review' || item === 'tray' || item === 'whiteboard' || item === 'memory' || item === 'connections') {
    const tool: ToolId = item === 'review' ? 'tray' : item
    return { ...TOOL[tool], color: ZONE_COLOR[zoneOf(tool) ?? ''] ?? '#5CE1E6', action: 'Click to open' }
  }
  return { name: cast[item].name, use: cast[item].role, color: cast[item].accent, action: 'Click: card · double click: focus' }
}

/** Keeps the chip beside the pointer and inside the stage. */
function placeChip(el: HTMLElement, x: number, y: number) {
  const stage = el.parentElement
  const maxX = (stage?.clientWidth ?? 0) - el.offsetWidth - 8
  const maxY = (stage?.clientHeight ?? 0) - el.offsetHeight - 8
  el.style.transform = `translate(${Math.max(8, Math.min(x + 16, maxX))}px, ${Math.max(8, Math.min(y + 18, maxY))}px)`
}

type Presence = Awaited<ReturnType<typeof api.getOfficePresence>>

export interface SpikeProps {
  onSwitchTo2D?: () => void
  embedded?: boolean
}

const VALID_VISTAS = new Set<CameraPreset>([
  'live', 'noche', 'dia', 'amanecer', 'atardecer', 'laboratorio', 'planta', 'cerebro', 'racks', 'ciudad', 'balcon', 'bandeja', 'pizarra',
  'archivo', 'local', 'efecto-encargo', 'efecto-aterrizaje', 'tuberia', 'mutacion', 'interaccion', 'rotulo',
  'mesa-holografica', 'supercomputador', 'osciloscopio', 'muro-curvo', 'memoria', 'conexiones',
])

const SIM_ROSTER: Record<Queue, Pose> = {
  claude: 'working',
  opencode: 'research',
  pickle: 'working',
  agy: 'attention',
  haiku: 'working',
  codex: 'idle',
  person: 'working',
}

const SIM_EVENTS: ActivityEvent[] = [
  { ts: 1763596800, kind: 'delegated', task_id: 101, text: 'Validate router and pipeline mutations', agent: 'pickle', note: 'sim' },
  { ts: 1763596860, kind: 'done', task_id: 102, text: 'Land gate verified with no regressions', agent: 'claude', note: 'sim' },
  { ts: 1763596920, kind: 'returned', task_id: 103, text: 'Cross-review synthesis ready', agent: 'haiku', note: 'sim' },
]

const SIM_DRAFT_PLAN: OrchestrationPlan = {
  goal: 'Polish the 3D lab and verify the 60 fps gate',
  orchestrator: 'claude',
  pool: ['claude', 'opencode', 'pickle', 'haiku'],
  scout: 'opencode',
  summary: 'Coordination plan, editable on the plan board',
  recommended_orchestrator: 'claude',
  source: 'edited',
  note: '',
  subtasks: [
    {
      id: 'sub-1',
      title: 'Explore recent traces in the archive',
      agent: 'opencode',
      mode: 'readonly',
      skill: null,
      depends_on: [],
      task: 'Review transition history and bottlenecks in the lab',
      criteria: 'Short summary with verifiable evidence',
      scout: true,
    },
    {
      id: 'sub-2',
      title: 'Tune shading and instancing at 60 fps',
      agent: 'claude',
      mode: 'isolated',
      skill: null,
      depends_on: ['sub-1'],
      task: 'Apply adaptive quality and validate frame times',
      criteria: 'Measured >= 45 fps on the user\'s machine',
      scout: false,
    },
    {
      id: 'sub-3',
      title: 'Run the mutation chamber and E2E',
      agent: 'pickle',
      mode: 'readonly',
      skill: null,
      depends_on: ['sub-2'],
      task: 'Verify pytest, vitest and the browser with no errors',
      criteria: 'All tests green and 0 console errors',
      scout: false,
    },
  ],
}

const panelTitle: Record<Panel, string> = {
  agent: 'Agent card',
  trace: 'Task',
  review: 'To review',
  tray: TOOL.tray.name,
  whiteboard: TOOL.whiteboard.name,
  instrument: 'Machine console',
  stalled: 'Tasks with no response',
  team: 'The team',
}

function initialQueryPreset(): {
  sim: boolean
  vista: CameraPreset
  labels: boolean
  rain: boolean
  openAgent: Queue | null
  quality?: QualityLevel
  publicView: boolean
} {
  if (typeof window === 'undefined') return { sim: false, vista: 'live', labels: false, rain: false, openAgent: null, publicView: false }
  const params = new URLSearchParams(window.location.search)
  const rawVista = params.get('vista') as CameraPreset | null
  const vista: CameraPreset =
    rawVista && VALID_VISTAS.has(rawVista) ? rawVista : params.get('sim') === '1' ? 'noche' : 'live'
  const sim = params.get('sim') === '1' || (rawVista !== null && rawVista !== 'live' && VALID_VISTAS.has(rawVista))
  const labelsParam = params.get('etiquetas')
  // Default FALSE: clean holograms without floating character cards unless explicitly requested via ?etiquetas=1 or L key
  const labels = labelsParam === '1'
  const rain = params.get('lluvia') === '1' || vista === 'balcon'
  const rawAgent = params.get('ficha') as Queue | null
  const openAgent = rawAgent && Object.prototype.hasOwnProperty.call(cast, rawAgent) ? rawAgent : null
  const rawQual = params.get('calidad')
  const quality: QualityLevel | undefined =
    rawQual === 'alta' || rawQual === 'media' || rawQual === 'baja' ? rawQual : undefined
  return { sim, vista, labels, rain, openAgent, quality, publicView: params.get('public') === '1' }
}

function stateGlyph(pose: Pose, isBalcony: boolean): string {
  if (isBalcony) return '☕'
  switch (pose) {
    case 'working':
      return '▸'
    case 'research':
      return '◎'
    case 'attention':
      return '!'
    case 'sleep':
      return '☾'
    case 'idle':
      return '○'
    default:
      return '·'
  }
}

function phaseForVista(vista: CameraPreset): DayPhase {
  if (vista === 'dia') return 'día'
  if (vista === 'amanecer') return 'amanecer'
  if (vista === 'atardecer') return 'atardecer'
  return 'noche'
}

function within<T>(promise: Promise<T>, ms = 8000): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = window.setTimeout(() => reject(new Error('timeout')), ms)
    promise.then(v => { window.clearTimeout(id); resolve(v) }, e => { window.clearTimeout(id); reject(e) })
  })
}

function readBrowserSession() {
  if (isDesktop() || location.protocol !== 'http:' || location.hostname !== '127.0.0.1') return
  const hash = new URLSearchParams(location.hash.slice(1))
  const token = hash.get('sesion-laboratorio')
  if (token === null) return
  hash.delete('sesion-laboratorio')
  const url = new URL(location.href)
  url.hash = hash.toString()
  history.replaceState(history.state, '', url)
  if (/^[0-9a-f]{64}$/.test(token)) setBackendConnection('', token)
}

export default function Spike({ onSwitchTo2D, embedded = false }: SpikeProps = {}) {
  const host = useRef<HTMLDivElement>(null)
  const hoverChip = useRef<HTMLDivElement | null>(null)
  const hoverPoint = useRef({ x: 0, y: 0 })
  const labelRefs = useRef<Partial<Record<Queue, HTMLButtonElement | null>>>({})
  const scene = useRef<ReturnType<typeof createScene> | null>(null)
  const requestVersion = useRef(0)
  const readTurn = useRef(0)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [finished, setFinished] = useState<OfficeOrchestration[]>([])
  /** The part of the plan touched in the room, and where. */
  const [node, setNode] = useState<{ part: string; x: number; y: number } | null>(null)
  const [guide, setGuide] = useState(false)
  const [rail, setRail] = useKept('carril', true)
  const nodeRef = useRef(node)
  nodeRef.current = node
  const deliveredRef = useRef<Set<number> | null>(null)
  const knownTaskIdsRef = useRef<Set<number> | null>(null)
  const knownLandedTipRef = useRef<string | null | undefined>(undefined)

  const initial = useMemo(initialQueryPreset, [])
  const [simMode, setSimMode] = useState(initial.sim)
  const [simLocalMode, setSimLocalMode] = useState(false)
  const [vistaActive, setVistaActive] = useState<CameraPreset>(initial.vista)
  const [showLabels, setShowLabels] = useState(initial.labels)
  const [rainEnabled, setRainEnabled] = useState(initial.rain)
  const [qualityStatus, setQualityStatus] = useState<QualityStatus>({
    level: initial.quality ?? 'alta',
    auto: !initial.quality,
    autoDropped: false,
  })
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  )

  const [runs, setRuns] = useState<OfficeOrchestration[] | null>(null)
  const [overview, setOverview] = useState<RunOverview | null>(null)
  const [openDelivery, setOpenDelivery] = useState<OpenDelivery | null>(null)
  const [providers, setProviders] = useState<ProvidersResponse | null>(null)
  const [lab, setLab] = useState<OfficeLab | null>(null)
  const [activityEvents, setActivityEvents] = useState<ActivityEvent[]>([])
  const [week, setWeek] = useState<number[] | null>(null)
  // null = never reached. A number = the second the engine stopped answering
  const [lostAt, setLostAt] = useState<number | null>(null)
  const [everOnline, setEverOnline] = useState(false)
  const [data, setData] = useState<StateResponse | null>(null)
  const [presence, setPresence] = useState<Presence | null>(null)
  const [ambience, setAmbience] = useState<Ambience>(initial.sim ? phaseForVista(initial.vista) : 'noche')
  const [publicView, setPublicView] = useState(initial.publicView)
  const [format, setFormat] = useState<Format>('wide')
  const [touring, setTouring] = useState(false)
  const [recording, setRecording] = useState(false)
  const [captureSaid, setCaptureSaid] = useState('')
  const markRef = useRef<ReturnType<Parameters<typeof createRecorder>[0]>>({ title: 'CAOS LAB', note: '' })
  const recorder = useRef<ReturnType<typeof createRecorder> | null>(null)
  const [wide, setWide] = useState(false)
  const panelRef = useRef<HTMLElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const publicRef = useRef(publicView)
  publicRef.current = publicView
  const [hovered, setHovered] = useState<CameraPick>(null)
  const [agent, setAgent] = useState<Queue>(initial.openAgent ?? 'claude')
  const [activeInstrument, setActiveInstrument] = useState<LabInstrumentId>('mutacion')
  const [panel, setPanel] = useState<Panel | null>(() => {
    if (initial.publicView) return null
    if (initial.openAgent) return 'agent'
    if (initial.vista === 'bandeja') return 'tray'
    if (initial.vista === 'pizarra') return 'whiteboard'
    return null
  })
  const [message, setMessage] = useState('')
  const [live, setLive] = useState<LiveState | null>(null)
  const [belt, setBelt] = useState<Toolbelt | null>(null)
  const [notes, setNotes] = useState<ProjectNotes | null>(null)
  const [tools, setTools] = useState<readonly ToolInfo[]>([])
  const [teamTool, setTeamTool] = useState<TeamId>('agents')
  const [tour, setTour] = useState<{ at: number; playing: boolean; recording?: boolean } | null>(null)
  const [browserError, setBrowserError] = useState(false)
  const autoLaunchedRef = useRef(false)
  function openPanel(next: Panel, vista?: CameraPreset) {
    if (publicRef.current) return
    if (!panel && document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement
    setPanel(next)
    setMessage('')
    if (vista) scene.current?.focusPreset(vista)
  }
  function openTray(id: number | null = null) {
    if (id !== null) setSelectedTrayId(id)
    setWide(false)
    openPanel('tray', 'bandeja')
  }
  function openTool(id: ToolId) {
    if (id === 'whiteboard') openPanel('whiteboard', 'pizarra')
    else if (id === 'tray') openTray()
    else if (isTeam(id)) { setTeamTool(id); setWide(false); openPanel('team', TEAM_PRESET[id]) }
    else openInstrument(id)
  }
  function openInstrument(id: LabInstrumentId) {
    setActiveInstrument(id)
    setWide(id === 'mesa-holografica')   // two deliveries need the room; the rest reads better narrow
    openPanel('instrument', INSTRUMENT_PRESET_MAP[id])
  }
  // Closing undoes what opening did: the camera goes back and so does the keyboard focus
  function closePanel() {
    requestVersion.current++
    setPanel(null)
    setMessage('')
    setWide(false)
    scene.current?.overview()
    returnFocus.current?.focus()
    returnFocus.current = null
  }
  /** The guided tour: the camera goes to each machine and one caption says what it is. No panel is open meanwhile. */
  function goStop(at: number) {
    const id = STOPS[at].id
    if (id === 'open' || id === 'close') scene.current?.overview()
    else scene.current?.focusPreset(id === 'whiteboard' ? 'pizarra' : id === 'tray' ? 'bandeja' : isTeam(id) ? TEAM_PRESET[id] : INSTRUMENT_PRESET_MAP[id])
    setTour(prev => ({ playing: true, ...prev, at }))
  }
  function startGuide(record = false) {
    if (panel) closePanel()
    if (record) {
      recorder.current ??= createRecorder(() => markRef.current)
      try {
        scene.current?.setCapture(FORMATS[format].height)
        recorder.current.start(format)
        setRecording(true)
        setCaptureSaid('')
      } catch {
        scene.current?.setCapture(null)
        return setCaptureSaid('This browser cannot record video.')
      }
    }
    goStop(0)
  }
  function endGuide() {
    setTour(null)
    scene.current?.overview()
    if (recorder.current?.recording) endTour()
  }
  const openTrayRef = useRef(openTray)
  openTrayRef.current = openTray
  async function openBrowser() {
    setBrowserError(false)
    try {
      if (!isDesktop()) {
        await openExternalUrl(location.href)
        return
      }
      await openLab3DInBrowser(location.search)
    } catch {
      setBrowserError(true)
    }
  }
  useEffect(() => {
    if (!isDesktop() || embedded || autoLaunchedRef.current) return
    const params = new URLSearchParams(location.search)
    if (params.get('embebido') === '1' || params.get('medir') === '1') return
    autoLaunchedRef.current = true
    void openBrowser()
  }, [embedded])
  const [detail, setDetail] = useState<TaskDetail | null>(null)
  const [selectedTrayId, setSelectedTrayId] = useState<number | null>(null)

  // Editable Plan Whiteboard state
  // The sample plan exists only inside the simulation: live starts empty and keeps what you write
  const [livePlan, setLivePlan] = useKept<OrchestrationPlan>('plan', EMPTY_PLAN)
  const [simPlan, setSimPlan] = useState<OrchestrationPlan>(SIM_DRAFT_PLAN)
  const draftPlan = simMode ? simPlan : livePlan
  const setDraftPlan = simMode ? setSimPlan : setLivePlan
  const [planSaid, setPlanSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const [planBusy, setPlanBusy] = useState(false)

  // Active R&D / Experimentation Stations state (Paso 4F)
  const [mutVerifying, setMutVerifying] = useState(false)
  const [mutVerifyStamp, setMutVerifyStamp] = useState<{ ok: boolean; text: string } | null>(null)

  const [abPrompt, setAbPrompt] = useState('Analyze the bottleneck and propose a fix verifiable with tests')

  const [phase, setPhase] = useState<DayPhase>(() =>
    initial.sim ? phaseForVista(initial.vista) : localClock().phase,
  )
  const [clockLabel, setClockLabel] = useState(() => localClock().label)
  const [perfOpen, setPerfOpen] = useState(false)
  const [performanceSample, setPerformanceSample] = useState<FramePerformance | null>(null)
  const [fps, setFps] = useState<number | null>(null)
  const [renderError, setRenderError] = useState(false)
  const [flat, setFlat] = useState(() => startsFlat(location.search))
  const choseFlat = useRef(flat)
  function switchView(next: boolean) {
    choseFlat.current = next
    rememberView(next)
    const url = new URL(location.href)
    if (next) url.searchParams.set('plano', '1')
    else { url.searchParams.delete('plano'); url.searchParams.set('prueba3d', '1') }
    history.replaceState(history.state, '', url)
    setRenderError(false)
    setNode(null)
    setHovered(null)
    setFlat(next)
  }
  /** Sources that did not answer in the last reading: their consoles are not empty, they are unread. */
  const [unread, setUnread] = useState<string[]>([])
  const reload = useRef<() => unknown>(() => undefined)

  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return
    void Promise.allSettled([
      document.fonts.load('400 36px "UnifrakturMaguntia"', 'caosC'),
      document.fonts.load('400 16px "EB Garamond"', 'Oficina Laboratorio'),
      document.fonts.load('500 14px "JetBrains Mono"', '26/26 pruebas 0123456789'),
    ])
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReducedMotion(mq.matches)
    const onChange = (ev: MediaQueryListEvent) => setReducedMotion(ev.matches)
    mq.addEventListener('change', onChange)
    return () => {
      mq.removeEventListener('change', onChange)
    }
  }, [])

  useEffect(() => {
    const id = window.setInterval(() => setClockLabel(localClock().label), 15000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    if (!host.current || flat) return
    try {
      const created = createScene(host.current, {
        onContextLost: () => setRenderError(true),
        onCharacter: queue => {
          if (publicRef.current) return
          setAgent(queue)
          setPanel('agent')
          setMessage('')
        },
        onReview: () => {
          openTrayRef.current()
        },
        onTray: () => {
          openTrayRef.current()
        },
        onWhiteboard: (part, x, y) => {
          if (part) setNode({ part, x, y })
          else openPanel('whiteboard', 'pizarra')
        },
        onInstrument: inst => {
          if (publicRef.current) return
          openInstrument(inst)
        },
        onTeam: id => {
          if (publicRef.current) return
          openTool(id)
        },
        onHover: (item, x, y) => {
          if (hoverChip.current) placeChip(hoverChip.current, x, y)
          hoverPoint.current = { x, y }
          setHovered(prev => (prev === item ? prev : item))
        },
        onFps: setFps,
        onPerformance: setPerformanceSample,
        onPhase: setPhase,
        onFocused: () => undefined,
        onQuality: setQualityStatus,
        labelNodes: () => labelRefs.current,
        onReduced: setReducedMotion,
        onFrame: canvas => recorder.current?.paint(canvas),
      })
      scene.current = created
      if (initial.quality) {
        created.setQuality(initial.quality)
      }
      if (initial.vista !== 'live') {
        created.focusPreset(initial.vista, true)
      }
    } catch {
      setRenderError(true)
      setFlat(true)
    }
    return () => {
      scene.current?.dispose()
      scene.current = null
    }
  }, [initial.vista, initial.quality, flat])

  // Neither the panel nor the rail of people covers the subject: the camera recenters between the two
  useEffect(() => {
    if (tour) return scene.current?.setInset(format === 'wide' && window.innerWidth > 900 && tour.at > 0 && tour.at < STOPS.length - 1 ? -420 : 0)
    scene.current?.setInset(panel ? (panelRef.current?.offsetWidth ?? 460) + 16 - (window.innerWidth > 900 ? 160 : 0) : 0)
  }, [panel !== null, wide, tour?.at, format])

  const firstPanel = useRef(true)
  useEffect(() => {
    if (firstPanel.current) {
      firstPanel.current = false
      return
    }
    if (panel) panelRef.current?.focus({ preventScroll: true })
  }, [panel, activeInstrument])

  useEffect(() => {
    scene.current?.setReducedMotion(reducedMotion)
  }, [reducedMotion])

  useEffect(() => {
    let alive = true
    async function load() {
      const turn = ++readTurn.current
      const [board, signal, labRes, actRes, ovRes, provRes] = await Promise.allSettled([
        // An engine that holds the request open is as gone as one that refuses it
        within(api.getState()),
        within(api.getOfficePresence()),
        within(api.getOfficeLab()),
        within(api.getActivity()),
        within(api.getRunOverview()),
        within(api.getProviders()),
      ])
      // A slow reading that started before another one, or before an action, is old news
      if (!alive || turn !== readTurn.current) return
      setUnread([['presence', signal], ['reports', labRes], ['activity', actRes], ['verification', ovRes], ['models', provRes]]
        .filter(([, r]) => (r as PromiseSettledResult<unknown>).status === 'rejected').map(([name]) => name as string))
      if (board.status === 'rejected') setLostAt(prev => prev ?? Date.now() / 1000)
      if (board.status === 'fulfilled') {
        setLostAt(null)
        setEverOnline(true)
        const nextBoard = board.value
        setData(nextBoard)
        // A quiet note when something arrives, never for what was already there
        const arrived = new Set(nextBoard.tasks.filter(t => t.delivered).map(t => t.id))
        if (deliveredRef.current && [...arrived].some(id => !deliveredRef.current!.has(id))) chime('arrived')
        deliveredRef.current = arrived
        // Real event effect #1: detect newly created tasks after initial snapshot
        if (knownTaskIdsRef.current === null) {
          knownTaskIdsRef.current = new Set(nextBoard.tasks.map(t => t.id))
        } else {
          for (const task of nextBoard.tasks) {
            if (!knownTaskIdsRef.current.has(task.id)) {
              knownTaskIdsRef.current.add(task.id)
              scene.current?.triggerTaskCreated(task.queue)
            }
          }
        }
      }
      if (signal.status === 'fulfilled') setPresence(signal.value)
      if (labRes.status === 'fulfilled') setLab(labRes.value)
      if (actRes.status === 'fulfilled') { setActivityEvents(actRes.value.events ?? []); setWeek(actRes.value.week ?? null) }
      if (ovRes.status === 'fulfilled') {
        const nextOv = ovRes.value
        setOverview(nextOv)
        // Real event effect #2: detect newly landed change after initial snapshot
        const tip = nextOv.landed?.tip ?? null
        if (knownLandedTipRef.current === undefined) {
          knownLandedTipRef.current = tip
        } else if (tip && tip !== knownLandedTipRef.current) {
          knownLandedTipRef.current = tip
          scene.current?.triggerChangeLanded()
          chime('saved')
        }
      }
      if (provRes.status === 'fulfilled') setProviders(provRes.value)
    }
    async function loadMeetings() {
      const next = await api.getOfficeOrchestration().catch(() => null)
      // A failed reading keeps the plans on screen: they did not stop because of it
      if (alive && next) { setRuns(next.runs ?? []); setFinished(next.finished ?? []) }
    }

    reload.current = () => Promise.all([load(), loadMeetings()])
    let timer: number | undefined
    let meetingTimer: number | undefined
    let burst: number | undefined
    let sse: ReturnType<typeof watchEvents> = null

    readBrowserSession()
    void waitForDesktopBackend()
      .then(() => {
        if (!alive) return
        void load()
        void loadMeetings()
        sse = watchEvents(() => {
          if (!alive || burst) return
          // A burst of changes is one refresh, not one per event
          burst = window.setTimeout(() => {
            burst = undefined
            if (!alive) return
            void load()
            void loadMeetings()
          }, 250)
        }, connected => {
          if (alive && !connected) void load()
        })
        timer = window.setInterval(load, 10000)
        meetingTimer = window.setInterval(loadMeetings, 3200)
      })
      .catch(() => {
        if (!alive) return
        setLostAt(prev => prev ?? Date.now() / 1000)
        setMessage('Could not reach the local engine.')
      })
    return () => {
      alive = false
      sse?.close()
      window.clearInterval(timer)
      window.clearInterval(meetingTimer)
      window.clearTimeout(burst)
    }
  }, [])

  const realTasks = data?.tasks ?? []
  // Masked at the source: the scene and every console receive the same text, so nothing can leak through one of them
  const tasks = useMemo(() => (publicView ? publicTasks(realTasks) : realTasks), [publicView, data?.tasks])
  const shownEvents = useMemo(() => (publicView ? publicEvents(activityEvents, realTasks) : activityEvents), [publicView, activityEvents, data?.tasks])
  // The room and its consoles always read the same events
  const roomEvents = shownEvents.length > 0 || !simMode ? shownEvents : SIM_EVENTS
  const shownRuns = useMemo(() => (publicView && runs ? publicRuns(runs) : runs), [publicView, runs])
  const shownFinished = useMemo(() => (simMode ? [] : publicView ? publicRuns(finished) : finished), [simMode, publicView, finished])
  const byRunning = useMemo(() => new Set(data?.running_tasks ?? []), [data?.running_tasks])
  /** What runs: the tasks the engine reports and the subtasks of a plan in progress. One figure for the scene and every console. */
  const runningIds = useMemo(() => {
    const out = new Set(data?.running_tasks ?? [])
    for (const run of runs ?? []) for (const sub of run.subtasks) if (sub.state === 'running' && sub.task_id !== null) out.add(sub.task_id)
    return out
  }, [data?.running_tasks, runs])
  /** Waiting for an agent. What waits for a person is not in a queue. */
  const queuedCount = data ? data.summary?.runnable ?? tasks.filter(t => t.status === 'pending' && t.state !== 'person').length : 0
  const runningFor = (queue: Queue) => tasks.find(t => t.queue === queue && byRunning.has(t.id))
  const participants = participantsFor(runs ?? [])

  const reviewTasks = useMemo(
    () => tasks.filter(t => t.state === 'person' || t.state === 'to_review' || t.state === 'verify'),
    [tasks],
  )

  const offline = lostAt !== null && !simMode
  // One reason, used by every control that writes
  const writeBlock = simMode ? 'Simulated mode: nothing is sent.' : offline ? 'No connection to the engine: nothing can be sent.' : null
  /** An engine older than this page lacks things the page offers: they are switched off and said, not left to fail. */
  const engine = data?.engine ?? null
  const lacks = (feature: string) => (simMode || !data || engine?.features.includes(feature) ? null : 'This engine is older than the lab: restart it to use this.')
  const block = (feature: string) => writeBlock ?? lacks(feature)
  simulateSeats(simMode)
  const seats = activeSeats()
  const agentNames = useMemo(() => new Set((data?.agents ?? []).map(a => a.name)), [data?.agents])
  const stalled = useMemo(() => stalledTasks(data, runs ?? [], Date.now() / 1000), [data, runs])
  const stalledIds = useMemo(() => new Set(stalled.map(t => t.id)), [stalled])
  const links = useMemo(() => delegationHistory(tasks), [tasks])

  // Real local Ollama servers (dynamic family === 'local' + /api/ps + Console runs + isolated simLocalMode)
  const localServers: LocalServerState[] = useMemo(
    () => resolveLocalServers({ data, presence, providers, overview, runs, simLocalMode, stalled: stalledIds }),
    [data, presence, providers, overview, runs, simLocalMode, stalledIds],
  )

  // Without a terminal monitor nobody reports presence: an installed agent with no work is ready, not missing
  const ready = useMemo(() => {
    const out = new Set<Queue>()
    if (simMode || !data) return out
    out.add('person')
    if (!presence || MONITORS.has(presence.herdr)) return out
    for (const a of data.agents) if (a.installed && queues.includes(a.name as Queue)) out.add(a.name as Queue)
    return out
  }, [simMode, data?.agents, presence?.herdr])

  const effectivePeople = useMemo(() => {
    const map = {} as Record<Queue, FigureState>
    for (const queue of queues) {
      if (simMode) {
        let simPose: Pose = SIM_ROSTER[queue]
        if (vistaActive === 'interaccion' && queue === 'agy') simPose = 'idle'
        if (vistaActive === 'balcon' && (queue === 'codex' || queue === 'haiku')) simPose = 'idle'
        if (vistaActive === 'archivo' && queue === 'opencode') simPose = 'research'
        map[queue] = { pose: simPose, since: null }
      } else {
        const signal = presence?.queues[queue]
        // The backend calls a queue busy while it holds a claimed task, even one nobody runs
        const onlyStalled = signal?.status === 'trabajando' && signal.source === 'ejecución del harness'
          && !runningFor(queue) && stalled.some(t => (t.agent ?? t.queue) === queue)
          && !tasks.some(t => (t.agent ?? t.queue) === queue && t.status === 'sending' && !stalledIds.has(t.id))
          && !(runs ?? []).some(run => run.orchestrator === queue || run.subtasks.some(sub => sub.agent === queue && sub.state === 'running'))
        const status = onlyStalled ? (reviewTasks.some(t => t.queue === queue) ? 'te_necesita' : 'libre') : signal?.status
        // Amber is for who is stopped waiting for an answer. Deliveries to decide are counted elsewhere and stop nobody.
        const onlyDeliveries = status === 'te_necesita' && /entregas por decidir/.test(signal?.source ?? '') && !/blocked|bloque/i.test(signal?.source ?? '')
        const pose = queue === 'person' ? (tasks.some(t => t.state === 'person') ? 'attention' : choosePose(status === 'te_necesita' ? 'libre' : status, false))
          : choosePose(onlyDeliveries || onlyStalled && status === 'te_necesita' ? 'libre' : status, runningFor(queue)?.research === true)
        map[queue] = { pose: pose === 'absent' && ready.has(queue) ? 'idle' : pose, since: signal?.since ?? null }
      }
    }
    return map
  }, [presence, simMode, vistaActive, tasks, byRunning, stalled, stalledIds, runs, reviewTasks, ready])

  const activeHandoff: HandoffPair | null = useMemo(() => {
    if (simMode && vistaActive === 'interaccion') {
      return {
        from: 'claude',
        to: 'pickle',
        kind: 'delegation',
        label: 'Verification handoff',
      }
    }
    if (simMode) return null
    return detectHandoffPairs(runs ?? [], overview)[0] ?? null
  }, [simMode, vistaActive, runs, overview])

  // Real Sims-style metrics per researcher (energy = real quota signal, load = real queue count)
  const labelMetrics = useMemo(() => {
    const out = {} as Record<
      Queue,
      { energyPct: number | null; energyText: string; loadCount: number; loadPct: number }
    >
    for (const q of queues) {
      const pItem = presence?.queues[q]
      const qTasks = tasks.filter(
        t => t.queue === q && !stalledIds.has(t.id) && (t.status === 'pending' || t.status === 'sending' || byRunning.has(t.id)),
      ).length
      const loadCount = simMode && qTasks === 0 ? (q === 'claude' ? 2 : q === 'pickle' ? 1 : q === 'agy' ? 3 : 0) : qTasks
      const loadPct = Math.min(100, loadCount * 25)

      let energyPct: number | null = null
      let energyText = 'No data'
      if (pItem?.status === 'sin_cuota' || pItem?.quota_signal === 'agotada') {
        energyPct = 0
        energyText = 'Exhausted'
      } else if (pItem?.quota_signal === 'sin bloqueo detectado') {
        energyPct = 100
        energyText = 'Quota OK'
      } else if (simMode) {
        energyPct = q === 'codex' ? 100 : q === 'agy' ? 60 : 88
        energyText = 'Sim.'
      }
      out[q] = { energyPct, energyText, loadCount, loadPct }
    }
    return out
  }, [presence, tasks, byRunning, simMode])

  // What the delivery on top of the pile changed, for the office: lines added and removed of its diff
  const topId = simMode ? null : (panel === 'tray' ? selectedTrayId : null) ?? reviewTasks[0]?.id ?? null
  useEffect(() => {
    setOpenDelivery(topId === null ? null : { id: topId, added: null, removed: null })
    if (topId === null || publicView) return
    let alive = true
    api.getTaskDiff(topId).then(d => {
      if (!alive) return
      const rows = (d.diff ?? '').split('\n')
      setOpenDelivery({ id: topId, added: rows.filter(l => l.startsWith('+') && !l.startsWith('+++')).length, removed: rows.filter(l => l.startsWith('-') && !l.startsWith('---')).length })
    }, () => undefined)
    return () => { alive = false }
  }, [topId, publicView])

  const liveOf = (queue: Queue) => live?.agents[toAgent(queue)]
  const liveWords = useMemo(() => {
    const out: Record<string, string> = {}
    if (!publicView) for (const q of seats) { const line = liveLine(live?.agents[toAgent(q)]); if (line) out[q] = line }
    return out
  }, [live, publicView, seats.join()])
  const canDrawHere = useMemo(() => !flat || canDraw(), [flat])
  /** What the two machines of the team show: counts, and the names of what is plugged in. */
  const known = useMemo(() => (simMode ? { kept: 9, offered: 2 } : notes ? { kept: notes.kept.length, offered: notes.offered.length } : null), [simMode, notes])
  const ports = useMemo(() => (providers ? portsOf(providers, belt, tools) : null), [providers, belt, tools])
  useEffect(() => {
    const running = runningIds
    const phaseOverride: DayPhase | null = ambience === 'auto' ? null : ambience
    const eventsToShow = roomEvents
    const deliveryCount =
      reviewTasks.length > 0 ? reviewTasks.length : simMode && (vistaActive === 'bandeja' || vistaActive === 'noche') ? 3 : 0
    const traceCount = data ? tasks.filter(t => t.delivered).length : null   // what the archive really holds

    scene.current?.update({
      participants: simMode ? new Set<Queue>() : participants,
      orchestrationCount: runs?.length ?? (simMode ? 0 : null),
      people: effectivePeople,
      review: data?.summary?.needs_you ?? (simMode ? 1 : null),
      pending: data ? queuedCount : simMode ? 2 : null,
      running: data ? running.size : simMode ? 3 : null,
      lastEvent: presence?.transitions?.length
        ? Math.max(...presence.transitions.map(e => e.at))
        : eventsToShow[0]?.ts ?? null,
      phaseOverride,
      simVista: simMode ? vistaActive : null,
      tasks,
      runningTaskIds: running,
      activityEvents: eventsToShow,
      week: simMode && !shownEvents.length ? null : week,
      stalledIds,
      inbox: reviewTasks,
      openDelivery,
      overview,
      lab,
      handoffPair: activeHandoff,
      runs: shownRuns ?? [],
      draftPlan: draftPlan.subtasks.length && !publicView ? draftPlan : null,
      finished: shownFinished,
      deliveryCount,
      localServers,
      traceCount,
      agents: data?.agents ?? [],
      showLabels,
      publicView,
      rainEnabled,
      links,
      offline,
      live: liveWords,
      known,
      ports,
    })
  }, [
    flat,
    liveWords,
    known,
    ports,
    presence,
    data,
    runs,
    simMode,
    vistaActive,
    effectivePeople,
    participants,
    tasks,
    activityEvents,
    lab,
    activeHandoff,
    draftPlan,
    shownFinished,
    reviewTasks,
    openDelivery,
    overview,
    week,
    stalledIds,
    localServers,
    showLabels,
    rainEnabled,
    ambience,
    links,
    offline,
    publicView,
    shownEvents,
    shownRuns,
  ])

  markRef.current = {
    title: 'CAOS LAB · 3D',
    caption: tour ? { name: STOPS[tour.at].name, what: STOPS[tour.at].what, gets: STOPS[tour.at].gets, color: ZONE_COLOR[STOPS[tour.at].zone] ?? '#E4EEF7' } : undefined,
    note: simMode || simLocalMode ? (data?.tasks.length ? 'SIMULATED ACTIVITY · COUNTS OF A REAL BOARD' : 'SIMULATED DATA') : offline || !data ? 'NO LIVE DATA' : `LIVE BOARD · ${data.tasks.length} TASKS · TEXT HIDDEN`,
  }
  function enterPublic() {
    closePanel()
    setShowLabels(false)
    setPublicView(true)
    recorder.current ??= createRecorder(() => markRef.current)
    setCaptureSaid('')
  }
  function exitPublic() {
    recorder.current?.stop()
    scene.current?.stopTour()
    scene.current?.setCapture(null)
    setRecording(false)
    setTouring(false)
    setFormat('wide')
    setPublicView(false)
  }
  function endTour() {
    setTouring(false)
    if (recorder.current?.recording) {
      recorder.current.stop()
      scene.current?.setCapture(null)
      setRecording(false)
      setCaptureSaid('Video saved in your downloads.')
    }
  }
  function toggleTour() {
    if (touring) return scene.current?.stopTour()
    setTouring(true)
    scene.current?.startTour(endTour)
  }
  function toggleRecord() {
    if (recording) return scene.current?.stopTour()
    recorder.current ??= createRecorder(() => markRef.current)
    try {
      scene.current?.setCapture(FORMATS[format].height)
      recorder.current.start(format)
      setRecording(true)
      setTouring(true)
      setCaptureSaid('')
      scene.current?.startTour(endTour)
    } catch {
      scene.current?.setCapture(null)
      setCaptureSaid('This browser cannot record video.')
    }
  }
  async function takePhoto() {
    recorder.current ??= createRecorder(() => markRef.current)
    scene.current?.setCapture(FORMATS[format].height)
    const pending = recorder.current.photo(format)
    scene.current?.redraw()
    setCaptureSaid(await pending.then(name => `Saved ${name}`, () => 'The photo could not be saved.'))
    scene.current?.setCapture(null)
  }
  // A new frame shape needs its own framing
  useEffect(() => {
    if (!publicView) return
    const id = window.setTimeout(() => scene.current?.overview(), 120)
    return () => window.clearTimeout(id)
  }, [format, publicView])

  const closeRef = useRef(closePanel)
  closeRef.current = publicView ? exitPublic : closePanel
  // Keyboard shortcuts: Escape closes panel/menu, L toggles Sims labels
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (nodeRef.current) { setNode(null); return }
        closeRef.current()
        return
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) {
        return
      }
      if (event.key === 'l' || event.key === 'L') {
        setShowLabels(prev => !prev)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => { scene.current?.setMeasuring(perfOpen) }, [perfOpen])
  useEffect(() => {
    const togglePerformance = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'p' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.target instanceof HTMLElement &&
          event.target.closest('input, textarea, select, [contenteditable]')) return
      setPerfOpen(open => !open)
    }
    window.addEventListener('keydown', togglePerformance)
    return () => window.removeEventListener('keydown', togglePerformance)
  }, [])

  /** Moves the camera. It never touches the data: simulation has its own visible switch. */
  function selectCamera(vista: CameraPreset) {
    setVistaActive(vista)
    setPanel(null)
    scene.current?.focusPreset(vista)
  }

  function changeQuality(level: QualityLevel) {
    scene.current?.setQuality(level)
  }

  async function runLiveMutationVerification() {
    setMutVerifying(true)
    setMutVerifyStamp(null)
    try {
      const fresh = await api.getOfficeLab()
      setLab(fresh)
      const { caught, total } = fresh.mutation
      setMutVerifyStamp({
        ok: total > 0 && caught === total,
        text: total === 0 ? 'This project has no mutation report.' : `Report read at ${localClock().label}: ${caught} of ${total} caught.`,
      })
    } catch {
      setMutVerifyStamp({ ok: false, text: 'Could not read the report. The reading on screen may be older.' })
    } finally {
      setMutVerifying(false)
    }
  }

  // What is being done now is read often while somebody works, and not at all while nobody does
  const anyWork = !simMode && (runningIds.size > 0 || (runs ?? []).length > 0)
  useEffect(() => {
    if (!anyWork || !engine?.features.includes('live')) { setLive(null); return }
    let on = true
    const read = () => api.getLive().then(v => { if (on) setLive(v) }, () => undefined)
    void read()
    const id = window.setInterval(read, 1500)
    return () => { on = false; window.clearInterval(id) }
  }, [anyWork, engine?.started])
  // The two machines of the team read what they show when the engine answers, and again after their panel was used or a plan ended
  useEffect(() => {
    if (engine?.features.includes('toolbelt')) api.getToolbelt().then(setBelt, () => setBelt(null))
    if (engine?.features.includes('notes')) api.getNotes().then(setNotes, () => setNotes(null))
    if (engine) api.getTools().then(r => setTools(r.tools), () => setTools([]))
  }, [panel === 'team', teamTool, finished.length, engine?.started])
  const tool: ToolId | null = panel === 'instrument' ? activeInstrument : panel === 'team' ? teamTool : panel === 'whiteboard' || panel === 'tray' ? panel : null
  useEffect(() => { setGuide(false) }, [tool])
  const readings = useMemo<Partial<Record<ToolId, Reading>>>(() => {
    const say = (value: string | null, needs = false): Reading => ({ value: value ?? 'not read', needs })
    const verdicts = (lab?.trust ?? []).reduce((n, t) => n + t.decided, 0)
    const waits = data?.summary?.needs_you ?? null
    return {
      osciloscopio: say(lab ? `${verdicts} verdicts` : null), 'mesa-holografica': say(data ? 'two agents, one task' : null),
      mutacion: say(lab ? (lab.mutation.total ? `${lab.mutation.caught} of ${lab.mutation.total} faults caught` : 'no report here') : null),
      whiteboard: say(runs ? (runs.length ? 'a plan is running' : finished.length ? 'a plan waits for you' : 'no plan running') : null, finished.length > 0 && !runs?.length),
      cerebro: say(data ? `${runningIds.size} running, ${queuedCount} queued` : null),
      supercomputador: say(overview ? `${overview.waiting.length} to check, ${overview.landed.entries.length} saved` : null),
      local: say(providers ? `${(providers.ollama_hosts ?? []).filter(h => h.online).length} on` : null),
      tray: say(waits === null ? null : waits ? `${waits} waiting for you` : 'nothing waits', Boolean(waits)),
      'muro-curvo': say(`${roomEvents.length} events`), archivo: say(data ? `${tasks.filter(t => t.delivered).length} on file` : null),
      agents: say(data ? `${data.agents.filter(a => a.installed).length} installed` : null), experts: say(data ? `${data.skills.length} ready` : null),
      memory: say(known ? `${known.kept} kept, ${known.offered} proposed` : null, Boolean(known?.offered)),
      connections: say(ports ? `${ports.filter(p => p.on).length} of ${ports.length} found` : null),
    }
  }, [lab, data, runs, finished, overview, providers, roomEvents, tasks, known, ports, runningIds, queuedCount])
  /** The plan on the table, as the room shows it. The draft is shown by its own editor. */
  const route = useMemo(() => routeOf(simMode ? [] : shownRuns ?? [], shownFinished, null, simMode ? [] : tasks, false), [simMode, shownRuns, shownFinished, tasks])
  const parts: PartHandlers = {
    blocked: block('plan-edit'),
    agents: seatOptions(agentNames),
    taskOf: id => [...(shownRuns ?? []), ...shownFinished].flatMap(r => r.subtasks).find(x => x.id === id)?.task_id ?? (/^t\d+$/.test(id) ? Number(id.slice(1)) : null),
    onTask: id => { setNode(null); void showTask(id) },
    onStop: async id => { await api.cancelSubtask(route.id!, id); await reload.current() },
    now: agent => (publicView ? null : liveLine(live?.agents[toAgent(agent as Queue)])),
    onAgain: async (id, to) => { await api.retrySubtask(route.id!, id, to); await reload.current() },
  }
  const touched = node ? route.nodes.find(n => n.id === node.part) ?? null : null
  const closeStalled = async (id: number, how: 'retry' | 'fail' | 'discard') => { await api.closeStalled(id, how); await refreshBoard() }
  /** Another console asks for work: the command bar opens with it, and nothing starts until it is confirmed there. */
  const askFor = (what: Omit<Ask, 'n'>) => setAsk(prev => ({ ...what, n: (prev?.n ?? 0) + 1 }))
  /** After an action everything that may have changed is read again, and an older reading in flight is ignored. */
  const refreshBoard = async () => {
    readTurn.current++
    setData(await api.getState())
    void reload.current()
  }

  async function showTask(id: number | undefined, kind: 'trace' = 'trace') {
    const version = ++requestVersion.current
    setPanel(kind)
    setDetail(null)
    if (id === undefined) {
      setMessage('No related task available.')
      return
    }
    setMessage('Loading task…')
    try {
      const latest = await api.getTask(id)
      if (version !== requestVersion.current) return
      setDetail(latest)
      setMessage('')
    } catch {
      if (version === requestVersion.current) setMessage('Could not load the task.')
    }
  }

  async function proposePlan() {
    if (!draftPlan.goal.trim() || planBusy || writeBlock) return
    setPlanBusy(true)
    setPlanSaid(null)
    try {
      const proposed = await api.planOrchestration({ goal: draftPlan.goal.trim(), orchestrator: draftPlan.orchestrator })
      setDraftPlan(proposed)
      setPlanSaid({ ok: true, text: 'Proposal ready. Read every instruction before launching.' })
    } catch {
      setPlanSaid({ ok: false, text: 'No proposal came back. You can write the subtasks by hand.' })
    } finally {
      setPlanBusy(false)
    }
  }

  async function launchWhiteboardPlan() {
    if (planBusy || writeBlock || planProblems(draftPlan, seatOptions(agentNames)).length) return
    setPlanBusy(true)
    setPlanSaid(null)
    try {
      const session = await api.createSession({ title: draftPlan.goal.slice(0, 64), mode: 'orchestrate' })
      await api.launchOrchestration(session.id, { ...draftPlan, source: 'edited' }, false)
      setPlanSaid({ ok: true, text: 'Plan launched. Follow it on the route, over the table.' })
      // What was launched is on the board now: the draft must not be launched twice
      setDraftPlan(EMPTY_PLAN)
      panelRef.current?.scrollTo?.({ top: 0 })
      reload.current()
    } catch (error) {
      setPlanSaid({ ok: false, text: `Not launched: ${error instanceof Error ? error.message : 'the engine did not answer'}. The plan is still here.` })
    } finally {
      setPlanBusy(false)
    }
  }

  return (
    <main
      className="spike"
      data-sim-mode={simMode ? 'true' : 'false'}
      data-sim-local={simLocalMode ? 'true' : 'false'}
      data-vista-active={vistaActive}
      data-phase={phase}
      data-offline={offline ? 'true' : 'false'}
      data-public={publicView ? 'true' : 'false'}
      data-tour={tour ? 'true' : 'false'}
      data-format={publicView ? format : 'wide'}
      data-quality={qualityStatus.level}
      data-flat={flat}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
    >
      {!publicView && <header className="spike-header">
        <div className="spike-brand-group">
          <span className="spike-brand" aria-label="caos">caos</span>
          <span className="spike-sub">
            3D Lab · <time>{phaseLabel(phase)}</time> · <span className="spike-clock">{clockLabel}</span>
          </span>
          {(simMode || simLocalMode) && (
            <span className="spike-sim-badge" data-testid="sim-badge" role="status">
              {simMode ? 'SIMULATED' : 'SIMULATED · LOCAL ROOM'}
            </span>
          )}
        </div>

        <div className="spike-meta">
          <span className="spike-conn" data-on={!offline && Boolean(data)}>{offline ? 'No connection' : data ? 'Connected' : 'Connecting…'}</span>
          {unread.length > 0 && !offline && !simMode && (
            <button type="button" className="lab-stalled" data-testid="unread-retry" title={`Not read: ${unread.join(', ')}. Their consoles may look empty.`} onClick={() => reload.current()}>
              {unread.length} not read · Retry
            </button>
          )}
          {stalled.length > 0 && !simMode && (
            <button type="button" className="lab-stalled" data-testid="stalled-toggle" aria-pressed={panel === 'stalled'} onClick={() => openPanel('stalled')}>
              {stalled.length} no response
            </button>
          )}
          {!simMode && data && (
            <>
              {runningIds.size > 0 && <button type="button" className="lab-pill" onClick={() => openInstrument('cerebro')}>{runningIds.size} running</button>}
              {Boolean(data.summary?.needs_you) && <button type="button" className="lab-pill" data-needs="true" onClick={() => openTray()}>{data.summary!.needs_you} to decide</button>}
            </>
          )}
          {!flat && <button type="button" className="lab-what" data-testid="guide-open" onClick={() => startGuide()} title="A tour of the lab, explained">What is this?</button>}
          {!flat && <button type="button" onClick={() => { if (panel) closePanel(); else scene.current?.overview() }} title="Home or 0">Overview</button>}
          <button type="button" data-testid="switch-view" aria-pressed={flat} onClick={() => { if (panel) closePanel(); switchView(!flat) }}>{flat ? '3D view' : '2D view'}</button>
          <SettingsMenu
            ambience={ambience} onAmbience={setAmbience}
            fps={fps} quality={qualityStatus} onQuality={changeQuality}
            camera={vistaActive} onCamera={selectCamera}
            rain={rainEnabled} onRain={() => setRainEnabled(v => !v)}
            labels={showLabels} onLabels={() => setShowLabels(v => !v)}
            perf={perfOpen} onPerf={() => setPerfOpen(v => !v)}
            simLocal={simLocalMode} onSimLocal={() => setSimLocalMode(v => !v)}
            sim={simMode} onSim={() => setSimMode(v => !v)}
            onPublic={enterPublic}
            onBrowser={() => void openBrowser()} browserError={browserError}
          />
          <button
            type="button"
            data-testid="switch-to-2d"
            onClick={() => {
              if (onSwitchTo2D) onSwitchTo2D()
              else window.location.assign(location.pathname + '#office')
            }}
          >
            Back to the office
          </button>
        </div>
      </header>}

      <div className="spike-stage">
        <div
          className="spike-canvas"
          ref={host}
          aria-label="CAOS lab in perspective with the city, a balcony and seven desks"
        />
        {flat && !publicView && <FlatLab readings={readings} active={tool} onPick={openTool} why={choseFlat.current && !renderError ? (canDrawHere ? null : 'This machine draws without a graphics card, so the lab opens flat. The 3D view is still there to try.') : 'The 3D view could not open here. Everything works the same without it.'} />}
        {/* GPU-composited cinematic vignette & fine grain (zero WebGL FBO overhead) */}
        <div className="spike-vignette" aria-hidden="true" />
        {hovered && !publicView && (() => {
          const chip = chipFor(hovered)
          return (
            <div
              className="spike-hover-chip"
              data-testid="lab-hover-chip"
              role="tooltip"
              style={{ '--chip': chip.color } as CSSProperties}
              ref={el => {
                hoverChip.current = el
                if (el) placeChip(el, hoverPoint.current.x, hoverPoint.current.y)
              }}
            >
              <strong>{chip.name}</strong> · {chip.use}
              <small>{chip.action}</small>
            </div>
          )
        })()}

        {/* Sims-style floating labels projected from each character's 3D head */}
        <div className="spike-sims-layer" data-enabled={showLabels ? 'true' : 'false'} aria-hidden={!showLabels} inert={!showLabels}>
          {seats.map(queue => {
            const { pose } = effectivePeople[queue]
            const m = labelMetrics[queue]
            const onBalcony = simMode && vistaActive === 'balcon' && (queue === 'codex' || queue === 'haiku')
            return (
              <button
                key={queue}
                type="button"
                ref={el => {
                  labelRefs.current[queue] = el
                }}
                className="spike-sims-label"
                data-queue={queue}
                aria-label={`${cast[queue].name}, ${poses[pose]}. Quota ${m.energyText}. Queue ${m.loadCount}.`}
                data-pose={pose}
                data-visible="false"
                style={{ '--accent': cast[queue].accent } as CSSProperties}
                onClick={() => {
                  setAgent(queue)
                  setPanel('agent')
                  setMessage('')
                }}
                onDoubleClick={() => scene.current?.focus(queue)}
              >
                <span className="sims-head">
                  <span className="sims-glyph" aria-hidden="true">{stateGlyph(pose, onBalcony)}</span>
                  <strong>{cast[queue].name}</strong>
                </span>
                <span className="sims-bars">
                  <span className="sims-bar" title={`Quota: ${m.energyText}`}>
                    <i>E</i>
                    <b data-unknown={m.energyPct === null ? 'true' : 'false'}>
                      <em style={{ width: `${m.energyPct ?? 0}%` }} />
                    </b>
                  </span>
                  <span className="sims-bar" title={`Queue: ${m.loadCount}`}>
                    <i>C</i>
                    <b>
                      <em className="is-load" style={{ width: `${m.loadPct}%` }} />
                    </b>
                    <small>{m.loadCount}</small>
                  </span>
                </span>
              </button>
            )
          })}
        </div>

        {perfOpen && <aside className="spike-perf" aria-label="Scene performance"
          data-sample={performanceSample ? JSON.stringify(performanceSample) : undefined}>
          <strong>Performance · {{ alta: 'high', media: 'medium', baja: 'low' }[qualityStatus.level]}</strong>
          {performanceSample ? <dl>
            <dt>Interval p50 / p95</dt>
            <dd>{performanceSample.intervalP50.toFixed(1)} / {performanceSample.intervalP95.toFixed(1)} ms</dd>
            <dt>CPU p50 / p95</dt>
            <dd>{performanceSample.cpuP50.toFixed(1)} / {performanceSample.cpuP95.toFixed(1)} ms</dd>
            {performanceSample.gpuP50 !== null && performanceSample.gpuP95 !== null && <>
              <dt>GPU p50 / p95</dt><dd>{performanceSample.gpuP50.toFixed(1)} / {performanceSample.gpuP95.toFixed(1)} ms</dd>
            </>}
            <dt>Draw calls / triangles</dt>
            <dd>{performanceSample.calls} / {performanceSample.triangles.toLocaleString('en-US')}{performanceSample.shadowCalls ? ` · shadows ${performanceSample.shadowCalls}` : ''}</dd>
            <dt>FPS / scale</dt><dd>{performanceSample.fps} / {performanceSample.pixelRatio.toFixed(2)}×</dd>
            {performanceSample.software && <><dt>Renderer</dt><dd>Software</dd></>}
          </dl> : <p>{reducedMotion ? 'Continuous measuring is paused by reduced motion.' : 'Recogiendo fotogramas…'}</p>}
          {performanceSample?.pilot && <details className="spike-perf-assets">
            <summary>Pilot resources</summary>
            <table>
              <thead><tr><th>Resource</th><th>Calls</th><th>Triangles</th><th>MiB*</th></tr></thead>
              <tbody>{performanceSample.pilot.map(asset => <tr key={asset.id}>
                <th scope="row">{asset.label}</th>
                <td>{asset.calls}</td>
                <td>{asset.triangles.toLocaleString('en-US')}</td>
                <td>{(asset.textureBytes / 1048576).toFixed(2)}</td>
              </tr>)}</tbody>
            </table>
            <small>* Texture memory estimated with RGBA8 and mipmaps.</small>
          </details>}
        </aside>}
        {publicView && (
          <>
            <p className="lab-mark" data-testid="public-mark"><b>{markRef.current.title}</b>{markRef.current.note}</p>
            <PublicControls format={format} onFormat={setFormat} touring={touring} recording={recording} message={captureSaid}
              onGuide={() => startGuide(true)} onTour={toggleTour} onRecord={toggleRecord} onPhoto={() => void takePhoto()} onExit={exitPublic} />
          </>
        )}
        {!publicView && (
          <CommandBar agents={agentNames} roster={data?.agents ?? []} skills={data?.skills ?? []} blocked={writeBlock} ask={ask}
            onPlan={goal => { setDraftPlan({ ...draftPlan, goal, source: 'edited' }); openPanel('whiteboard', 'pizarra') }}
            onCreated={async (id, queue) => { knownTaskIdsRef.current?.add(id); scene.current?.triggerTaskCreated(queue); await refreshBoard() }}
            onOpen={queue => { if (queues.includes(queue as Queue)) { setAgent(queue as Queue); setPanel('agent') } }} />
        )}
        {!publicView && <EquipmentBar
          active={tool}
          review={data?.summary?.needs_you ?? null}
          onPick={openTool}
        />}

        {tour && <GuideTour at={tour.at} playing={tour.playing} onGo={goStop} onPlay={playing => setTour(prev => prev && { ...prev, playing })} onEnd={endGuide} />}

        {node && touched && !publicView && (
          <div className="lab-node" role="dialog" aria-label={touched.title} data-testid="part-card" style={{ left: node.x, top: node.y, ['--hue' as string]: cast[touched.agent as Queue]?.accent ?? '#8fa5ba' }}>
            <header><strong>{touched.title}</strong><button type="button" aria-label="Close" onClick={() => setNode(null)}>×</button></header>
            <small>{cast[touched.agent as Queue]?.name ?? touched.agent}</small>
            <PartActions route={route} node={touched} h={parts} />
          </div>
        )}

        {!offline && !simMode && !publicView && data && (!engine || engine.stale) && (
          <p className="lab-offline lab-old" role="status" data-testid="engine-banner">
            {engine ? 'The engine on disk is newer than the one running.' : 'This lab is newer than the engine running.'} Some tools are off until it is restarted: <code>caos-harness serve</code>
          </p>
        )}

        {offline && (
          <p className="lab-offline" role="alert" data-testid="offline-banner">
            {everOnline
              ? `No connection to the engine since ${new Date(lostAt! * 1000).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}. You are seeing the last reading.`
              : 'Could not read the engine. Check that it is running.'}{' '}
            <button type="button" onClick={() => reload.current()}>Retry</button>
          </p>
        )}

        {renderError && !flat && (
          <p className="spike-caption" role="alert">
            Could not open the WebGL scene. Desks and their actions still work.
          </p>
        )}

        {panel && (
          <aside className="spike-panel" ref={panelRef} tabIndex={-1} aria-label={panelTitle[panel]} data-panel={panel} data-wide={wide}
            data-zone={zoneOf(tool)}>
          <div className="spike-panel-tools" data-zone-name={zoneOf(tool)}>
            {tool && <button type="button" aria-label="How it works" title="How it works" aria-pressed={guide} onClick={() => setGuide(v => !v)}>?</button>}
            <button type="button" className="spike-expand" data-testid="panel-expand" aria-pressed={wide} onClick={() => setWide(v => !v)}>
              {wide ? 'Side' : 'Full screen'}
            </button>
            <button type="button" className="spike-close" onClick={closePanel} aria-label="Close">×</button>
          </div>
          <h2>{panel === 'agent' ? `${cast[agent].name} · ${cast[agent].role}` : tool ? groupOf(tool)!.name : panelTitle[panel]}</h2>
          {tool && <p className="lab-use">{TOOL[tool].use}</p>}
          {tool && <GroupTabs active={tool} onPick={openTool} />}
          {tool && <Guide key={tool} id={tool} steps={TOOL[tool].steps} open={guide} onClose={() => setGuide(false)} />}

          {/* Live 3D Instrument Diagnostic HUD Drawer (A1) */}
          {panel === 'instrument' && (() => {
            return (
              <div className="spike-tech-sheet" data-testid="instrument-sheet" data-instrument={activeInstrument}>
                {activeInstrument === 'mutacion' && (
                  <MutationConsole lab={lab} busy={mutVerifying} stamp={mutVerifyStamp} onReload={() => void runLiveMutationVerification()} onAsk={text => askFor({ text })}
                    blocked={block('check-run')} onRun={async () => { await api.startCheck(); await reload.current() }} onStop={async () => { await api.stopCheck(); await reload.current() }} />
                )}
                {activeInstrument === 'osciloscopio' && (
                  <TrustConsole lab={lab} tasks={reviewTasks} onAsk={target => askFor({ target })} onTray={openTray} onAgent={queue => { setAgent(queue); setPanel('agent') }} onCalibrate={() => openInstrument('mesa-holografica')} />
                )}
                {activeInstrument === 'supercomputador' && (
                  <LockConsole canPr={!simMode && Boolean(engine?.features.includes('pr'))} tasks={tasks} running={runningIds} queued={data ? queuedCount : null} overview={overview} blocked={writeBlock}
                    onChanged={async () => { await Promise.all([refreshBoard(), api.getRunOverview().then(setOverview)]) }} />
                )}
                {activeInstrument === 'cerebro' && (
                  <BrainConsole
                    people={effectivePeople}
                    runs={shownRuns ?? []}
                    links={links}
                    stalled={stalled}
                    blocked={block('stalled')}
                    onClose={closeStalled}
                    running={tasks.filter(t => runningIds.has(t.id))}
                    onTask={id => void showTask(id, 'trace')}
                    onAgent={queue => { setAgent(queue); setPanel('agent') }}
                    onFocus={queue => scene.current?.focus(queue)}
                  />
                )}
                {activeInstrument === 'muro-curvo' && (
                  <TimelineConsole tasks={tasks} week={simMode && !shownEvents.length ? null : week} events={roomEvents} review={data?.summary?.needs_you ?? null} onTray={() => openTray()} onTask={id => void showTask(id, 'trace')} />
                )}
                {activeInstrument === 'local' && (
                  <LocalConsole blocked={writeBlock} providers={providers} servers={localServers} simulated={simMode || simLocalMode}
                    onSimulate={() => { if (simMode) { setSimMode(false); setSimLocalMode(false) } else setSimLocalMode(v => !v) }} onAsked={() => scene.current?.triggerTaskCreated('local')}
                    onStart={async () => {
                      const why = block('ollama-start')
                      if (why) return { ok: false, text: why }
                      try { await api.startOllama(); window.setTimeout(() => void reload.current(), 1500); return { ok: true, text: 'Ollama is starting. Its models appear here in a moment.' } } catch (e) { return { ok: false, text: e instanceof Error && e.message ? e.message : 'The engine did not answer.' } }
                    }} />
                )}
                {activeInstrument === 'mesa-holografica' && (
                  <MatchConsole tasks={tasks} agents={agentNames} roster={data?.agents ?? []} skills={data?.skills ?? []} stalled={stalledIds} blocked={block('tasks-run')}
                    prompt={abPrompt} onPrompt={setAbPrompt} onTray={openTray}
                    onLaunched={async pair => { pair.forEach(q => scene.current?.triggerTaskCreated(q)); await refreshBoard() }} />
                )}
                {activeInstrument === 'archivo' && (
                  <ArchiveConsole tasks={tasks}
                    onCompare={text => { setAbPrompt(text); openInstrument('mesa-holografica') }} onReuse={text => askFor({ text })} />
                )}
              </div>
            )
          })()}

          {/* Agent Technical Sheet ("Presentación técnica") with interactive portrait visor, real telemetry, direct task assignment & quick actions */}
          {panel === 'agent' && (
            <AgentCard key={agent} queue={agent} state={effectivePeople[agent]} tasks={tasks} running={runningIds} stalled={simMode ? [] : stalled}
              links={links} blocked={writeBlock} simulated={simMode} skills={data?.skills ?? []} agents={data?.agents ?? []}
              model={data?.agents.find(a => a.name === agent)?.model ?? data?.agents.find(a => a.name === agent)?.system ?? null}
              onFocus={() => scene.current?.focus(agent)} onTray={openTray} onStalled={() => openPanel('stalled')} onTask={id => void showTask(id, 'trace')}
              live={simMode ? undefined : liveOf(agent)} liveBlocked={block('live')}
              onCreated={async id => { knownTaskIdsRef.current?.add(id); scene.current?.triggerTaskCreated(agent); await refreshBoard() }} />
          )}

          {panel === 'team' && (
            teamTool === 'agents'
              ? <AgentsConsole agents={data?.agents ?? []} lab={lab} people={effectivePeople} onAgent={queue => { setAgent(queue); setPanel('agent') }} onAsk={target => askFor({ target })} />
              : teamTool === 'experts'
                ? <ExpertsConsole skills={data?.skills ?? []} onAsk={expert => askFor({ expert })} />
                : teamTool === 'memory'
                ? <MemoryConsole blocked={block('notes')} onNotes={setNotes} />
                : <ConnectionsConsole providers={providers} belt={belt} onManage={() => window.location.assign(`${location.pathname}#providers`)} />
          )}

          {/* Delivery Tray Card: Accept, Return with Note, and Real Evidence */}
          {panel === 'tray' && (
            <TrayConsole tasks={reviewTasks} blocked={writeBlock} initialId={selectedTrayId} onSelect={setSelectedTrayId} onDecided={refreshBoard} />
          )}

          {panel === 'stalled' && (
            <div className="spike-rd-module" data-testid="stalled-console">
              <p className="lab-digest">These tasks were sent and nothing is running them.</p>
              <StalledList tasks={stalled} blocked={block('stalled')} onOpen={id => void showTask(id)} onClose={closeStalled} />
            </div>
          )}

          {/* Plan Whiteboard Editable Panel */}
          {panel === 'whiteboard' && (
            <PlanConsole runs={simMode ? [] : shownRuns ?? []} finished={shownFinished} route={route} handlers={parts} onCancel={async id => { await api.cancelRun(id); await reload.current() }} onResult={openTray}
              plan={draftPlan} onPlan={p => { setPlanSaid(null); setDraftPlan(p) }} agents={agentNames} skills={data?.skills ?? []} blocked={writeBlock} busy={planBusy} message={planSaid}
              spent={live?.plans.find(p => p.id === route.id) ?? null} canSuggest={!simMode && Boolean(engine?.features.includes('suggest'))} canRace={Boolean(engine?.features.includes('race'))} canCheck={Boolean(engine?.features.includes('check'))}
              families={Object.fromEntries((data?.agents ?? []).map(a => [a.name, a.family ?? '']))}
              onPropose={() => void proposePlan()} onLaunch={() => void launchWhiteboardPlan()} />
          )}

          {panel === 'trace' && detail && (
            <TaskPanel task={detail} blocked={block('title')} onDecide={openTray} onAgain={text => askFor({ text })}
              onSaved={async () => { setDetail(await api.getTask(detail.id)); await refreshBoard() }} />
          )}

          {message && <p role="status">{message}</p>}
          <Keys><kbd>Esc</kbd> close{panel === 'tray' ? <> <kbd>J</kbd><kbd>K</kbd> move <kbd>A</kbd> accept <kbd>R</kbd> return <kbd>V</kbd> proof <kbd>X</kbd> no longer applies <kbd>Enter</kbd> confirm</> : null}</Keys>
        </aside>
        )}
      </div>

      {!publicView && <nav className="spike-cast" aria-label="Office desks" data-open={rail}>
        <button type="button" className="spike-cast-fold" aria-expanded={rail} title={rail ? 'Hide the people' : 'Show the people'} onClick={() => setRail(!rail)}>{rail ? 'Hide people' : 'People'}</button>
        {seats.map(queue => {
          const { pose } = effectivePeople[queue]
          const isHandoff = activeHandoff && (activeHandoff.from === queue || activeHandoff.to === queue)
          const activeTask = runningFor(queue)
          const baseLabel = isHandoff ? 'Handing off' : !simMode && participants.has(queue) ? 'Orchestrating' : poses[pose]
          const quiet = ready.has(queue) && pose === 'idle' && presence?.queues[queue]?.status === 'sin_senal'
          const mine = simMode ? [] : stalled.filter(t => (t.agent ?? t.queue) === queue)
          const label = activeTask ? `${baseLabel} · #${activeTask.id}` : mine.length && pose === 'idle' ? 'No response' : quiet ? (queue === 'person' ? 'Here' : 'Ready') : baseLabel
          return (
            <button
              key={queue}
              type="button"
              data-puesto={queue}
              data-pose={pose}
              aria-expanded={panel === 'agent' && agent === queue}
              aria-label={`Card of ${cast[queue].name}, ${baseLabel}`}
              title={`${cast[queue].role} · ${cast[queue].zone}`}
              style={{ '--accent': cast[queue].accent } as CSSProperties}
              onDoubleClick={() => scene.current?.focus(queue)}
              onKeyDown={event => {
                if (event.key === 'f') scene.current?.focus(queue)
              }}
              onClick={() => {
                if (panel === 'agent' && agent === queue) {
                  closePanel()
                } else {
                  setAgent(queue)
                  setPanel('agent')
                  setMessage('')
                }
              }}
            >
              <span aria-hidden="true" />
              <b>{cast[queue].name}</b>
              <small>{liveWords[queue] ?? label}</small>
            </button>
          )
        })}
        {!simMode && extraAgents().length > 0 && (
          <span className="spike-cast-more" title={extraAgents().join(', ')}>+{extraAgents().length} without a desk</span>
        )}
        {(() => {
          const anyNeeds = localServers.some(s => Boolean(s.needsYou))
          const workingCount = localServers.reduce((acc, s) => acc + (s.working || 0), 0)
          const onlineCount = localServers.filter(s => s.online).length
          const localPose: Pose = anyNeeds ? 'attention' : workingCount > 0 ? 'working' : onlineCount > 0 ? 'idle' : 'absent'
          const localLabel = anyNeeds
            ? 'Needs you'
            : workingCount > 0
              ? `Working (${workingCount})`
              : onlineCount > 0
                ? `${onlineCount} online`
                : 'Standby'
          return (
            <button
              type="button"
              data-puesto="local"
              data-testid="cast-local-ollama"
              data-pose={localPose}
              aria-pressed={panel === 'instrument' && activeInstrument === 'local'}
              aria-label={`Local room Ollama, ${localLabel}`}
              title="Models that run on this machine"
              style={{ '--accent': '#5CE1E6' } as CSSProperties}
              onClick={() => openInstrument('local')}
            >
              <span aria-hidden="true" />
              <b>Local · Ollama</b>
              <small>{localLabel}</small>
            </button>
          )
        })()}
      </nav>}
    </main>
  )
}
