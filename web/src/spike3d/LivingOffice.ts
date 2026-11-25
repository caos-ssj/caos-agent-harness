import * as T from 'three'
import type { ActivityEvent, OfficeLab, Task } from '../api'
import { CHANNELS, CHANNEL_COLOR, EVENT_LABEL, agentName, channelOf, titleOf } from './labData'
import { eyebrow, BLUE, CYAN, MINT, NEEDS, RED, SANS, VIOLET, code, livingKit, noise, plate, reseed, ringShape, sans } from './Living'
import { TOOL } from './names'
import { lit, mono, part, type MachineMaterials } from './Machines'
import { mergeBakedGeometries, mergeColoredParts } from './Batch'
import { deskTop } from './Typing'

/** The delivery on top of the pile. `added` and `removed` are lines of its diff; null = it has no file changes, or nobody read them. */
export interface OpenDelivery { id: number; added: number | null; removed: number | null }

const VOXELS = 420
const MOTES = 60
const PANE = { w: 1024, h: 1060, small: 520 }

/** Your office: the delivery floats open, what waits for you circles it in amber, and the panes around it say only what the board holds. */
export function createOffice(parent: T.Group, desk: readonly [number, number, number], shared: MachineMaterials) {
  reseed(71)
  // Local frame: you sit at the origin and look to -z
  const kit = livingKit(parent, 'caos-inbox-ring', [desk[0], 0, desk[2] + .66])
  kit.body([
    { size: [4.4, .05, 3.9], at: [0, .025, -.75], radius: .02 },
    { size: [1.5, .035, .30], at: [0, deskTop - .02, -.40], radius: .015 }, { size: [.70, .035, .34], at: [-.98, deskTop - .02, -.14], turn: [0, .75, 0], radius: .015 },
    { size: [.70, .035, .34], at: [.98, deskTop - .02, -.14], turn: [0, -.75, 0], radius: .015 },
    { size: [.10, deskTop - .06, .22], at: [-.66, (deskTop - .06) / 2 + .05, -.36] }, { size: [.10, deskTop - .06, .22], at: [.66, (deskTop - .06) / 2 + .05, -.36] },
  ], shared.obsidianMat).layers.enable(1)
  const seam = kit.shine(mergeBakedGeometries([
    part(new T.BoxGeometry(4.3, .008, .012), [0, .056, 1.18]), part(new T.BoxGeometry(4.3, .008, .012), [0, .056, -2.68]), part(new T.BoxGeometry(.012, .008, 3.86), [-2.15, .056, -.75]), part(new T.BoxGeometry(.012, .008, 3.86), [2.15, .056, -.75]),
    part(new T.BoxGeometry(1.46, .008, .010), [0, deskTop + .002, -.54]),
  ]), kit.own.keep(new T.MeshBasicMaterial({ color: CYAN, toneMapped: false })), 1)
  const CORE = [0, 1.62, -1.75] as const
  kit.edges([{ geometry: ringShape(.62, .010), color: CYAN, at: [0, .062, CORE[2]] }, { geometry: ringShape(.46, .004), color: CYAN, at: [0, .062, CORE[2]] }])
  kit.beam(.44, .74, 1.5, [0, .82, CORE[2]], CYAN, .26)
  const floor = kit.shine(new T.PlaneGeometry(4.3, 3.8).rotateX(-Math.PI / 2), kit.light({}, `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    uniform float clock; varying vec2 vUv;
    void main() {
      vec2 p = (vUv - vec2(.5, .76)) * vec2(4.3, 3.8); float d = length(p);
      float w = exp(-pow((fract(d * .55 - clock * .12) - .5) * 9., 2.)) * exp(-d * .75);
      vec2 g = abs(fract(p * 2.5) - .5); float l = smoothstep(.46, .5, max(g.x, g.y));
      gl_FragColor = vec4(vec3(.15, .6, .9) * (w * .30 + l * .05 * exp(-d * .4)), 1.);
    }`), 1)
  floor.position.set(0, .053, -.75)
  const voxels = kit.instances(new T.BoxGeometry(.040, .040, .040), new T.MeshBasicMaterial({ toneMapped: false }), VOXELS)
  const grain = Array.from({ length: VOXELS }, (_, i) => {
    const a = i * 2.39996, y = 1 - 2 * (i + .5) / VOXELS, r = Math.sqrt(1 - y * y)
    return [Math.cos(a) * r, y, Math.sin(a) * r, noise()] as const
  })
  const orbits = [.78, .92].map((r, i) => {
    const mesh = kit.shine(new T.TorusGeometry(r, .004, 6, 110), kit.own.keep(new T.MeshBasicMaterial({ color: new T.Color(CYAN).multiplyScalar(1.4), toneMapped: false })))
    mesh.position.set(...CORE)
    mesh.rotation.x = Math.PI / 2 + (i ? -.35 : .25)
    return mesh
  })
  const waiting = { value: 0 }
  const motes = { value: new T.Color(VIOLET) }
  kit.cloud(MOTES, i => ({ p: [...CORE] as [number, number, number], q: [i, noise(), noise(), 0], s: 1.9, c: null }), `
    float n = max(1., min(${MOTES}., waiting)); float a = q.x / n * 6.2832 + t * .12;
    p.x += cos(a) * 1.12; p.z += sin(a) * .80; p.y += .12 * sin(a * 3. + t * .6) + .06; al = q.x < waiting ? 1.3 : 0.; c = motes;
  `, 10, { waiting, motes }, 'uniform float waiting; uniform vec3 motes;')
  kit.cloud(200, () => ({ p: [0, 0, 0], q: [(noise() - .5) * 1.5, noise(), noise(), 0], s: .3 + noise() * .3, c: new T.Color(BLUE) }),
    'p = vec3(sin(q.x) * .92, 1.04 + q.y * .09 * sin(t + q.z * 20.), .10 - cos(q.x) * .92); al = .6;', 8)

  // Four panes, one texture: left, right, and two small ones above
  const canvas = document.createElement('canvas')
  canvas.width = PANE.w * 2
  canvas.height = PANE.h + PANE.small
  const ctx = canvas.getContext('2d')!
  const map = kit.own.keep(new T.CanvasTexture(canvas))
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  const sheets = [
    { u: 0, v: 0, w: PANE.w, h: PANE.h, width: 1.18, at: [-.80, 1.58], R: 2.25 },
    { u: PANE.w, v: 0, w: PANE.w, h: PANE.h, width: 1.18, at: [.80, 1.58], R: 2.25 },
    { u: 0, v: PANE.h, w: PANE.w, h: PANE.small, width: .98, at: [-.30, 2.46], R: 2.50 },
    { u: PANE.w, v: PANE.h, w: PANE.w, h: PANE.small, width: .98, at: [.30, 2.46], R: 2.50 },
  ] as const
  const panes = mergeBakedGeometries(sheets.map(s => {
    const height = s.width * s.h / s.w
    const g = new T.PlaneGeometry(s.width, height, 16, 1)
    const p = g.getAttribute('position'), uv = g.getAttribute('uv')
    for (let i = 0; i < p.count; i++) {
      p.setZ(i, (p.getX(i) / s.width * 2) ** 2 * .035)
      uv.setXY(i, (s.u + uv.getX(i) * s.w) / canvas.width, 1 - (s.v + (1 - uv.getY(i)) * s.h) / canvas.height)
    }
    const [a, y] = s.at
    return part(g, [Math.sin(a) * s.R, y, .25 - Math.cos(a) * s.R], [0, -a, 0])
  }))
  const glass = kit.own.keep(new T.ShaderMaterial({
    uniforms: { clock: kit.clock, map: { value: map } }, transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true, toneMapped: false,
    vertexShader: `varying vec2 vUv; varying float vD; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying float vD; void main() { vec4 c = texture2D(map, vUv); c.a *= smoothstep(2.0, 3.2, vD); if (c.a < .01) discard; gl_FragColor = c;
            #include <colorspace_fragment>
    }`,
  }))
  kit.shine(panes, glass, 8)
  const title = kit.labels([{ at: [0, 3.18, -1.9], width: 1.2, ratio: .36, min: .046 }], 768)
  const hitMesh = kit.hit('caos-delivery-tray-hit', [3.4, 2.2, 1.4], [0, 1.6, -1.6])
  const dummy = new T.Object3D()
  const tint = new T.Color()
  let signature: string | null = null

  function pane(i: number, edge: string, draw: (w: number, h: number) => void) {
    const s = sheets[i]
    ctx.save()
    ctx.beginPath(); ctx.rect(s.u, s.v, s.w, s.h); ctx.clip()
    ctx.clearRect(s.u, s.v, s.w, s.h)
    ctx.translate(s.u, s.v)
    ctx.textAlign = 'left'
    ctx.fillStyle = 'rgba(5, 13, 23, .93)'
    ctx.beginPath(); ctx.roundRect(8, 8, s.w - 16, s.h - 16, 26); ctx.fill()
    ctx.strokeStyle = edge
    ctx.globalAlpha = .45
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.globalAlpha = 1
    ctx.lineWidth = 8
    for (const [x, y, dx, dy] of [[14, 14, 1, 1], [s.w - 14, 14, -1, 1], [14, s.h - 14, 1, -1], [s.w - 14, s.h - 14, -1, -1]]) {
      ctx.beginPath(); ctx.moveTo(x + 70 * dx, y); ctx.lineTo(x, y); ctx.lineTo(x, y + 70 * dy); ctx.stroke()
    }
    draw(s.w, s.h)
    ctx.restore()
  }
  const say = (text: string, x: number, y: number, font: string, color: string, max?: number) => { ctx.font = font; ctx.fillStyle = color; ctx.fillText(text, x, y, max) }

  return {
    hitMesh,
    update(elapsed: number, input: { inbox: readonly Task[]; needsYou: number | null; running: number | null; queued: number | null; plan: { done: number; all: number } | null; lab: OfficeLab | null; open: OpenDelivery | null }, reducedMotion: boolean) {
      const t = reducedMotion ? 6 : elapsed
      kit.clock.value = t
      const n = input.needsYou ?? input.inbox.length
      // Amber is kept for who is stopped waiting for your answer; deliveries are counted in violet
      const asks = input.inbox.filter(x => x.state === 'person').length
      motes.value.set(asks ? NEEDS : VIOLET)
      waiting.value = Math.min(MOTES, n)
      ;(seam.material as T.MeshBasicMaterial).color.set(asks ? NEEDS : n ? VIOLET : CYAN).multiplyScalar(1.5)
      orbits.forEach((o, i) => { o.rotation.z = t * (i ? -.35 : .5) })
      const top = input.inbox.find(x => x.id === input.open?.id) ?? input.inbox[0] ?? null
      // Voxels: one part of the body per changed line, in its proportion. No file changes: a calm blue body.
      const added = top && input.open?.id === top.id ? input.open.added : null
      const removed = top && input.open?.id === top.id ? input.open.removed : null
      const changes = (added ?? 0) + (removed ?? 0)
      const share = changes ? Math.min(.6, .12 + changes / 400) : 0
      const green = changes ? share * (added ?? 0) / changes : 0
      for (let i = 0; i < VOXELS; i++) {
        const [x, y, z, h] = grain[i]
        const kind = h < green ? 1 : h < share ? 2 : 0
        const a = t * .25, X = x * Math.cos(a) - z * Math.sin(a), Z = x * Math.sin(a) + z * Math.cos(a)
        const r = !top ? .0001 : .40 * (.55 + .45 * ((h * 7.3) % 1)) + (kind === 1 ? .05 + .08 * (.5 + .5 * Math.sin(t * 1.1 + h * 40)) : kind === 2 ? .16 + .05 * Math.sin(t + h * 60) : 0)
        dummy.position.set(CORE[0] + X * r, CORE[1] + y * r, CORE[2] + Z * r)
        dummy.rotation.set(kind ? t * .5 : 0, a, 0)
        dummy.scale.setScalar(!top ? .0001 : kind ? 1.1 : .8)
        dummy.updateMatrix()
        voxels.setMatrixAt(i, dummy.matrix)
        voxels.setColorAt(i, tint.set(kind === 1 ? MINT : kind === 2 ? RED : CYAN).multiplyScalar(kind ? 1.25 : .18 + .30 * h))
      }
      voxels.instanceMatrix.needsUpdate = true
      voxels.instanceColor!.needsUpdate = true

      const row = top ? input.lab?.trust?.find(r => r.agent === (top.agent ?? top.queue) && r.skill === (top.skill ?? '')) ?? null : null
      const sig = JSON.stringify([n, asks, input.needsYou, input.inbox.slice(0, 5).map(x => [x.id, x.state, x.queue, x.agent, x.skill, x.text]), top?.id, top?.criteria, row, input.running, input.queued, input.plan, added, removed])
      if (sig === signature) return
      signature = sig
      title.set(0, `${n}|${asks}|${input.needsYou === null}`, (c, w, h) => {
        plate(c, w, h, asks ? NEEDS : n ? VIOLET : CYAN, .86)
        eyebrow(c, TOOL.tray.name.toUpperCase(), w / 2, 78, asks ? NEEDS : n ? VIOLET : CYAN, 38)
        c.fillStyle = '#F2F8FF'
        c.font = sans(600, 82)
        c.fillText(input.needsYou === null && !input.inbox.length ? '—' : n ? `${n} wait for you` : 'Nothing to decide', w / 2, 180, w - 40)
      })
      pane(0, asks ? NEEDS : n ? VIOLET : CYAN, (w) => {
        say(input.needsYou === null && !input.inbox.length ? '—' : String(n), 56, 220, sans(600, 210), asks ? NEEDS : n ? '#CFC1FF' : '#F2F8FF')
        ctx.font = sans(600, 210)
        const wide = ctx.measureText(String(n)).width
        say(input.needsYou === null && !input.inbox.length ? 'not read' : n ? 'wait for you' : 'all clear', 92 + wide, 210, sans(500, 66), '#D6E4F0', w - wide - 150)
        input.inbox.slice(0, 5).forEach((x, i) => {
          const y = 350 + i * 140
          if (x.id === top?.id) { ctx.fillStyle = 'rgba(167, 139, 250, .18)'; ctx.beginPath(); ctx.roundRect(32, y - 74, w - 64, 126, 16); ctx.fill() }
          say(`#${x.id}`, 56, y, code(600, 52), '#B4C8DA')
          say(titleOf(x, 34), 220, y - 8, sans(600, 54), '#F2F8FF', w - 280)
          say(`${agentName(x.agent ?? x.queue)}${x.skill ? ` · ${x.skill}` : ''}${x.state === 'verify' ? ' · needs proof' : ''}`, 220, y + 40, sans(400, 42), '#9DB8CF', w - 280)
        })
        if (n > 5) say(`and ${n - 5} more`, 56, 1030, sans(500, 42), '#9DB8CF')
      })
      pane(1, CYAN, (w) => {
        const who = top ? agentName(top.agent ?? top.queue) : null
        say(who ? `${who}${top!.skill ? ` as ${top!.skill}` : ''}` : 'Nothing open', 56, 120, sans(600, 74), '#F2F8FF', w - 110)
        say(row?.decided ? `${Math.round(row.rate * 100)}%` : '—', 56, 320, sans(600, 190), row?.decided ? CYAN : '#7E98B4')
        say(!top ? 'the inbox is empty' : row?.decided ? `accepted first try · ${row.decided} decided` : 'no sample for this pair yet', 56, 400, sans(400, 50), '#9DB8CF', w - 110)
        if (row?.decided) {   // its interval, drawn to scale
          ctx.fillStyle = '#1B2B3C'; ctx.fillRect(56, 452, w - 112, 10)
          ctx.fillStyle = CYAN; ctx.fillRect(56 + row.lower * (w - 112), 448, Math.max(8, (row.upper - row.lower) * (w - 112)), 18)
        }
        if (top) ([['Accept', 'A', MINT], ['Return', 'R', BLUE], ['Ask for proof', 'V', VIOLET]] as const).forEach(([name, key, color], i) => {
          const y = 540 + i * 158
          ctx.strokeStyle = color; ctx.lineWidth = 4
          ctx.beginPath(); ctx.roundRect(56, y, w - 112, 128, 20); ctx.stroke()
          say(name, 100, y + 84, sans(600, 60), color)
          say(key, w - 140, y + 84, code(600, 54), color)
        })
      })
      pane(2, MINT, (w) => {
        say('Must prove', 50, 92, sans(500, 54), '#9DB8CF')
        const words = (top ? top.criteria || 'no criteria set' : '—').split(/\s+/)
        let line = '', y = 190
        ctx.font = `600 66px ${SANS}`
        for (const word of words) {
          if (ctx.measureText(`${line} ${word}`).width > w - 110 && line) { say(line, 50, y, sans(600, 66), '#F2F8FF'); line = word; y += 84; if (y > 300) { line += '…'; break } } else line = line ? `${line} ${word}` : word
        }
        say(line, 50, y, sans(600, 66), '#F2F8FF', w - 100)
        say(changes ? `+${added} −${removed} lines` : top ? (added === null ? 'changes not read' : 'no file changes') : '', 50, 450, code(600, 56), changes ? MINT : '#9DB8CF')
      })
      pane(3, VIOLET, (w) => {
        say('In the room', 50, 92, sans(500, 54), '#9DB8CF')
        const cells: [string, string, string][] = [
          [input.running === null ? '—' : String(input.running), 'running', CYAN], [input.queued === null ? '—' : String(input.queued), 'queued', VIOLET],
          [input.plan ? `${input.plan.done}/${input.plan.all}` : '—', 'plan', MINT],
        ]
        cells.forEach(([v, name, color], i) => {
          say(v, 50 + i * (w - 80) / 3, 290, sans(600, 140), color, 290)
          say(name, 50 + i * (w - 80) / 3, 380, sans(400, 56), '#9DB8CF')
        })
      })
      map.needsUpdate = true
    },
    dispose: kit.own.dispose,
  }
}

// --- Memory: a ribbon of slates ----------------------------------------------------------

const SLATES = 72
const REVIEW: Record<string, string> = { ok: MINT, redo: RED, verify: BLUE, superseded: '#5E7890' }

/** One slate per delivery kept, newest first, flowing along a bent wall. Colour = what was decided about it. */
export function createMemory(parent: T.Group, anchor: T.Vector3, shared: MachineMaterials) {
  const kit = livingKit(parent, 'caos-trace-archive', [anchor.x, 0, anchor.z])
  // Three steps, so the oldest row is read over the newest
  kit.body([0, 1, 2].map(i => ({ size: [3.0, .06 + i * .34, .10] as [number, number, number], at: [0, .05 + (.06 + i * .34) / 2, .34 - i * .40] as [number, number, number], radius: .02 })), shared.obsidianMat)
  const material = kit.light({}, `
    varying vec2 vUv; varying vec3 vC; void main() { vUv = uv; vC = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`, `
    varying vec2 vUv; varying vec3 vC;
    void main() { vec2 d = min(vUv, 1. - vUv); float e = 1. - smoothstep(.02, .06, min(d.x, d.y)); float rows = step(.5, fract(vUv.y * 9.)) * step(.14, vUv.x) * step(vUv.x, .80) * step(.16, vUv.y) * step(vUv.y, .84);
      gl_FragColor = vec4(vC * (.10 + .95 * e + .22 * rows), 1.); }`)
  const slates = kit.instances(new T.PlaneGeometry(.24, .34), material, SLATES)
  const label = kit.labels([{ at: [0, 1.80, -.5], width: 1.1, ratio: .44, min: .058 }], 704)
  const hitMesh = kit.hit('caos-archive-hit', [3.2, 2.4, 1.2], [0, 1.2, 0])
  const dummy = new T.Object3D()
  const tint = new T.Color()
  let signature: string | null = null
  let count = 0
  return {
    hitMesh,
    update(tasks: readonly Task[], traceCount: number | null, readerPresent: boolean, elapsed: number, reducedMotion: boolean) {
      const kept = traceCount === null ? [] : tasks.filter(x => x.delivered && x.state !== 'discarded').sort((a, b) => b.id - a.id)
      const sig = `${traceCount}|${readerPresent}|${kept.map(x => `${x.id}${x.review ?? ''}`).join()}`
      if (sig !== signature) {
        signature = sig
        count = Math.min(SLATES, kept.length)
        slates.count = count
        slates.visible = count > 0
        for (let i = 0; i < count; i++) slates.setColorAt(i, tint.set(REVIEW[kept[i].review ?? ''] ?? VIOLET).multiplyScalar(i === 0 ? 1.6 : 1.05))
        slates.instanceColor!.needsUpdate = true
        const open = kept.filter(x => x.state === 'to_review' || x.state === 'verify').length, ok = kept.filter(x => x.review === 'ok').length
        label.set(0, sig, (c, w, h) => {
          c.fillStyle = 'rgba(6, 11, 18, .78)'
          c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, 16); c.fill()
          eyebrow(c, TOOL.archivo.name.toUpperCase(), w / 2, 70, VIOLET, 40)
          c.fillStyle = '#F2F8FF'
          c.font = sans(600, 92)
          c.fillText(traceCount === null ? '—' : `${traceCount} kept`, w / 2, 168, w - 40)
          c.fillStyle = '#B4C8DA'
          c.font = sans(500, 52)
          c.fillText(traceCount === null ? 'not read' : readerPresent ? 'being read' : traceCount ? `${ok} accepted · ${open} open` : 'no deliveries yet', w / 2, 246, w - 40)
        })
      }
      const t = reducedMotion ? 0 : elapsed
      for (let i = 0; i < count; i++) {
        const rowN = i % 3, col = Math.floor(i / 3), cols = Math.max(1, Math.ceil(count / 3))
        const u = cols === 1 ? 0 : col / (cols - 1) - .5
        const wave = Math.sin(t * .6 + col * .5 + rowN) * .03
        dummy.position.set(u * Math.min(2.8, cols * .30), .34 + rowN * .34 + wave * .4 + (i === 0 && readerPresent ? .30 : 0), .42 - rowN * .40)
        dummy.rotation.set(-.42, 0, 0)
        dummy.scale.setScalar(i === 0 ? 1.12 : 1)
        dummy.updateMatrix()
        slates.setMatrixAt(i, dummy.matrix)
      }
      slates.instanceMatrix.needsUpdate = true
    },
    dispose: kit.own.dispose,
  }
}

// --- Local models: dies on a board -------------------------------------------------------

const DIES = 3
const PLATES = 10
interface LocalState { name: string; online: boolean; working: number; pending: number; model?: string | null; needsYou?: boolean; simulated?: boolean }

/** One die per local model. Plates rise from it: bright ones run, dim ones wait. An empty socket stays empty. */
export function createDies(parent: T.Group, anchor: T.Vector3, shared: MachineMaterials) {
  const kit = livingKit(parent, 'caos-local-room', anchor.toArray())
  kit.body([
    ...[-1, 0, 1].map(i => ({ size: [.74, .14, .74] as [number, number, number], at: [i * 1.0, .12, -.10] as [number, number, number], radius: .03 })),
  ], shared.obsidianMat)
  const traces = [-1, 0, 1].flatMap(i => Array.from({ length: 7 }, (_, k) => lit(new T.BoxGeometry(.016, .006, .34 + (k % 3) * .05), '#2E6F8C', [i * 1.0 - .27 + k * .09, .058, .50])))
  kit.add(mergeColoredParts(traces), kit.own.keep(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false })))
  kit.edges([-1, 0, 1].flatMap(i => [[0, .37], [0, -.37]].map(([dx, dz]) => ({ geometry: new T.BoxGeometry(.74, .008, .010), color: CYAN, at: [i * 1.0 + dx, .192, -.10 + dz] as [number, number, number] }))), .8)
  const plates = kit.instances(new T.BoxGeometry(.50, .030, .50), new T.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: .88 }), DIES * PLATES)
  const labels = kit.labels([-1, 0, 1].map(i => ({ at: [i * 1.0, .30, .72] as [number, number, number], width: .80, ratio: .44, min: .036 })), 448)
  const hitMesh = kit.hit('caos-local-room-hit', [3.4, 1.8, 1.8], [0, .9, 0])
  const dummy = new T.Object3D()
  const tint = new T.Color()
  const hues = [CYAN, VIOLET, BLUE]
  return {
    hitMesh,
    update(servers: readonly LocalState[], elapsed: number, reducedMotion: boolean, sim: boolean) {
      for (let i = 0; i < DIES; i++) {
        const st = servers[i]
        const empty = !st && !sim
        const working = sim && !st?.simulated ? (i === 0 ? 2 : 1) : st?.working ?? 0
        const pending = sim && !st?.simulated ? (i === 2 ? 2 : 1) : st?.pending ?? 0
        const on = sim || Boolean(st?.online)
        const needs = Boolean(st?.needsYou)
        const hue = needs ? NEEDS : hues[i]
        const bright = Math.min(PLATES, working * 2), all = empty ? 0 : Math.min(PLATES, Math.max(on ? 1 : 0, bright + pending))
        for (let k = 0; k < PLATES; k++) {
          dummy.position.set((i - 1) * 1.0, .235 + k * .115 + (k < bright && !reducedMotion ? Math.sin(elapsed * 2 + k) * .012 : 0), -.10)
          dummy.rotation.set(0, k * .10 + (k < bright && !reducedMotion ? elapsed * .25 : 0), 0)
          dummy.scale.setScalar(k < all ? 1 - k * .035 : .0001)
          dummy.updateMatrix()
          plates.setMatrixAt(i * PLATES + k, dummy.matrix)
          plates.setColorAt(i * PLATES + k, tint.set(hue).multiplyScalar(k < bright ? 1.3 : .32))
        }
        const name = empty ? (i ? '' : 'No local model') : st?.model ?? st?.name ?? 'Simulated'
        const line = empty ? (i ? '' : 'install one with Ollama') : needs ? 'needs you' : working + pending ? `${working} running · ${pending} queued` : on ? 'ready' : 'off'
        labels.set(i, `${name}|${line}|${hue}|${st?.simulated || (sim && !st)}`, name ? (c, w, h) => {
          c.fillStyle = 'rgba(6, 11, 18, .82)'
          c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, 14); c.fill()
          c.fillStyle = empty ? '#B4C8DA' : '#F2F8FF'
          c.font = sans(600, 50)
          c.fillText(name, w / 2, 94, w - 30)
          c.fillStyle = needs ? NEEDS : '#B4C8DA'
          c.font = sans(500, 38)
          c.fillText(line, w / 2, 148, w - 30)
          if (i === 0) eyebrow(c, TOOL.local.name.toUpperCase(), w / 2, 44, VIOLET, 24)
          if (st?.simulated || (sim && !st)) { c.fillStyle = hue; c.font = mono(600, 26); c.fillText('SIMULATED', w / 2, 184) }
        } : null)
      }
      plates.instanceMatrix.needsUpdate = true
      plates.instanceColor!.needsUpdate = true
    },
    dispose: kit.own.dispose,
  }
}

// --- Timeline: four lanes of light -------------------------------------------------------

/** Draws the lanes on the sheet of the wall: one mark per event, its lane says where it came from. */
export function drawTimeline(c: CanvasRenderingContext2D, W: number, H: number, events: readonly ActivityEvent[], review: number | null) {
  c.textAlign = 'left'
  c.fillStyle = '#050A12'
  c.fillRect(0, 0, W, H)
  const list = [...events].sort((a, b) => a.ts - b.ts)
  const x0 = 330, x1 = W - 70, y0 = 120, step = (H - 260) / CHANNELS.length
  c.fillStyle = '#F2F8FF'
  c.font = sans(600, 46)
  c.fillText(TOOL['muro-curvo'].name, 44, 70)
  c.textAlign = 'right'
  c.fillStyle = '#9DB8CF'
  c.font = sans(500, 36)
  c.fillText(list.length ? `last ${list.length} events` : 'no events yet', W - 50, 68)
  c.textAlign = 'left'
  const first = list[0]?.ts ?? 0, span = Math.max(1, (list[list.length - 1]?.ts ?? 1) - first)
  CHANNELS.forEach((ch, i) => {
    const y = y0 + (i + .5) * step
    c.fillStyle = CHANNEL_COLOR[ch]
    c.font = sans(600, 38)
    c.fillText({ BOARD: 'Tasks', RUNS: 'Delegations', LOCAL: 'Local', GATE: 'Deliveries' }[ch], 44, y + 12)
    c.fillStyle = '#16283A'
    c.fillRect(x0, y - 1, x1 - x0, 3)
    for (const ev of list) {
      if (channelOf(ev) !== ch) continue
      const x = x0 + (ev.ts - first) / span * (x1 - x0)
      c.globalAlpha = ev === list[list.length - 1] ? 1 : .78
      c.fillStyle = CHANNEL_COLOR[ch]
      c.fillRect(x - 4, y - 24, 8, 48)
    }
    c.globalAlpha = 1
  })
  const last = list[list.length - 1]
  if (last) {
    c.fillStyle = CHANNEL_COLOR[channelOf(last)]
    c.fillRect(44, H - 108, 8, 72)
    c.fillStyle = '#F2F8FF'
    c.font = sans(600, 40)
    c.fillText(`${agentName(last.agent)} ${EVENT_LABEL[last.kind]} #${last.task_id}`, 72, H - 74, W * .42)
    c.fillStyle = '#9DB8CF'
    c.font = sans(400, 34)
    c.fillText(last.text, 72, H - 34, W * .62)
  }
  if (review) {
    c.textAlign = 'right'
    c.fillStyle = '#CFC1FF'
    c.font = sans(600, 56)
    c.fillText(`${review} wait for you`, W - 50, H - 50)
    c.textAlign = 'left'
  }
}
