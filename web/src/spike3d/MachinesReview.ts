import * as T from 'three'
import type { ActivityEvent, OfficeOrchestration, Task } from '../api'
import { mergeBakedGeometries, type ColoredGeometryPart } from './Batch'
import { cast, type Pose, type Queue } from './Cast'
import { CHANNELS, CHANNEL_COLOR, EVENT_LABEL, agentName, channelOf, delegations, eventsPerDay, isWorking } from './labData'
import { glassMaterial, lit, machineKit, mono, part, type MachineMaterials } from './Machines'
import { activeSeats } from './seats'
import { deskTop } from './Typing'

const FLAT: [number, number, number] = [Math.PI / 2, 0, 0]
const FLAT8: [number, number, number] = [Math.PI / 2, 0, Math.PI / 8]
const oct = (top: number, bottom: number, h: number) => new T.CylinderGeometry(top, bottom, h, 8)

// --- Archive: carousel of crystal slates -------------------------------------------------

const TIERS = 3
const PER_TIER = 24
const MAX_SLATES = TIERS * PER_TIER
const REVIEW_COLOR: Record<string, string> = { ok: '#6EE7B7', redo: '#F87171', verify: '#8AB4F8' }

/** One slate per delivery kept, newest at the front of the lowest tier. Colour = what was decided about it. */
export function createArchive(parent: T.Group, anchor: T.Vector3, shared: MachineMaterials) {
  const kit = machineKit(parent, 'caos-trace-archive', [anchor.x, 0, anchor.z - .30])
  kit.add(mergeBakedGeometries([
    part(oct(1.00, 1.10, .10), [0, .05, 0]), part(oct(.82, .92, .10), [0, .15, 0]), part(oct(.18, .34, .16), [0, .28, 0]),
    part(new T.TorusGeometry(.66, .040, 4, 8), [0, 2.36, 0], FLAT8),
  ]), shared.obsidianMat, true)
  kit.add(mergeBakedGeometries([
    part(oct(.83, .83, .014), [0, .207, 0]), part(new T.TorusGeometry(.64, .008, 5, 48), [0, 2.32, 0], FLAT),
  ]), shared.silverHighlight)
  const light: ColoredGeometryPart[] = [
    lit(new T.TorusGeometry(.95, .011, 5, 8), '#A78BFA', [0, .104, 0], FLAT8),
    lit(new T.TorusGeometry(.63, .010, 6, 48), '#D9CCFF', [0, 2.30, 0], FLAT),
    lit(new T.CylinderGeometry(.016, .016, 1.96, 10), '#C9B8FF', [0, 1.32, 0]),
  ]
  for (let t = 0; t < TIERS; t++) light.push(lit(new T.TorusGeometry(.56, .006, 5, 64), '#6E5AB8', [0, .42 + t * .64, 0], FLAT))
  kit.light(light)
  const veil = kit.add(new T.CylinderGeometry(.74, .74, 1.94, 40, 1, true), kit.own.keep(glassMaterial()))
  veil.position.y = 1.32
  veil.renderOrder = 4
  const carousel = new T.Group()
  carousel.userData.dynamic = true
  kit.group.add(carousel)
  const slateMaterial = new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true, toneMapped: false,
    vertexShader: `
      varying vec2 vUv; varying vec3 vC; varying vec3 vN; varying vec3 vV;
      void main() { vUv = uv; vC = instanceColor; vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.);
        vN = normalize(normalMatrix * mat3(instanceMatrix) * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      varying vec2 vUv; varying vec3 vC; varying vec3 vN; varying vec3 vV;
      void main() {
        vec2 d = min(vUv, 1. - vUv);
        float edge = 1. - smoothstep(.02, .07, min(d.x, d.y));
        float rim = pow(1. - abs(dot(normalize(vN), normalize(vV))), 2.);
        gl_FragColor = vec4(mix(vC, vec3(1.), edge * .35), .34 + .62 * edge + .25 * rim);
        #include <colorspace_fragment>
      }`,
  })
  const slates = kit.instances(new T.BoxGeometry(.20, .44, .016), slateMaterial, MAX_SLATES)
  slates.renderOrder = 2
  carousel.add(slates)
  const plate = kit.plate([1.00, .36], [Math.sin(.42) * .92, .36, Math.cos(.42) * .92], [-.62, .42, 0], 640)
  const hitMesh = kit.hit('caos-archive-hit', [1.8, 2.5, 1.8], [0, 1.25, 0])
  const dummy = new T.Object3D()
  const tint = new T.Color()
  let signature = ''
  let count = 0
  return {
    hitMesh,
    update(tasks: readonly Task[], traceCount: number | null, readerPresent: boolean, elapsed: number, reducedMotion: boolean) {
      const kept = traceCount === null ? [] : tasks.filter(t => t.delivered).sort((a, b) => b.id - a.id)
      const sig = `${traceCount}|${kept.map(t => `${t.id}${t.review ?? ''}`).join(',')}|${readerPresent}`
      if (sig !== signature) {
        signature = sig
        count = Math.min(MAX_SLATES, kept.length)
        slates.count = count
        slates.visible = count > 0
        const pending = kept.filter(t => !t.review).length
        for (let i = 0; i < count; i++) slates.setColorAt(i, tint.set(REVIEW_COLOR[kept[i].review ?? ''] ?? '#A78BFA'))
        slates.instanceColor!.needsUpdate = true
        plate(sig, (c, w) => {
          c.fillStyle = '#A78BFA'
          c.fillRect(0, 0, w, 8)
          c.fillStyle = '#EDEAE5'
          c.font = mono(700, 84)
          c.fillText(traceCount === null ? '—' : String(traceCount), 24, 108)
          c.font = mono(600, 34)
          c.fillStyle = '#C9D3DE'
          c.textAlign = 'right'
          c.fillText(traceCount === null ? 'not read' : traceCount === 1 ? 'delivery kept' : 'deliveries kept', w - 24, 72)
          c.fillText(readerPresent ? 'being read' : '', w - 24, 116)
          c.textAlign = 'left'
          c.font = mono(600, 27)
          let x = 24
          const tally: [string, string, number][] = [
            ['accepted', REVIEW_COLOR.ok, kept.filter(t => t.review === 'ok').length],
            ['returned', REVIEW_COLOR.redo, kept.filter(t => t.review === 'redo').length],
            ['open', '#A78BFA', pending],
          ]
          if (traceCount) for (const [name, color, n] of tally) {
            c.fillStyle = color
            c.fillRect(x, 178, 18, 18)
            c.fillStyle = '#C9D3DE'
            const text = `${n} ${name}`
            c.fillText(text, x + 26, 198)
            x += c.measureText(text).width + 50
          }
          else { c.fillStyle = '#C9D3DE'; c.fillText('One slate per delivery', 24, 198) }
        })
      }
      const t = reducedMotion ? 0 : elapsed
      carousel.rotation.y = t * (readerPresent ? .30 : .07)
      for (let i = 0; i < count; i++) {
        const tier = Math.floor(i / PER_TIER)
        const inTier = Math.min(PER_TIER, count - tier * PER_TIER)
        const a = (i % PER_TIER) / Math.max(8, inTier) * Math.PI * 2 + tier * .13
        // The newest one steps forward while somebody reads
        const r = i === 0 && readerPresent ? .74 : .56
        dummy.position.set(Math.sin(a) * r, .66 + tier * .64, Math.cos(a) * r)
        dummy.rotation.set(0, a + .55, 0)
        dummy.updateMatrix()
        slates.setMatrixAt(i, dummy.matrix)
      }
      slates.instanceMatrix.needsUpdate = true
    },
    dispose: kit.own.dispose,
  }
}

// --- Wall: floating ribbon and holographic panels ----------------------------------------

export interface WallInput {
  events: readonly ActivityEvent[]
  week?: readonly number[] | null
  runs: readonly OfficeOrchestration[]
  poses: Record<Queue, Pose>
  review: number | null
  running: number | null
  queued: number | null
  reducedMotion: boolean
}

const R = 2.55
const ARC = 1.86
const H = 1.34

/** A flat sheet bent around the person that looks at it: u runs left to right, front face towards +z. */
function bent(radius: number, arc: number, height: number, segments: number) {
  const g = new T.PlaneGeometry(1, height, segments, 1)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) * arc
    p.setXYZ(i, Math.sin(a) * radius, p.getY(i), -Math.cos(a) * radius)
  }
  g.computeVertexNormals()
  return g
}

export function createWallRibbon(parent: T.Group, center: readonly [number, number, number], shared: MachineMaterials) {
  // The centre of the arc stands 1.5 m in front of the sheet's middle
  const kit = machineKit(parent, 'caos-curved-wall', [center[0], 0, center[2] + .55])
  const base = new T.Shape()
  base.absarc(0, 0, R + .16, Math.PI / 2 - ARC / 2 - .06, Math.PI / 2 + ARC / 2 + .06, false)
  base.absarc(0, 0, R - .22, Math.PI / 2 + ARC / 2 + .06, Math.PI / 2 - ARC / 2 - .06, true)
  const plinth = (h: number) => new T.ExtrudeGeometry(base, { depth: h, bevelEnabled: false, curveSegments: 48 }).rotateX(-Math.PI / 2)
  const band = (y: number, h: number, r: number) => {
    const g = bent(r, ARC + .05, h, 64)
    return part(g, [0, y, 0])
  }
  kit.add(mergeBakedGeometries([
    part(plinth(.10), [0, 0, 0]), ...[-.5, .5].map(s => part(new T.CylinderGeometry(.018, .030, .86, 6), [Math.sin(ARC * s * .62) * R, .53, -Math.cos(ARC * s * .62) * R])),
  ]), shared.obsidianMat, true)
  const back = kit.add(mergeBakedGeometries([band(1.68, H + .16, R + .03)]), kit.own.keep(new T.MeshStandardMaterial({ color: '#10141C', roughness: .5, metalness: .3, side: T.DoubleSide })))
  back.castShadow = true
  kit.light([
    lit(bent(R - .004, ARC + .05, .022, 64), '#EBD3BB', [0, 1.68 + H / 2 + .045, 0]),
    lit(bent(R - .004, ARC + .05, .022, 64), '#5CE1E6', [0, 1.68 - H / 2 - .045, 0]),
    lit(bent(R - .21, ARC + .06, .012, 64), '#EBD3BB', [0, .085, 0]),
  ])
  const W_PX = 2048
  const H_PX = Math.round(W_PX * H / (R * ARC))
  const canvas = document.createElement('canvas')
  canvas.width = W_PX
  canvas.height = H_PX
  const ctx = canvas.getContext('2d')!
  const texture = kit.own.keep(new T.CanvasTexture(canvas))
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 8
  const sheet = kit.add(bent(R, ARC, H, 64), kit.own.keep(new T.MeshBasicMaterial({ map: texture, toneMapped: false })))
  sheet.position.y = 1.68

  // Three holograms in front of the ribbon: the figures to act on
  const holoCanvas = document.createElement('canvas')
  holoCanvas.width = 1152
  holoCanvas.height = 320
  const holo = holoCanvas.getContext('2d')!
  const holoTexture = kit.own.keep(new T.CanvasTexture(holoCanvas))
  holoTexture.colorSpace = T.SRGBColorSpace
  holoTexture.anisotropy = 8
  const holoGeometry = mergeBakedGeometries([0, 1, 2].map(i => {
    const plane = new T.PlaneGeometry(.60, .50)
    const uv = plane.getAttribute('uv')
    for (let v = 0; v < uv.count; v++) uv.setX(v, (i + uv.getX(v)) / 3)
    const a = (i - 1) * .52
    return part(plane, [Math.sin(a) * 1.75, .72, -Math.cos(a) * 1.75], [-.18, -a, 0])
  }))
  const panels = kit.add(holoGeometry, kit.own.keep(new T.MeshBasicMaterial({ map: holoTexture, transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true, toneMapped: false })))
  panels.renderOrder = 4
  panels.userData.dynamic = true
  const hitMesh = kit.hit('caos-curved-wall-hit', [4.2, 2.4, 1.6], [0, 1.2, -1.9])
  let holoSignature = ''
  let lastDraw = -999

  function drawHolograms(input: WallInput) {
    const sig = `${input.review}|${input.running}|${input.queued}`
    if (sig === holoSignature) return
    holoSignature = sig
    holo.clearRect(0, 0, 1152, 320)
    const cells: [string, number | null, string][] = [
      ['TO DECIDE', input.review, '#EBD3BB'], ['RUNNING', input.running, '#5CE1E6'], ['QUEUED', input.queued, '#A78BFA'],
    ]
    cells.forEach(([label, value, color], i) => {
      const x = i * 384
      holo.fillStyle = 'rgba(8, 14, 22, .62)'
      holo.fillRect(x + 10, 10, 364, 300)
      holo.strokeStyle = color
      holo.lineWidth = 4
      for (const [cx, cy, sx, sy] of [[12, 12, 1, 1], [372, 12, -1, 1], [12, 308, 1, -1], [372, 308, -1, -1]]) {
        holo.beginPath()
        holo.moveTo(x + cx + 46 * sx, cy)
        holo.lineTo(x + cx, cy)
        holo.lineTo(x + cx, cy + 46 * sy)
        holo.stroke()
      }
      holo.fillStyle = color
      holo.textAlign = 'center'
      holo.font = mono(700, 150)
      holo.fillText(value === null ? '—' : String(value), x + 192, 196, 330)
      holo.fillStyle = '#EDEAE5'
      holo.font = mono(600, 44)
      holo.fillText(label, x + 192, 270, 330)
    })
    holoTexture.needsUpdate = true
  }

  function draw(elapsed: number, input: WallInput) {
    const c = ctx
    c.textAlign = 'left'
    c.fillStyle = '#070A10'
    c.fillRect(0, 0, W_PX, H_PX)
    const seats = activeSeats()
    const third = W_PX / 3
    const title = (i: number, text: string, color: string) => {
      const x = i * third + 34
      c.fillStyle = color
      c.fillRect(x, 34, 92, 6)
      c.fillStyle = '#F4F1EC'
      c.font = mono(700, 38)
      c.fillText(text, x, 88, third - 68)
      if (i) { c.fillStyle = '#1C232E'; c.fillRect(i * third, 40, 2, H_PX - 80) }
    }
    title(0, 'LATEST EVENTS', '#5CE1E6')
    const events = [...input.events].sort((a, b) => b.ts - a.ts).slice(0, 4)
    if (!events.length) { c.fillStyle = '#B8C4D0'; c.font = mono(600, 32); c.fillText('No events yet', 34, 160) }
    events.forEach((ev, i) => {
      const y = 150 + i * 98
      c.fillStyle = CHANNEL_COLOR[channelOf(ev)]
      c.fillRect(34, y - 30, 7, 72)
      c.fillStyle = '#EDEAE5'
      c.font = mono(700, 32)
      c.fillText(`${agentName(ev.agent)} ${EVENT_LABEL[ev.kind]} #${ev.task_id}`, 58, y, third - 92)
      c.fillStyle = '#B8C4D0'
      c.font = mono(500, 28)
      c.fillText(ev.text.length > 36 ? `${ev.text.slice(0, 35)}…` : ev.text, 58, y + 38, third - 92)
    })

    title(1, 'WHO DELEGATES TO WHOM', '#EBD3BB')
    const links = delegations(input.runs)
    const cx = third * 1.5, cy = H_PX * .58
    const spot = (i: number): [number, number] => {
      const a = -Math.PI / 2 + i / seats.length * Math.PI * 2
      return [cx + Math.cos(a) * third * .34, cy + Math.sin(a) * H_PX * .27]
    }
    links.forEach((link, k) => {
      const from = seats.indexOf(link.from as Queue), to = seats.indexOf(link.to as Queue)
      if (from < 0 || to < 0) return
      const [ax, ay] = spot(from), [bx, by] = spot(to)
      const live = link.state === 'running'
      c.strokeStyle = live ? '#EBD3BB' : 'rgba(235, 211, 187, .4)'
      c.lineWidth = live ? 5 : 3
      c.beginPath(); c.moveTo(ax, ay); c.quadraticCurveTo(cx, cy, bx, by); c.stroke()
      if (!live) return
      const t = input.reducedMotion ? .55 : (elapsed * .5 + k * .17) % 1
      c.fillStyle = '#FFFFFF'
      c.beginPath()
      c.arc((1 - t) ** 2 * ax + 2 * (1 - t) * t * cx + t * t * bx, (1 - t) ** 2 * ay + 2 * (1 - t) * t * cy + t * t * by, 8, 0, Math.PI * 2)
      c.fill()
    })
    c.textAlign = 'center'
    seats.forEach((q, i) => {
      const [x, y] = spot(i)
      const pose = input.poses[q]
      c.fillStyle = '#0F141D'
      c.beginPath(); c.arc(x, y, 24, 0, Math.PI * 2); c.fill()
      c.strokeStyle = pose === 'attention' ? '#FFB000' : isWorking(pose) ? cast[q].accent : '#4A5665'
      c.lineWidth = 5
      c.stroke()
      c.fillStyle = '#EDEAE5'
      c.font = mono(600, 28)
      c.fillText(cast[q].name, x, y + 60)
    })
    if (!links.length) { c.fillStyle = '#B8C4D0'; c.font = mono(600, 28); c.fillText('nobody now', cx, cy + 8) }
    c.textAlign = 'left'

    title(2, 'EVENTS PER DAY', '#A78BFA')
    const perDay = eventsPerDay(input.week ? input.week.map(ts => ({ ts })) : input.events, Date.now() / 1000)
    const top = Math.max(1, ...perDay)
    const x0 = third * 2 + 40, step = (third - 80) / 7, floor = H_PX - 84
    perDay.forEach((n, i) => {
      const h = n ? Math.max(8, (n / top) * (floor - 160)) : 4
      c.fillStyle = n ? '#A78BFA' : '#232B37'
      c.fillRect(x0 + i * step, floor - h, step * .62, h)
      c.textAlign = 'center'
      c.fillStyle = '#EDEAE5'
      c.font = mono(700, 30)
      if (n) c.fillText(String(n), x0 + i * step + step * .31, floor - h - 14)
      c.fillStyle = '#B8C4D0'
      c.font = mono(500, 26)
      c.fillText(i === 6 ? 'today' : `-${6 - i}`, x0 + i * step + step * .31, floor + 40)
    })
    c.textAlign = 'left'
    texture.needsUpdate = true
  }

  return {
    hitMesh,
    update(elapsed: number, input: WallInput, every: number) {
      drawHolograms(input)
      panels.position.y = input.reducedMotion ? 0 : Math.sin(elapsed * .9) * .018
      if (lastDraw >= 0 && (input.reducedMotion || elapsed - lastDraw < every)) return
      lastDraw = elapsed
      draw(elapsed, input)
    },
    dispose: kit.own.dispose,
  }
}

// --- Inbox: ring console -----------------------------------------------------------------

const MAX_ITEMS = 9

/** A ring around your chair. Every delivery that waits for your verdict floats in it. */
export function createInboxRing(parent: T.Group, desk: readonly [number, number, number], shared: MachineMaterials) {
  // Local frame: the person sits at the origin and looks to -z
  const kit = machineKit(parent, 'caos-inbox-ring', [desk[0], 0, desk[2] + .72])
  const OUT = 1.16, IN = .44
  const open = .62   // half of the gap behind the chair
  const ring = new T.Shape()
  ring.absarc(0, 0, OUT, -Math.PI / 2 + open, Math.PI * 1.5 - open, false)
  ring.absarc(0, 0, IN, Math.PI * 1.5 - open, -Math.PI / 2 + open, true)
  // Shape y is world -z after the rotation, so the gap (shape -y) opens behind the chair (+z)
  const slab = (h: number) => new T.ExtrudeGeometry(ring, { depth: h, bevelEnabled: true, bevelSize: .014, bevelThickness: .010, bevelSegments: 2, curveSegments: 56 }).rotateX(-Math.PI / 2)
  const feet = [-1.05, 0, 1.05].map(a => part(new T.CylinderGeometry(.055, .13, deskTop - .06, 8), [Math.sin(a) * .86, (deskTop - .06) / 2, -Math.cos(a) * .86]))
  kit.add(mergeBakedGeometries([
    part(new T.CylinderGeometry(1.34, 1.40, .05, 56), [0, .025, 0]), part(slab(.034), [0, deskTop - .046, 0]), ...feet,
  ]), shared.obsidianMat, true).layers.enable(1)
  const arc = (r: number) => new T.TorusGeometry(r, .010, 5, 80, Math.PI * 2 - open * 2).rotateX(Math.PI / 2).rotateY(Math.PI / 2 - open)
  const seam = kit.add(mergeBakedGeometries([
    part(arc(OUT + .012), [0, deskTop - .026, 0]), part(arc(IN - .012), [0, deskTop - .010, 0]), part(new T.TorusGeometry(1.30, .011, 5, 80), [0, .054, 0], FLAT),
  ]), kit.own.keep(new T.MeshBasicMaterial({ color: '#EBD3BB', toneMapped: false })))
  seam.userData.dynamic = true
  const items = kit.instances(new T.BoxGeometry(.24, .155, .012), new T.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: .92 }), MAX_ITEMS)
  items.count = 0
  const plate = kit.plate([.56, .21], [-.52, .77, -.66], [-.80, .30, 0], 512)
  const hitMesh = kit.hit('caos-delivery-tray-hit', [2.1, .80, 1.0], [0, 1.0, -.72])
  const dummy = new T.Object3D()
  const tint = new T.Color()
  return {
    hitMesh,
    update(count: number, review: number | null, elapsed: number, reducedMotion: boolean) {
      const shown = Math.min(MAX_ITEMS, Math.max(0, count))
      items.count = shown
      items.visible = shown > 0
      // What waits for your verdict is the one thing here that needs you: amber
      ;(seam.material as T.MeshBasicMaterial).color.set(shown ? '#FFB000' : '#EBD3BB')
      const t = reducedMotion ? 0 : elapsed
      for (let i = 0; i < shown; i++) {
        const a = (i - (shown - 1) / 2) * .27
        // They drift in from outside and settle in front of you
        const settle = reducedMotion ? 1 : Math.min(1, .9 + .1 * Math.sin(t * .8 + i * .9))
        dummy.position.set(Math.sin(a) * (1.02 / settle), 1.20 + .03 * Math.sin(t * 1.3 + i * 1.7), -Math.cos(a) * (1.02 / settle))
        dummy.rotation.set(0, -a, 0)
        dummy.rotation.order = 'YXZ'
        dummy.updateMatrix()
        items.setMatrixAt(i, dummy.matrix)
        items.setColorAt(i, tint.set('#FFB000').multiplyScalar(i === 0 ? 1 : .72))
      }
      items.instanceMatrix.needsUpdate = true
      if (items.instanceColor) items.instanceColor.needsUpdate = true
      plate(`${count}|${review}`, (c, w) => {
        c.fillStyle = count ? '#FFB000' : '#EBD3BB'
        c.fillRect(0, 0, w, 7)
        c.fillStyle = '#EDEAE5'
        c.font = mono(700, 84)
        c.fillText(review === null && !count ? '—' : String(Math.max(count, 0)), 24, 108)
        c.font = mono(600, 38)
        c.fillStyle = '#C9D3DE'
        c.fillText(review === null && !count ? 'not read' : count ? 'to decide' : 'all clear', 24, 164)
      })
    },
    dispose: kit.own.dispose,
  }
}


// --- Oscilloscope: pulse drum ------------------------------------------------------------

const BEATS = 28

/** Four bands, one per channel. Each bar is one of the last events, the newest at the front; its band says where it came from. */
export function createPulseDrum(parent: T.Group, anchor: T.Vector3, yaw: number, shared: MachineMaterials) {
  const kit = machineKit(parent, 'caos-oscilloscope-bench', anchor.toArray(), yaw)
  kit.add(mergeBakedGeometries([
    part(oct(1.00, 1.10, .10), [0, .05, 0]), part(oct(.80, .90, .10), [0, .15, 0]), part(oct(.60, .70, .16), [0, .28, 0]),
    part(new T.TorusGeometry(.64, .045, 4, 8), [0, 1.86, 0], FLAT8), part(new T.CylinderGeometry(.05, .09, 1.46, 8), [0, 1.09, 0]),
  ]), shared.obsidianMat, true)
  kit.add(mergeBakedGeometries([
    part(oct(.81, .81, .014), [0, .207, 0]), part(new T.TorusGeometry(.62, .009, 5, 56), [0, 1.82, 0], FLAT),
  ]), shared.silverHighlight)
  const bandY = (c: number) => 1.58 - c * .33
  kit.light([
    lit(new T.TorusGeometry(.95, .011, 5, 8), '#6EE7B7', [0, .104, 0], FLAT8),
    lit(new T.TorusGeometry(.61, .010, 6, 56), '#BFF5DD', [0, 1.80, 0], FLAT),
    lit(new T.TorusGeometry(.61, .010, 6, 56), '#BFF5DD', [0, .37, 0], FLAT),
    ...CHANNELS.map((ch, c) => lit(new T.TorusGeometry(.50, .006, 5, 72), CHANNEL_COLOR[ch], [0, bandY(c) - .13, 0], FLAT)),
  ])
  const veil = kit.add(new T.CylinderGeometry(.62, .62, 1.42, 40, 1, true), kit.own.keep(glassMaterial()))
  veil.position.y = 1.09
  veil.renderOrder = 4
  const bars = kit.instances(new T.BoxGeometry(.052, 1, .030), new T.MeshBasicMaterial({ toneMapped: false }), BEATS)
  const heart = kit.add(new T.CylinderGeometry(.10, .10, 1.40, 24, 1, true), kit.own.keep(new T.MeshBasicMaterial({ color: '#6EE7B7', transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false })))
  heart.position.y = 1.09
  heart.userData.dynamic = true
  const plate = kit.plate([1.10, .36], [0, .37, .93], [-.62, 0, 0], 704)
  const hitMesh = kit.hit('caos-oscilloscope-hit', [1.9, 2.0, 1.9], [0, 1.0, 0])
  const dummy = new T.Object3D()
  const tint = new T.Color()
  let recent: ActivityEvent[] = []
  let signature = ''
  return {
    hitMesh,
    update(elapsed: number, events: readonly ActivityEvent[], poses: Record<Queue, Pose>, reducedMotion: boolean) {
      const active = activeSeats().filter(q => isWorking(poses[q])).length
      const sig = `${events.length}|${events.reduce((m, e) => Math.max(m, e.ts), 0)}|${active}`
      if (sig !== signature) {
        signature = sig
        recent = [...events].sort((a, b) => b.ts - a.ts).slice(0, BEATS)
        bars.count = recent.length
        bars.visible = recent.length > 0
        plate(sig, (c, w) => {
          c.fillStyle = '#6EE7B7'
          c.fillRect(0, 0, w, 8)
          c.fillStyle = '#EDEAE5'
          c.font = mono(700, 60)
          c.fillText(`${active} working`, 24, 84)
          c.font = mono(600, 32)
          c.textAlign = 'right'
          c.fillStyle = '#C9D3DE'
          c.fillText(recent.length ? `last ${recent.length} events` : 'no events yet', w - 24, 78)
          c.textAlign = 'left'
          c.font = mono(600, 34)
          CHANNELS.forEach((ch, i) => {
            const x = 24 + (i % 2) * 340, y = 146 + Math.floor(i / 2) * 50
            c.fillStyle = CHANNEL_COLOR[ch]
            c.fillRect(x, y - 24, 20, 20)
            c.fillStyle = '#C9D3DE'
            c.fillText(`${recent.filter(e => channelOf(e) === ch).length} ${ch.toLowerCase()}`, x + 34, y - 4)
          })
        })
      }
      recent.forEach((ev, i) => {
        // The front is +z; older events go round to the left
        const a = -(i / BEATS) * Math.PI * 2
        const c = CHANNELS.indexOf(channelOf(ev))
        const beat = i === 0 && !reducedMotion ? 1 + .18 * Math.sin(elapsed * 4) : 1
        const h = .24 * beat
        dummy.position.set(Math.sin(a) * .50, bandY(c) - .12 + h / 2, Math.cos(a) * .50)
        dummy.rotation.set(0, a, 0)
        dummy.scale.set(1, h, 1)
        dummy.updateMatrix()
        bars.setMatrixAt(i, dummy.matrix)
        bars.setColorAt(i, tint.set(CHANNEL_COLOR[channelOf(ev)]).multiplyScalar(i === 0 ? 1.25 : 1 - .55 * i / BEATS))
      })
      bars.instanceMatrix.needsUpdate = true
      bars.instanceColor!.needsUpdate = true
      ;(heart.material as T.MeshBasicMaterial).opacity = active ? Math.min(.6, .16 + .09 * active) * (reducedMotion ? 1 : .8 + .2 * Math.sin(elapsed * 2.2)) : 0
    },
    dispose: kit.own.dispose,
  }
}
