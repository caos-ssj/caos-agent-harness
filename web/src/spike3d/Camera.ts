import * as T from 'three'
import type { Queue } from './Cast'
import {
  ANALYSIS_TABLE_POS,
  COMPUTE_CORE_POS,
  DATA_WALL_POS,
  DIRECTOR_DESK_POS,
  MEETING_POS,
  archiveAnchor,
  balconyEdge,
  balconySeat,
  consoleCenter,
  eastWall,
  frontCut,
  localAnchor,
  scopeAnchor,
  mutationAnchor,
  northWall,
  westWall, knownAnchor, portsAnchor } from './LabLayout'

export type LabInstrumentId =
  | 'mutacion'
  | 'mesa-holografica'
  | 'supercomputador'
  | 'local'
  | 'archivo'
  | 'osciloscopio'
  | 'muro-curvo'
  | 'cerebro'

export type Pick = 'review' | 'tray' | 'whiteboard' | 'memory' | 'connections' | LabInstrumentId | Queue | null

const INSTRUMENT_IDS = new Set<string>([
  'mutacion',
  'mesa-holografica',
  'supercomputador',
  'local',
  'archivo',
  'osciloscopio',
  'muro-curvo',
  'cerebro',
])

export function isLabInstrumentId(v: unknown): v is LabInstrumentId {
  return typeof v === 'string' && INSTRUMENT_IDS.has(v)
}
export type CameraPreset =
  | 'live'
  | 'memoria'
  | 'conexiones'
  | 'noche'
  | 'dia'
  | 'amanecer'
  | 'atardecer'
  | 'laboratorio'
  | 'planta'
  | 'cerebro'
  | 'racks'
  | 'ciudad'
  | 'balcon'
  | 'bandeja'
  | 'pizarra'
  | 'archivo'
  | 'local'
  | 'efecto-encargo'
  | 'efecto-aterrizaje'
  | 'rotulo'
  | 'tuberia'
  | 'mutacion'
  | 'interaccion'
  | 'mesa-holografica'
  | 'supercomputador'
  | 'osciloscopio'
  | 'muro-curvo'

type View = { target: T.Vector3; yaw: number; pitch: number; zoom: number }
type Flight = { from: View; to: View; startedAt: number }

const home: View = { target: new T.Vector3(-5.2, .62, .55), yaw: .0, pitch: .42, zoom: 1.06 }
const distance = 24.3
export const TOUR_LEG_MS = 2500
export const TOUR_LEGS = 7
const maxZoom = 12
const clone = (v: View): View => ({ ...v, target: v.target.clone() })

const OVERVIEW_PRESETS = new Set<CameraPreset>(['live', 'noche', 'dia', 'amanecer', 'atardecer', 'efecto-aterrizaje'])

const PRESETS: Record<
  Exclude<CameraPreset, 'live' | 'noche' | 'dia' | 'amanecer' | 'atardecer' | 'efecto-aterrizaje'>,
  View
> = {
  laboratorio: { target: new T.Vector3(consoleCenter[0] + .15, 1.24, -.45), yaw: .28, pitch: .30, zoom: 2.75 },
  cerebro: { target: new T.Vector3(consoleCenter[0], 1.2, consoleCenter[2]), yaw: 0, pitch: .62, zoom: 2.6 },
  racks: { target: new T.Vector3(COMPUTE_CORE_POS[0] - 3.2, 1.21, COMPUTE_CORE_POS[2]), yaw: .31, pitch: .20, zoom: 4.0 },
  planta: { target: new T.Vector3(-3.2, 0, -.15), yaw: 0, pitch: Math.PI / 2 - .0001, zoom: .72 },
  ciudad: { target: new T.Vector3(-3.4, 2.5, -14.5), yaw: 0.24, pitch: 0.14, zoom: 0.54 },
  balcon: { target: new T.Vector3(balconySeat[0] + .72, .96, -.45), yaw: .36, pitch: .24, zoom: 3.45 },
  bandeja: { target: new T.Vector3(DIRECTOR_DESK_POS[0], 1.45, DIRECTOR_DESK_POS[2] - .80), yaw: 0, pitch: .30, zoom: 4.8 },
  pizarra: { target: new T.Vector3(consoleCenter[0], 1.75, consoleCenter[2]), yaw: 0, pitch: .56, zoom: 1.95 },
  archivo: { target: new T.Vector3(archiveAnchor[0], .75, archiveAnchor[2]), yaw: 0, pitch: .46, zoom: 5.4 },
  local: { target: new T.Vector3(localAnchor[0], .55, localAnchor[2]), yaw: 0, pitch: .42, zoom: 5.6 },
  'efecto-encargo': { target: new T.Vector3(consoleCenter[0] + 2.9, 0.98, 0.72), yaw: 0.30, pitch: 0.36, zoom: 1.98 },
  rotulo: { target: new T.Vector3(consoleCenter[0], 4.67, northWall), yaw: 0.16, pitch: .14, zoom: 4.2 },
  tuberia: { target: new T.Vector3(ANALYSIS_TABLE_POS[0] + 1.4, 1.02, -0.05), yaw: 0.36, pitch: 0.38, zoom: 1.88 },
  mutacion: { target: new T.Vector3(mutationAnchor[0], 1.75, mutationAnchor[2]), yaw: .30, pitch: .30, zoom: 4.6 },
  'mesa-holografica': { target: new T.Vector3(ANALYSIS_TABLE_POS[0], 1.15, ANALYSIS_TABLE_POS[2]), yaw: .0, pitch: .44, zoom: 5.0 },
  supercomputador: { target: new T.Vector3(COMPUTE_CORE_POS[0] - .2, 1.35, COMPUTE_CORE_POS[2]), yaw: -.50, pitch: .26, zoom: 3.4 },
  osciloscopio: { target: new T.Vector3(scopeAnchor[0], 1.15, scopeAnchor[2]), yaw: 0, pitch: .44, zoom: 4.0 },
  'muro-curvo': { target: new T.Vector3(DATA_WALL_POS[0], 1.40, DATA_WALL_POS[2] - 1.0), yaw: .0, pitch: .40, zoom: 5.2 },
  memoria: { target: new T.Vector3(knownAnchor[0], 2.0, knownAnchor[2]), yaw: -.16, pitch: .20, zoom: 4.0 },
  conexiones: { target: new T.Vector3(portsAnchor[0], 2.2, portsAnchor[2]), yaw: .12, pitch: .18, zoom: 3.8 },
  interaccion: { target: new T.Vector3(MEETING_POS[0], 1.02, MEETING_POS[2]), yaw: 0.32, pitch: .30, zoom: 3.9 },
}

export function controlCamera(
  canvas: HTMLCanvasElement,
  camera: T.PerspectiveCamera,
  reduced: MediaQueryList,
  pick: (x: number, y: number) => Pick,
  onClick: (item: Exclude<Pick, null>) => void,
  onFocus: (item: Queue) => { head: T.Vector3; yaw: number } | null,
  onDirty?: () => void,
  onHover?: (item: Pick, x: number, y: number) => void,
) {
  if (camera.far < 180) {
    camera.far = 180
  }
  let view = clone(home)
  let flight: Flight | null = null
  let width = 1
  let height = 1
  let radius = distance
  const halfAngle = Math.tan(T.MathUtils.degToRad(camera.fov / 2))
  let clickTimer: number | undefined
  let drag: { id: number; x: number; y: number; lastX: number; lastY: number; moved: boolean } | null = null
  const right = new T.Vector3()
  const up = new T.Vector3()

  const clampTarget = (target: T.Vector3) => {
    target.x = T.MathUtils.clamp(target.x, westWall + .4, balconyEdge - .16)
    target.y = T.MathUtils.clamp(target.y, -.40, 4.96)
    target.z = T.MathUtils.clamp(target.z, -22, frontCut)
  }

  // From above, the room turns very slowly by itself; anything you do stops it
  const sway = { yaw: 0, pitch: 0, calmSince: performance.now() }
  function drift() {
    const still = !drag && !flight && !tour && !reduced.matches && !canvas.dataset.focus && Math.abs(view.zoom - home.zoom) < .02
    if (!still) sway.calmSince = performance.now()
    const t = (performance.now() - sway.calmSince) / 1000 - 4, k = still ? T.MathUtils.smoothstep(t, 0, 6) : 0
    const yaw = k * .030 * Math.sin(t * .15), pitch = k * .010 * Math.sin(t * .11)
    if (Math.abs(yaw - sway.yaw) + Math.abs(pitch - sway.pitch) < .00002) return
    sway.yaw += (yaw - sway.yaw) * .12
    sway.pitch += (pitch - sway.pitch) * .12
    apply()
  }

  function radiusFor(zoom: number) {
    return distance * Math.max(1, 2.02 / camera.aspect) / zoom
  }

  function apply() {
    const yaw = view.yaw + sway.yaw, pitch = view.pitch + sway.pitch
    const horiz = Math.cos(pitch)
    const direction = right.set(Math.sin(yaw) * horiz, Math.sin(pitch), Math.cos(yaw) * horiz)
    radius = radiusFor(view.zoom)
    camera.position.copy(view.target).addScaledVector(direction, radius)
    camera.lookAt(view.target)
    camera.updateMatrixWorld()
    canvas.dataset.zoom = view.zoom.toFixed(2)
    onDirty?.()
  }

  function resize(w: number, h: number) {
    width = w
    height = h
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    applyInset()
    apply()
  }

  // Keeps the subject centered in the free part of the stage: a panel on the right is positive, a caption on the left negative
  let inset = 0
  function setInset(pixels: number) {
    inset = pixels
    applyInset()
    apply()
  }

  function applyInset() {
    if (inset !== 0 && width - Math.abs(inset) > 360) camera.setViewOffset(width, height, inset / 2, 0, width, height)
    else camera.clearViewOffset()
  }

  // A slow pass over the room: one continuous move, every stop held long enough to read its sign
  let tour: { stops: View[]; startedAt: number; onEnd?: () => void } | null = null
  function tourStops(): View[] {
    const tall = camera.aspect < 1
    const at = (name: keyof typeof PRESETS, zoom = 1, turn?: { yaw: number; pitch: number }): View => {
      const preset = PRESETS[name]
      const target = preset.target.clone()
      clampTarget(target)
      return { ...preset, ...turn, target, zoom: preset.zoom * zoom }
    }
    const open = fitHome()
    const z = tall ? 2.1 : .62
    return [open, at('mutacion', z * .8, { yaw: .46, pitch: .22 }), at('local', z), at('archivo', z, { yaw: .34, pitch: .24 }), at('supercomputador', z * .95), at('muro-curvo', z), at('cerebro', tall ? 1.7 : .86), open]
  }
  function startTour(onEnd?: () => void) {
    cancelClick()
    flight = null
    const stops = tourStops()
    view = clone(stops[0])
    apply()
    tour = reduced.matches ? null : { stops, startedAt: performance.now(), onEnd }
    if (reduced.matches) onEnd?.()
    onDirty?.()
  }
  function stopTour() {
    const ended = tour?.onEnd
    tour = null
    ended?.()
  }
  function stepTour() {
    if (!tour) return
    const t = (performance.now() - tour.startedAt) / TOUR_LEG_MS
    const legs = tour.stops.length - 1
    if (t >= legs) return stopTour()
    const leg = Math.floor(t)
    const k = Math.min(1, (t - leg) / .72)
    const e = k * k * k * (k * (k * 6 - 15) + 10)
    const from = tour.stops[leg], to = tour.stops[leg + 1]
    const turn = T.MathUtils.euclideanModulo(to.yaw - from.yaw + Math.PI, Math.PI * 2) - Math.PI
    view.target.lerpVectors(from.target, to.target, e)
    view.yaw = from.yaw + turn * e
    view.pitch = T.MathUtils.lerp(from.pitch, to.pitch, e) + .05 * Math.sin(Math.PI * e)
    // Zoom eases in log space and pulls back mid-leg, so it never rushes past a wall
    view.zoom = Math.exp(T.MathUtils.lerp(Math.log(from.zoom), Math.log(to.zoom), e)) * (1 - .22 * Math.sin(Math.PI * e))
    apply()
  }

  function fly(to: View, instant = false) {
    tour = null
    if (reduced.matches || instant) {
      flight = null
      view = clone(to)
      apply()
      return
    }
    const angle = T.MathUtils.euclideanModulo(to.yaw - view.yaw + Math.PI, Math.PI * 2) - Math.PI
    flight = { from: clone(view), to: { ...to, yaw: view.yaw + angle }, startedAt: performance.now() }
    onDirty?.()
  }

  function fitHome(): View {
    const base = clone(home)
    // Upright frames cannot hold the room's width: they open on the brain and the tour walks the rest
    if (camera.aspect < 1) Object.assign(base, { target: new T.Vector3(-.70, 1.72, -.9), yaw: .20, pitch: .17, zoom: 6.4 })
    return base
  }

  function overview() {
    cancelClick()
    canvas.dataset.focus = ''
    fly(fitHome())
  }

  function focusPreset(vista: CameraPreset, instant = false) {
    cancelClick()
    if (OVERVIEW_PRESETS.has(vista)) {
      canvas.dataset.focus = vista === 'live' ? '' : vista
      fly(fitHome(), instant)
      return
    }
    canvas.dataset.focus = vista
    const preset = PRESETS[vista as keyof typeof PRESETS]
    if (!preset) {
      fly(fitHome(), instant)
      return
    }
    const target = preset.target.clone()
    clampTarget(target)
    fly({ ...preset, target }, instant)
  }

  function focus(queue: Queue) {
    const anchor = onFocus(queue)
    if (!anchor) return
    canvas.dataset.focus = queue
    const target = anchor.head.clone().add(new T.Vector3(0, -0.25, 0))
    clampTarget(target)
    const yaw = anchor.yaw + .60
    const pitch = .22
    const dirX = Math.sin(yaw) * Math.cos(pitch)
    const dirZ = Math.cos(yaw) * Math.cos(pitch)
    let portraitRadius = radiusFor(10.3)
    if (dirZ < -.01 && target.z > northWall) portraitRadius = Math.min(portraitRadius, (northWall + .21 - target.z) / dirZ)
    if (dirX < -.01 && target.x > westWall) portraitRadius = Math.min(portraitRadius, (westWall + .21 - target.x) / dirX)
    if (dirX > .01 && target.x < eastWall - .4) portraitRadius = Math.min(portraitRadius, (eastWall - .15 - target.x) / dirX)
    fly({ target, yaw, pitch, zoom: radiusFor(1) / Math.max(.84, portraitRadius) })
  }

  function step(_dt: number) {
    if (tour) return stepTour()
    drift()
    if (!flight) return
    const t = Math.min(1, (performance.now() - flight.startedAt) / 620)
    const { from, to } = flight
    const progress = reduced.matches ? 1 : t * t * (3 - 2 * t)
    view.target.lerpVectors(from.target, to.target, progress)
    view.yaw = T.MathUtils.lerp(from.yaw, to.yaw, progress)
    view.pitch = T.MathUtils.lerp(from.pitch, to.pitch, progress)
    view.zoom = T.MathUtils.lerp(from.zoom, to.zoom, progress)
    apply()
    if (progress === 1) flight = null
  }

  function units() {
    return 2 * radius * halfAngle / height
  }

  function shift(pixelX: number, pixelY: number, amount: number) {
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    up.setFromMatrixColumn(camera.matrixWorld, 1)
    view.target.addScaledVector(right, pixelX * amount).addScaledVector(up, pixelY * amount)
    clampTarget(view.target)
  }

  function cancelClick() {
    clearTimeout(clickTimer)
  }

  function wheel(e: WheelEvent) {
    e.preventDefault()
    stopTour()
    cancelClick()
    flight = null
    const base = units()
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1)
    const multiplier = Math.exp(T.MathUtils.clamp(-delta * 0.0018, -0.64, 0.64))
    const next = T.MathUtils.clamp(view.zoom * multiplier, .68, Math.max(maxZoom, view.zoom))
    if (next === view.zoom) return
    const rect = canvas.getBoundingClientRect()
    view.zoom = next
    const atNewDepth = 2 * radiusFor(next) * halfAngle / height
    shift(e.clientX - rect.left - width / 2, height / 2 - (e.clientY - rect.top), base - atNewDepth)
    apply()
  }

  function down(e: PointerEvent) {
    if (e.button !== 0 || drag) return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false }
    canvas.setPointerCapture(e.pointerId)
  }

  let hoverTimer: number | undefined
  let hoverX = 0
  let hoverY = 0

  function clearHover() {
    clearTimeout(hoverTimer)
    hoverTimer = undefined
    canvas.dataset.hover = 'false'
    onHover?.(null, hoverX, hoverY)
  }

  // Picking raycasts skinned figures, so it runs at most ~11 times per second
  function hover(e: PointerEvent) {
    if (!onHover || e.pointerType === 'touch') return
    hoverX = e.clientX
    hoverY = e.clientY
    if (hoverTimer !== undefined) return
    hoverTimer = window.setTimeout(() => {
      hoverTimer = undefined
      if (drag) return
      const item = flight || tour ? null : pick(hoverX, hoverY)
      canvas.dataset.hover = item ? 'true' : 'false'
      onHover(item, hoverX, hoverY)
    }, 90)
  }

  function move(e: PointerEvent) {
    if (!drag) hover(e)
    if (!drag || drag.id !== e.pointerId) return
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return
    flight = null
    stopTour()
    cancelClick()
    if (!drag.moved) clearHover()
    drag.moved = true
    canvas.dataset.dragging = 'true'
    shift(drag.lastX - e.clientX, e.clientY - drag.lastY, units())
    drag.lastX = e.clientX
    drag.lastY = e.clientY
    apply()
  }

  function end(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return
    const moved = drag.moved
    drag = null
    canvas.dataset.dragging = 'false'
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
    if (moved || e.type !== 'pointerup') return
    const hit = pick(e.clientX, e.clientY)
    if (!hit) {
      cancelClick()
      return
    }
    if (hit === 'review' || hit === 'tray' || hit === 'whiteboard' || hit === 'memory' || hit === 'connections' || isLabInstrumentId(hit)) {
      cancelClick()
      onClick(hit)
      return
    }
    cancelClick()
    clickTimer = window.setTimeout(() => onClick(hit), 320)
  }

  function doubleClick(e: MouseEvent) {
    const hit = pick(e.clientX, e.clientY)
    if (!hit || hit === 'review' || hit === 'tray' || hit === 'whiteboard' || hit === 'memory' || hit === 'connections' || isLabInstrumentId(hit)) return
    e.preventDefault()
    cancelClick()
    focus(hit)
  }

  function key(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable], .spike-panel, .lab-settings')) return
    if (e.key !== 'Home' && e.key !== '0') return
    e.preventDefault()
    overview()
  }

  canvas.addEventListener('wheel', wheel, { passive: false })
  canvas.addEventListener('dblclick', doubleClick)
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerleave', clearHover)
  canvas.addEventListener('pointerup', end)
  canvas.addEventListener('pointercancel', end)
  canvas.addEventListener('lostpointercapture', end)
  window.addEventListener('keydown', key)

  return {
    step,
    detailedLabel(queue: Queue) {
      const focused = canvas.dataset.focus
      return focused === queue && view.zoom >= 2.6
    },
    resize,
    overview,
    focus,
    focusPreset,
    setInset,
    startTour,
    stopTour,
    get touring() { return tour !== null },
    dispose() {
      cancelClick()
      clearTimeout(hoverTimer)
      canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('dblclick', doubleClick)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerleave', clearHover)
      canvas.removeEventListener('pointerup', end)
      canvas.removeEventListener('pointercancel', end)
      canvas.removeEventListener('lostpointercapture', end)
      window.removeEventListener('keydown', key)
    },
  }
}
