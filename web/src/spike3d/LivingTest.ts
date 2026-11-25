import * as T from 'three'
import type { OfficeLab, SkillEvidence, Task } from '../api'
import { cast, type Queue } from './Cast'
import { agentName, tally, trials, type Trial } from './labData'
import { CYAN, DIM, EDGE, MINT, RED, VIOLET, bell, code, livingKit, noise, eyebrow, plate, reseed, ringShape, sans } from './Living'
import { TOOL } from './names'
import type { MachineMaterials } from './Machines'

// --- Trust: one column of particles per agent and expert ---------------------------------

const COLUMNS = 7
const PER_COLUMN = 900

/** The pairs with most decided deliveries first; nothing decided is still shown, as dust. */
export const trustRows = (lab: OfficeLab | null): SkillEvidence[] => (lab?.trust ?? []).slice(0, COLUMNS)

/** What the columns will look like, for a board where nothing has been decided. Its title says it is an example. */
const EXAMPLE_ROWS: SkillEvidence[] = ([['claude', '', 22, .91, .72, .97], ['opencode', '', 14, .71, .45, .88], ['codex', '', 5, .80, .38, .96]] as const)
  .map(([agent, skill, decided, rate, lower, upper]) => ({ agent, skill, decided, rate, lower, upper, first_pass: Math.round(decided * rate), redos: 0, open: 0, median_seconds: null }))

/** Tall: accepted at the first attempt. Narrow: there is enough sample. Scattered: nobody knows yet. */
export function createTrust(parent: T.Group, anchor: T.Vector3, yaw: number, shared: MachineMaterials) {
  reseed(21)
  const kit = livingKit(parent, 'caos-oscilloscope-bench', anchor.toArray(), yaw)
  kit.body([
    { size: [4.5, .06, .9], at: [0, .44, 0] }, { size: [3.5, .30, .34], at: [0, .24, 0], radius: .06 }, 
  ], shared.obsidianMat)
  kit.edges([
    { geometry: new T.BoxGeometry(4.42, .008, .010), color: EDGE, at: [0, .474, .44] },
  ])
  const rate = { value: new Array<number>(COLUMNS).fill(0) }
  const spread = { value: new Array<number>(COLUMNS).fill(1) }
  const on = { value: new Array<number>(COLUMNS).fill(0) }
  const place = { value: new Array<number>(COLUMNS).fill(0) }
  const hue = { value: Array.from({ length: COLUMNS }, () => new T.Color(DIM)) }
  const head = `uniform float rate[${COLUMNS}]; uniform float spread[${COLUMNS}]; uniform float on[${COLUMNS}]; uniform float place[${COLUMNS}]; uniform vec3 hue[${COLUMNS}];`
  kit.cloud(COLUMNS * PER_COLUMN, i => ({ p: [Math.floor(i / PER_COLUMN), 0, 0], q: [noise(), bell(), bell(), .5 + noise()], s: .4 + noise() * .55, c: null }), `
    int k = int(p.x + .5); float r = rate[k]; float m = spread[k];
    float u = fract(q.x + t * .15 * q.w);
    float w = (m * .42 + .012) * (.14 + pow(max(0., u), 1.4));
    c = hue[k] * (on[k] > .5 ? .85 : .30);
    al = on[k] <= 0. ? 0. : (1. - u * .55) * smoothstep(0., .06, u) * smoothstep(1., .9, u);
    p = vec3(place[k] + q.y * w + sin(u * 9. + t * 1.7 + q.z * 3.) * w * .25, .48 + u * (on[k] > .5 ? r * 1.85 : .5), q.z * w);
  `, 11, { rate, spread, on, place, hue }, head)
  const cores = kit.instances(new T.CylinderGeometry(.004, .010, 1, 8).translate(0, .5, 0), new T.MeshBasicMaterial({ toneMapped: false }), COLUMNS)
  const halos = kit.instances(ringShape(1, .045), new T.MeshBasicMaterial({ toneMapped: false }), COLUMNS * 2)
  const labels = kit.labels(Array.from({ length: COLUMNS }, () => ({ at: [0, .27, 1.0] as [number, number, number], width: .60, ratio: .72, min: .028 })), 384)
  const title = kit.labels([{ at: [0, 2.82, 0], width: 1.5, ratio: .30, min: .056, cut: .34, far: 15 }], 768)
  const hitMesh = kit.hit('caos-oscilloscope-hit', [4.6, 2.6, 1.2], [0, 1.3, 0])
  const dummy = new T.Object3D()
  const tint = new T.Color()
  let signature: string | null = null
  const shown = new Array<number>(COLUMNS).fill(0)
  return {
    hitMesh,
    update(elapsed: number, lab: OfficeLab | null, examples: boolean, reducedMotion: boolean) {
      kit.clock.value = reducedMotion ? 12 : elapsed
      const real = trustRows(lab)
      const ghost = examples && lab !== null && !real.some(r => r.decided > 0)
      const rows = ghost ? EXAMPLE_ROWS : real
      const sig = JSON.stringify([lab === null, ghost, rows])
      const changed = sig !== signature
      if (changed) {
        signature = sig
        const n = Math.max(1, rows.length)
        for (let i = 0; i < COLUMNS; i++) {
          const r = rows[i]
          const x = (i - (n - 1) / 2) * .62
          const color = !r ? DIM : r.decided ? cast[r.agent as Queue]?.accent ?? CYAN : '#5E7890'
          place.value[i] = x
          on.value[i] = !r ? 0 : r.decided ? 1 : .2
          rate.value[i] = r?.decided ? r.rate : 0
          spread.value[i] = r?.decided ? Math.min(1, (r.upper - r.lower) / 2 * 1.6) : .5
          hue.value[i].set(color).multiplyScalar(ghost ? .45 : 1)
          labels.move(i, x, .27, 1.0)
          labels.set(i, r ? `${r.agent}|${r.skill}|${r.decided}|${r.rate}|${color}` : '', r ? (c, w, h) => {
            plate(c, w, h, color, .95)
            c.fillStyle = color
            c.font = sans(600, 92)
            c.fillText(r.decided ? `${Math.round(r.rate * 100)}` : '—', w / 2, 98)
            c.fillStyle = '#F2F8FF'
            c.font = sans(600, 50)
            c.fillText(agentName(r.agent ?? ''), w / 2, 164, w - 30)
            c.fillStyle = '#B4C8DA'
            c.font = sans(500, 40)
            c.fillText(r.skill || 'as itself', w / 2, 212, w - 30)
            c.fillText(r.decided ? `${r.decided} decided` : 'no sample', w / 2, 256, w - 30)
          } : null)
        }
        title.set(0, sig, (c, w, h) => {
          plate(c, w, h, MINT, .86)
          eyebrow(c, `${ghost ? 'EXAMPLE · ' : ''}${TOOL.osciloscopio.name.toUpperCase()}`, w / 2, 62, ghost ? '#8FA5BA' : MINT, 38)
          c.fillStyle = '#F2F8FF'
          c.font = sans(600, 68)
          c.fillText('First-try acceptance', w / 2, 136, w - 40)
          c.fillStyle = '#B4C8DA'
          c.font = sans(500, 42)
          c.fillText(lab === null ? 'not read' : ghost ? 'decide deliveries to see yours' : !rows.some(r => r.decided) ? 'nothing decided yet' : 'tall: accepted · narrow: enough sample', w / 2, 194, w - 40)
        })
      }
      let moving = changed
      for (let i = 0; i < COLUMNS; i++) {
        const target = rate.value[i] * 1.85
        const next = reducedMotion ? target : shown[i] + (target - shown[i]) * .08
        moving ||= Math.abs(next - shown[i]) > .0005
        shown[i] = next
      }
      if (!moving) return
      for (let i = 0; i < COLUMNS; i++) {
        const real = on.value[i] > .5
        dummy.rotation.set(0, 0, 0)
        dummy.position.set(place.value[i], .48, 0)
        dummy.scale.set(1, Math.max(.0001, shown[i]), 1)
        if (!real) dummy.scale.setScalar(.0001)
        dummy.updateMatrix()
        cores.setMatrixAt(i, dummy.matrix)
        cores.setColorAt(i, tint.copy(hue.value[i]).multiplyScalar(1.5))
        for (const [k, [y, r]] of [[.478, .15], [.48 + shown[i], .05 + spread.value[i] * .30]].entries()) {
          dummy.position.set(place.value[i], y, 0)
          dummy.scale.setScalar(on.value[i] > 0 && (k === 0 || real) ? r : .0001)
          dummy.updateMatrix()
          halos.setMatrixAt(i * 2 + k, dummy.matrix)
          halos.setColorAt(i * 2 + k, tint.copy(hue.value[i]).multiplyScalar(real ? 1.8 : .5))
        }
      }
      for (const mesh of [cores, halos]) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true }
    },
    dispose: kit.own.dispose,
  }
}

// --- Calibration: the same task, several blind runs per side -----------------------------

export const RUNS = 5
const SIDES = [{ s: -1, color: CYAN }, { s: 1, color: VIOLET }] as const

/** How far one run got, from the board's own states. */
export function runStage(task: Task | undefined): { reach: number; off: boolean; live: boolean } {
  if (!task) return { reach: 0, off: false, live: false }
  if (task.state === 'redo' || task.state === 'superseded' || (task.status === 'pending' && task.review === 'redo')) return { reach: 1, off: true, live: false }
  if (task.state === 'discarded') return { reach: 0, off: false, live: false }
  if (task.delivered || task.state === 'ok') return { reach: 1, off: false, live: false }
  if (task.status === 'sending') return { reach: .62, off: false, live: true }
  return { reach: .16, off: false, live: false }
}

/** Five runs a side, for a board with no comparison. Its labels say it is an example. */
const EXAMPLE_TRIAL: Trial = (() => {
  const run = (queue: string, state: Task['state'], id: number) => ({ id, text: '', queue, agent: queue, state, status: 'sent', skill: null, review: state, delivered: true }) as unknown as Task
  return { prompt: 'Example: explain the retry policy', a: [1, 1, 1, 1, 0].map((k, i) => run('claude', k ? 'ok' : 'redo', -1 - i)), b: [1, 0, 1, 0, 0].map((k, i) => run('haiku', k ? 'ok' : 'redo', -11 - i)) }
})()

/** Threads leave one task. Those accepted braid into their answer; a returned one breaks away in red. */
export function createCalibration(parent: T.Group, at: readonly [number, number, number], shared: MachineMaterials) {
  reseed(31)
  const kit = livingKit(parent, 'caos-ab-arena', at)
  kit.body([
    { size: [1.5, .06, .8], at: [0, .42, 0] }, { size: [.7, .34, .34], at: [0, .23, 0], radius: .06 },
  ], shared.obsidianMat)
  kit.edges([{ geometry: ringShape(.26, .008), color: '#DFF4FF', at: [0, .46, 0] }, { geometry: new T.BoxGeometry(1.42, .008, .010), color: EDGE, at: [0, .454, .39] }])
  kit.beam(.10, .30, .5, [0, .70, 0], '#BFE8FF', .5)
  const start = [0, .95, 0] as const
  const SEG = 72, RAD = 6
  const tube = (end: readonly [number, number, number], i: number, s: number, wide: number) => {
    const points: T.Vector3[] = []
    for (let k = 0; k <= 24; k++) {
      const u = k / 24, w = Math.sin(u * Math.PI) * wide, a = i / RUNS * Math.PI * 2 + u * 5.2 * s
      points.push(new T.Vector3(end[0] * u + Math.cos(a) * w * .35, start[1] + (end[1] - start[1]) * u ** .8 + Math.sin(a) * w, end[2] * u + Math.cos(a) * w))
    }
    return new T.TubeGeometry(new T.CatmullRomCurve3(points), SEG, .012, RAD)
  }
  const ends = SIDES.map(({ s }) => [s * 1.20, 1.85, 0] as const)
  const loose = (s: number, i: number) => [s * (.95 + .10 * i), .85 + .24 * i, .75 - .36 * i] as const
  const geometries: T.BufferGeometry[] = []
  SIDES.forEach(({ s }, side) => {
    for (let i = 0; i < RUNS; i++) {
      const good = tube(ends[side], i, s, .26), bad = tube(loose(s, i), i, s, .36)
      good.setAttribute('alt', bad.getAttribute('position'))
      good.setAttribute('run', new T.BufferAttribute(new Float32Array(good.getAttribute('position').count).fill(side * RUNS + i), 1))
      geometries.push(good)
    }
  })
  const merged = mergeRuns(geometries)
  const N = RUNS * 2
  const reach = { value: new Array<number>(N).fill(0) }
  const off = { value: new Array<number>(N).fill(0) }
  const live = { value: new Array<number>(N).fill(0) }
  kit.shine(merged, kit.light({ reach, off, live, red: { value: new T.Color(RED) }, a: { value: new T.Color(CYAN) }, b: { value: new T.Color(VIOLET) } }, `
    attribute vec3 alt; attribute float run; uniform float reach[${N}]; uniform float off[${N}]; uniform float live[${N}]; uniform vec3 red; uniform vec3 a; uniform vec3 b;
    varying float vU; varying float vR; varying float vL; varying vec3 vC;
    void main() {
      int k = int(run + .5); vU = uv.x; vR = reach[k]; vL = live[k];
      vC = off[k] > .5 ? red : (run < ${RUNS.toFixed(1)} - .5 ? a : b);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(mix(position, alt, off[k]), 1.);
    }`, `
    uniform float clock; varying float vU; varying float vR; varying float vL; varying vec3 vC;
    void main() {
      if (vU > vR) discard;
      float p = pow(fract(vU * 2. - clock * .3), 9.);
      float tip = smoothstep(.06, 0., vR - vU) * vL;
      gl_FragColor = vec4(vC * (.42 + 1.8 * p + 2.4 * tip), 1.);
    }`))
  const orbs = SIDES.map(({ color }, i) => {
    const mesh = kit.shine(new T.SphereGeometry(.17, 36, 28), kit.orbMaterial(color, 1))
    mesh.position.set(...ends[i])
    return mesh
  })
  const origin = kit.shine(new T.SphereGeometry(.11, 30, 22), kit.orbMaterial('#DFF2FF', 1))
  origin.position.set(...start)
  const busy = { value: new T.Vector2() }
  kit.cloud(700, i => ({ p: [...ends[i % 2]] as [number, number, number], q: [noise() * 6.283, bell() * .22 + .42, bell() * .16, .4 + noise() * .5], s: .4 + noise() * .4, c: new T.Color(SIDES[i % 2].color) }), `
    float w = p.x < 0. ? busy.x : busy.y; float an = q.x + t * q.w; p.x += cos(an) * q.y; p.z += sin(an) * q.y; p.y += q.z + sin(an * 2.) * .05; al = .75 * w;
  `, 9, { busy }, 'uniform vec2 busy;')
  const labels = kit.labels(SIDES.map(({ s }) => ({ at: [s * 1.20, 1.28, .30] as [number, number, number], width: .85, ratio: .52, min: .045 })), 512)
  const foot = kit.labels([{ at: [0, .40, .86], width: 1.05, ratio: .34, min: .048 }], 640)
  const hitMesh = kit.hit('caos-analysis-table-hit', [3.0, 2.4, 1.4], [0, 1.2, 0])
  return {
    hitMesh,
    update(elapsed: number, tasks: readonly Task[], examples: boolean, reducedMotion: boolean) {
      kit.clock.value = reducedMotion ? 8 : elapsed
      const own = trials(tasks)[0] ?? null
      const ghost = examples && !own
      const trial = own ?? (ghost ? EXAMPLE_TRIAL : null)
      SIDES.forEach(({ color }, side) => {
        const every = trial ? (side ? trial.b : trial.a) : []
        const runs = every.slice(-RUNS)   // five threads; the figures count every run
        const { accepted, decided: judged, all } = tally(every)
        const delivered = runs.filter(t => t.delivered).length
        for (let i = 0; i < RUNS; i++) {
          const k = side * RUNS + i, st = runStage(runs[i])
          const ease = reducedMotion ? 1 : .06
          reach.value[k] += (st.reach - reach.value[k]) * ease
          off.value[k] += ((st.off ? 1 : 0) - off.value[k]) * ease
          live.value[k] = st.live ? 1 : 0
        }
        orbs[side].scale.setScalar(runs.length ? .55 + .6 * (accepted || delivered * .5) / Math.max(1, runs.length) : .35)
        busy.value.setComponent(side, runs.length ? Math.min(1, .25 + delivered / Math.max(1, runs.length)) : 0)
        const who = runs[0]
        labels.set(side, `${trial?.prompt}|${accepted}|${judged}|${delivered}|${runs.length}|${who?.agent ?? who?.queue}|${who?.skill}`, (c, w, h) => {
          plate(c, w, h, color)
          c.fillStyle = color
          c.font = sans(600, 92)
          c.fillText(!runs.length ? '—' : judged ? `${accepted} of ${judged}` : `${delivered} of ${runs.length}`, w / 2, 100)
          c.fillStyle = '#F2F8FF'
          c.font = sans(600, 50)
          c.fillText(who ? `${agentName(who.agent ?? who.queue)}${who.skill ? ` · ${who.skill}` : ''}` : `side ${side ? 'B' : 'A'}`, w / 2, 170, w - 40)
          c.fillStyle = '#B4C8DA'
          c.font = sans(500, 44)
          c.fillText(!runs.length ? 'no trial yet' : judged ? `accepted${all > judged ? `, ${all - judged} open` : ''}` : delivered ? 'delivered' : 'running or queued', w / 2, 228, w - 40)
        })
      })
      foot.set(0, `${trial?.prompt ?? 'none'}|${ghost}`, (c, w, h) => {
        plate(c, w, h, '#DFF4FF')
        c.fillStyle = '#F2F8FF'
        c.font = sans(600, 54)
        c.fillText(ghost ? 'Example' : trial ? 'Same task, same rules' : 'No comparison yet', w / 2, 122)
        c.fillStyle = '#B4C8DA'
        c.font = sans(500, 40)
        c.fillText(trial ? trial.prompt : 'compare two agents', w / 2, 178, w - 40)
        eyebrow(c, TOOL['mesa-holografica'].name.toUpperCase(), w / 2, 60, CYAN, 34)
      })
    },
    dispose: kit.own.dispose,
  }
}

function mergeRuns(list: T.BufferGeometry[]): T.BufferGeometry {
  const out = new T.BufferGeometry()
  const position: number[] = [], alt: number[] = [], uv: number[] = [], run: number[] = [], index: number[] = []
  let base = 0
  for (const g of list) {
    position.push(...g.getAttribute('position').array)
    alt.push(...g.getAttribute('alt').array)
    uv.push(...g.getAttribute('uv').array)
    run.push(...g.getAttribute('run').array)
    index.push(...Array.from(g.index!.array, v => v + base))
    base += g.getAttribute('position').count
    g.dispose()
  }
  out.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  out.setAttribute('alt', new T.Float32BufferAttribute(alt, 3))
  out.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  out.setAttribute('run', new T.Float32BufferAttribute(run, 1))
  out.setIndex(index)
  return out
}

// --- Integrity: three open bands around a core ----------------------------------------

const GROUPS = [
  { key: 'pipeline', color: MINT, radius: 1.42, tilt: -.49 }, { key: 'board', color: CYAN, radius: .78, tilt: 0 }, { key: 'router', color: VIOLET, radius: 1.10, tilt: .49 },
] as const
const CELLS = 40
const SPARKS = 14

/** Each planted fault strikes its own cell. Caught: the cell answers with a ripple. Escaped: it goes through the hole, down to the core. */
export function createIntegrity(parent: T.Group, anchor: T.Vector3, yaw: number, shared: MachineMaterials) {
  reseed(41)
  const kit = livingKit(parent, 'caos-mutation-chamber', anchor.toArray(), yaw)
  const C = 1.72
  kit.body([{ size: [.62, .14, .62], at: [0, .12, 0], radius: .05 }, { size: [1.2, .04, 1.2], at: [0, .07, 0] }], shared.obsidianMat)
  kit.edges([{ geometry: ringShape(.24, .007), color: EDGE, at: [0, .20, 0] }])
  kit.beam(.16, .42, 1.1, [0, .72, 0], CYAN, .4)
  const hex = new T.Shape()
  for (let i = 0; i < 6; i++) hex[i ? 'lineTo' : 'moveTo'](Math.cos(i * Math.PI / 3) * .21, Math.sin(i * Math.PI / 3) * .21)
  const geometry = kit.own.keep(new T.ShapeGeometry(hex))
  const look = { value: Array.from({ length: CELLS }, () => new T.Vector4(0, 0, 0, 0)) }
  const cells = kit.own.keep(new T.InstancedMesh(geometry, kit.light({ look }, `
    uniform vec4 look[${CELLS}]; varying vec2 vXY; varying vec4 vL;
    void main() { vXY = position.xy; vL = look[gl_InstanceID]; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`, `
    uniform float clock; varying vec2 vXY; varying vec4 vL;
    float hexd(vec2 p) { p = abs(p); return max(p.y * .866 + p.x * .5, p.x); }
    void main() {
      float bad = step(1.5, vL.w), d = hexd(vXY) / .21;
      float e = smoothstep(.84, .98, d);
      float o = fract(vL.w * 7.31 + vL.x * 3.1);
      float t = fract(clock * .13 + float(int(vL.w * 1000.)) * .0137);
      float hit = exp(-t * 5.) * (1. - bad);
      float rip = exp(-pow((length(vXY) - t * .8) * 22., 2.)) * hit;
      float fill = (.07 + .10 * (1. - d) + .70 * hit * (1. - d) + 1.6 * rip) * (1. - bad);
      gl_FragColor = vec4(vL.xyz * (fill + e * (bad > .5 ? 1.9 + .6 * sin(clock * 6. + o) : .85)), 1.);
    }`), CELLS))
  cells.frustumCulled = false
  cells.userData.dynamic = true
  cells.renderOrder = 3
  kit.group.add(cells)
  const core = kit.shine(new T.IcosahedronGeometry(.28, 3), kit.orbMaterial('#E6F6FF', .9))
  core.position.set(0, C, 0)
  // The three tracks the cells stand on
  const track = (g: typeof GROUPS[number], lift: number) => Array.from({ length: 97 }, (_, i) => {
    const a = i / 96 * Math.PI * 2, px = Math.sin(a) * g.radius, pz = Math.cos(a) * g.radius
    return new T.Vector3(px, C + lift + pz * Math.sin(g.tilt) * .9 + px * Math.sin(g.tilt) * .55, pz * Math.cos(g.tilt))
  })
  kit.edges(GROUPS.flatMap(g => [-.25, .25].map(lift => ({ geometry: new T.TubeGeometry(new T.CatmullRomCurve3(track(g, lift), true), 140, .005, 5, true), color: g.color, at: [0, 0, 0] as [number, number, number] }))), .75)
  const wire = kit.shine(new T.IcosahedronGeometry(.42, 1), kit.own.keep(new T.MeshBasicMaterial({ color: '#8FD8FF', wireframe: true, transparent: true, opacity: .45, toneMapped: false })))
  wire.position.set(0, C, 0)
  const where = { value: Array.from({ length: CELLS }, () => new T.Vector4(0, -9, 0, 0)) }   // xyz of the cell, w: 0 none, 1 caught, 2 escaped
  const hue = { value: Array.from({ length: CELLS }, () => new T.Color()) }
  kit.cloud(CELLS * SPARKS, i => ({ p: [Math.floor(i / SPARKS), 0, 0], q: [noise(), bell(), bell(), i % SPARKS / SPARKS], s: .6 + noise() * .7, c: null }), `
    int k = int(p.x + .5); vec4 cell = where[k]; float id = p.x;
    float u = fract(t * .13 + id * .137 + .12);
    vec3 dir = normalize(cell.xyz - vec3(0., ${C.toFixed(2)}, 0.));
    vec3 from = cell.xyz + dir * 1.1 + vec3(q.y, q.z, q.y) * .06;
    float go = smoothstep(0., .12, u);
    p = mix(from, cell.xyz, go) + dir * q.w * .22 * (1. - go);
    c = vec3(.80, .90, 1.);
    al = cell.w <= 0. ? 0. : smoothstep(.02, .11, u) * .4;
    if (u > .12) {
      float k2 = (u - .12) * 4.;
      if (cell.w > 1.5) { p = mix(cell.xyz, vec3(0., ${C.toFixed(2)}, 0.), min(1., k2 * 1.3)) + vec3(q.y, q.z, -q.y) * .05; c = vec3(1., .25, .32) * 1.4; al *= 1. - smoothstep(.75, 1.2, k2); }
      else { p = cell.xyz + (dir * .5 + vec3(q.y, q.z, q.x - .5) * .8) * k2 * .7; c = hue[k]; al *= exp(-k2 * 2.6); }
    }
  `, 10, { where, hue }, `uniform vec4 where[${CELLS}]; uniform vec3 hue[${CELLS}];`)
  const label = kit.labels([{ at: [0, 3.36, 0], width: 1.25, ratio: .42, min: .060 }], 768)
  const foot = kit.labels([{ at: [0, .30, 1.42], width: 1.9, ratio: .12, min: .080, near: 14 }], 900)
  const hitMesh = kit.hit('caos-mutation-hit', [3.4, 3.2, 2.4], [0, 1.6, 0])
  const dummy = new T.Object3D()
  let signature: string | null = null
  let escapedCount = 0
  return {
    hitMesh,
    update(elapsed: number, lab: OfficeLab | null, reducedMotion: boolean) {
      kit.clock.value = reducedMotion ? 3 : elapsed
      wire.rotation.set(0, kit.clock.value * .3, kit.clock.value * .2)
      const items = lab?.mutation.total ? lab.mutation.items.slice(0, CELLS) : []
      const sig = `${lab === null}|${lab?.mutation.caught}/${lab?.mutation.total}|${items.map(i => i.status[0] + i.group[0]).join('')}`
      if (sig !== signature) {
        signature = sig
        escapedCount = lab ? lab.mutation.items.filter(i => i.status !== 'detectada').length || lab.mutation.total - lab.mutation.caught : 0
        let at = 0
        for (const g of GROUPS) {
          const mine = items.filter(i => i.group === g.key)
          mine.forEach((item, k) => {
            const az = (k + .5) / Math.max(1, mine.length) * Math.PI * 2 + g.tilt
            // A ring around the core, leaning to one side
            const px = Math.sin(az) * g.radius, pz = Math.cos(az) * g.radius
            const x = px, y = C + pz * Math.sin(g.tilt) * .9 + px * Math.sin(g.tilt) * .55, z = pz * Math.cos(g.tilt)
            const bad = item.status !== 'detectada'
            dummy.position.set(x, y, z)
            dummy.lookAt(x * 2, C + (y - C) * 2, z * 2)
            dummy.scale.setScalar(1)
            dummy.updateMatrix()
            cells.setMatrixAt(at, dummy.matrix)
            hue.value[at].set(bad ? RED : g.color)
            look.value[at].set(hue.value[at].r, hue.value[at].g, hue.value[at].b, bad ? 2 + at * .01 : .5 + at * .01)
            where.value[at].set(x, y, z, bad ? 2 : 1)
            at++
          })
        }
        cells.count = at
        cells.visible = at > 0
        cells.instanceMatrix.needsUpdate = true
        for (let i = at; i < CELLS; i++) where.value[i].set(0, -9, 0, 0)
        label.set(0, sig, (c, w, h) => {
          plate(c, w, h, escapedCount ? RED : MINT, .80)
          eyebrow(c, TOOL.mutacion.name.toUpperCase(), w / 2, 66, MINT, 40)
          c.fillStyle = '#F2F8FF'
          c.font = sans(600, 116)
          c.fillText(lab?.mutation.total ? `${lab.mutation.caught} / ${lab.mutation.total}` : '—', w / 2, 184)
          c.fillStyle = escapedCount ? RED : '#B4C8DA'
          c.font = sans(600, 60)
          c.fillText(lab === null ? 'not read' : !lab.mutation.total ? 'no report here' : escapedCount ? `${escapedCount} got through` : 'every fault caught', w / 2, 268)
        })
        foot.set(0, sig, items.length ? (c, w, h) => {
          plate(c, w, h, '#B4C8DA')
          c.textAlign = 'left'
          c.font = code(600, 36)
          let x = 34
          for (const g of GROUPS) {
            c.fillStyle = g.color
            c.fillRect(x, 40, 26, 26)
            c.fillStyle = '#F2F8FF'
            const text = `${g.key} ${lab!.mutation.groups[g.key]}`
            c.fillText(text, x + 36, 66)
            x += c.measureText(text).width + 62
          }
        } : null)
        const on = (core.material as T.ShaderMaterial).uniforms
        ;(on.col.value as T.Color).set(escapedCount ? '#FF9AA4' : items.length ? '#E6F6FF' : DIM)
        on.on.value = items.length ? .9 : .1
      }
    },
    dispose: kit.own.dispose,
  }
}
