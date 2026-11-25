import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { OfficeOrchestration } from '../api'
import { cast, queues, type FigureState, type Queue } from './Cast'
import type { AgentLink } from './labData'
import { brainReserve, consoleCenter } from './LabLayout'

type Vec = [number, number, number]
const COUNT = queues.length

/** Each agent owns one anatomical region. It lights up only while that agent works. */
export const BRAIN_REGIONS: Record<Queue, { region: string; duty: string }> = {
  person: { region: 'Prefrontal cortex', duty: 'decides' },
  claude: { region: 'Frontal lobe', duty: 'builds' },
  codex: { region: 'Parietal lobe', duty: 'integrates systems' },
  haiku: { region: 'Posterior parietal', duty: 'cross-checks' },
  opencode: { region: 'Occipital lobe', duty: 'reads and explores' },
  agy: { region: 'Temporal lobe', duty: 'writes' },
  pickle: { region: 'Cerebellum', duty: 'verifies' },
}

/** x: lateral (either side), y: up, z: front. Pure, so the anatomy is testable. */
export function brainRegion(x: number, y: number, z: number): Queue {
  if (y < -.10 && z < -.17 && Math.abs(x) < .30) return 'pickle'
  if (z < -.31) return 'opencode'
  if (y < -.075 + .16 * z && Math.abs(x) > .12 && z < .34) return 'agy'
  if (z > .26) return 'person'
  if (z > .03) return 'claude'
  if (z > -.14) return 'codex'
  return 'haiku'
}

/** 0 = resting, 1 = working. Attention is not work: it never lights the cortex. */
export function regionLevel(state: FigureState | undefined): number {
  if (state?.pose === 'working' || state?.pose === 'research') return 1
  return state?.pose === 'idle' ? .18 : 0
}

// --- Anatomy -------------------------------------------------------------------------------

const hash = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647 ^ 0x5bd1e995)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295 * 2 - 1
}
const fade = (t: number) => t * t * (3 - 2 * t)
const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** Deterministic value noise in [-1, 1]: the same brain on every load. */
function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z)
  const fx = fade(x - ix), fy = fade(y - iy), fz = fade(z - iz)
  const row = (dy: number, dz: number) => mix(hash(ix, iy + dy, iz + dz), hash(ix + 1, iy + dy, iz + dz), fx)
  return mix(mix(row(0, 0), row(1, 0), fy), mix(row(0, 1), row(1, 1), fy), fz)
}

const ellipsoid = (p: Vec, c: Vec, r: Vec) => {
  const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2]
  return (Math.hypot(x, y, z) - 1) * Math.min(r[0], r[1], r[2])
}
const join = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * .25
}

/** Right-hand hemisphere (x > 0). Left one mirrors it with its own folds. */
function hemisphere(p: Vec): number {
  let d = ellipsoid(p, [.165, .085, -.03], [.255, .270, .420])
  d = join(d, ellipsoid(p, [.150, .060, .270], [.200, .215, .235]), .10)
  d = join(d, ellipsoid(p, [.125, .030, -.330], [.165, .185, .185]), .10)
  // The narrow blend leaves the lateral (Sylvian) fissure open above the temporal lobe
  d = join(d, ellipsoid(p, [.255, -.165, .075], [.130, .112, .265]), .035)
  return Math.max(d, .011 - p[0])
}

const GYRUS = 7.9

/** 0 on a gyrus crown, 1 at the bottom of a sulcus. */
function sulcus(x: number, y: number, z: number, seed: number): number {
  const wx = noise(x * 3.1 + seed, y * 3.1, z * 3.1) * .16
  const wy = noise(x * 3.1, y * 3.1 + seed + 7.3, z * 3.1) * .16
  const wz = noise(x * 3.1, y * 3.1, z * 3.1 + seed + 13.7) * .16
  const a = Math.abs(noise((x + wx) * GYRUS + seed, (y + wy) * GYRUS, (z + wz) * GYRUS))
  const b = Math.abs(noise((x - wy) * GYRUS * 1.7 + 21 + seed, (y - wz) * GYRUS * 1.7, (z - wx) * GYRUS * 1.7))
  const main = 1 - T.MathUtils.smoothstep(a, .015, .20)
  const minor = 1 - T.MathUtils.smoothstep(b, .02, .20)
  return Math.max(main, minor * .56)
}

interface Part {
  position: number[]
  fold: number[]
  region: number[]
  index: number[]
}

/** Wraps a lat/long grid and projects every ray onto the solid. */
function wrap(
  rows: number, columns: number,
  project: (direction: Vec) => Vec,
  finish: (p: Vec, direction: Vec) => { p: Vec; fold: number; region: Queue },
  flip: boolean,
): Part {
  const part: Part = { position: [], fold: [], region: [], index: [] }
  for (let r = 0; r <= rows; r++) {
    const lat = Math.PI * (r / rows - .5)
    for (let c = 0; c <= columns; c++) {
      const lon = 2 * Math.PI * (c % columns) / columns
      const d: Vec = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)]
      const out = finish(project(d), d)
      part.position.push(...out.p)
      part.fold.push(out.fold)
      part.region.push(queues.indexOf(out.region))
    }
  }
  const stride = columns + 1
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const a = r * stride + c, b = a + 1, d = a + stride, e = d + 1
    if (flip) part.index.push(a, d, b, b, d, e)
    else part.index.push(a, b, d, b, e, d)
  }
  return part
}

function toGeometry(part: Part): T.BufferGeometry {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(part.position, 3))
  g.setAttribute('fold', new T.Float32BufferAttribute(part.fold, 1))
  g.setAttribute('region', new T.Float32BufferAttribute(part.region, 1))
  g.setIndex(part.index)
  g.computeVertexNormals()
  return g
}

export function buildCortex(): T.BufferGeometry {
  const parts: T.BufferGeometry[] = []
  for (const side of [1, -1] as const) {
    const origin: Vec = [.15, -.01, 0]
    parts.push(toGeometry(wrap(112, 160, d => {
      // Bisect from outside in: the farthest point of the solid along this ray
      let far = .85
      let near = 0
      const at = (t: number): Vec => [origin[0] + d[0] * t, origin[1] + d[1] * t, origin[2] + d[2] * t]
      for (let t = far; t > 0; t -= .03) {
        if (hemisphere(at(t)) < 0) { near = t; far = t + .03; break }
      }
      for (let i = 0; i < 9; i++) {
        const m = (near + far) / 2
        if (hemisphere(at(m)) < 0) near = m
        else far = m
      }
      return at(near)
    }, (p, d) => {
      const medial = p[0] < .016
      const fold = sulcus(p[0], p[1], p[2], side > 0 ? 0 : 41.3)
      const depth = medial ? 0 : .040 * fold - .010 * (1 - fold)
      return {
        p: [side * Math.max(.011, p[0] - d[0] * depth), p[1] - d[1] * depth, p[2] - d[2] * depth],
        fold: medial ? .85 : fold,
        // Borders follow the folds instead of straight slices
        region: brainRegion(p[0], p[1] + .07 * noise(p[0] * 9, p[1] * 9, p[2] * 9 + 3), p[2] + .10 * noise(p[0] * 7 + 5, p[1] * 7, p[2] * 7)),
      }
    }, side < 0)))
    // Cerebellum: thin horizontal folia
    const c: Vec = [.105, -.235, -.315]
    parts.push(toGeometry(wrap(52, 56, d => [c[0] + d[0] * .150, c[1] + d[1] * .112, c[2] + d[2] * .150], (p, d) => {
      const fold = .5 + .5 * Math.cos((p[1] + .05 * p[2]) * 190)
      const depth = .011 * fold
      return { p: [side * Math.max(.006, p[0] - d[0] * depth), p[1] - d[1] * depth, p[2] - d[2] * depth], fold, region: 'pickle' }
    }, side < 0)))
  }
  // Brainstem
  const stem = new T.TubeGeometry(new T.CatmullRomCurve3([
    new T.Vector3(0, -.10, -.10), new T.Vector3(0, -.24, -.15), new T.Vector3(0, -.40, -.205), new T.Vector3(0, -.50, -.215),
  ]), 14, .058, 14, false)
  const n = stem.getAttribute('position').count
  stem.deleteAttribute('uv')
  stem.setAttribute('fold', new T.Float32BufferAttribute(new Array(n).fill(.4), 1))
  stem.setAttribute('region', new T.Float32BufferAttribute(new Array(n).fill(queues.indexOf('pickle')), 1))
  parts.push(stem)
  const merged = mergeGeometries(parts, false)
  parts.forEach(p => p.dispose())
  if (!merged) throw new Error('brain: incompatible geometry')
  return merged
}

interface GraphNode { p: T.Vector3; n: T.Vector3; region: number; hub: boolean }

/** Picks spread-out gyrus crowns, links each to its nearest neighbours and promotes one hub per region and side. */
export function buildGraph(cortex: T.BufferGeometry) {
  const position = cortex.getAttribute('position')
  const normal = cortex.getAttribute('normal')
  const fold = cortex.getAttribute('fold')
  const region = cortex.getAttribute('region')
  const GAP = .062
  const cell = (v: number) => Math.floor(v / GAP)
  const grid = new Map<string, number[]>()
  const nodes: GraphNode[] = []
  const around = (p: T.Vector3, rings: number): number[] => {
    const out: number[] = []
    for (let x = -rings; x <= rings; x++) for (let y = -rings; y <= rings; y++) for (let z = -rings; z <= rings; z++) {
      out.push(...(grid.get(`${cell(p.x) + x},${cell(p.y) + y},${cell(p.z) + z}`) ?? []))
    }
    return out
  }
  const p = new T.Vector3()
  for (let k = 0, i = 0; k < position.count; k++) {
    i = (i + 7919) % position.count
    if (fold.getX(i) > .30 || Math.abs(position.getX(i)) < .035 || position.getY(i) < -.36) continue
    p.fromBufferAttribute(position, i)
    if (around(p, 1).some(j => nodes[j].p.distanceTo(p) < GAP)) continue
    const n = new T.Vector3().fromBufferAttribute(normal, i)
    const key = `${cell(p.x)},${cell(p.y)},${cell(p.z)}`
    grid.set(key, [...(grid.get(key) ?? []), nodes.length])
    nodes.push({ p: p.clone(), n, region: Math.round(region.getX(i)), hub: false })
  }
  const seen = new Set<string>()
  const edges: [number, number][] = []
  nodes.forEach((node, i) => {
    around(node.p, 3)
      .filter(j => j !== i && nodes[j].p.x * node.p.x > 0)
      .map(j => [j, nodes[j].p.distanceTo(node.p)] as const)
      .filter(([, d]) => d < GAP * 2.6)
      .sort((a, b) => a[1] - b[1])
      .slice(0, 3)
      .forEach(([j]) => {
        const key = i < j ? `${i}-${j}` : `${j}-${i}`
        if (seen.has(key)) return
        seen.add(key)
        edges.push([i, j])
      })
  })
  const hubs = new Map<string, GraphNode>()
  for (let id = 0; id < COUNT; id++) for (const side of [-1, 1]) {
    const mine = nodes.filter(n => n.region === id && Math.sign(n.p.x) === side)
    if (!mine.length) continue
    const center = mine.reduce((sum, n) => sum.add(n.p), new T.Vector3()).divideScalar(mine.length)
    center.x += side * .12
    const hub = mine.reduce((best, n) => (n.p.distanceTo(center) < best.p.distanceTo(center) ? n : best))
    // Lift the hub and its mesh node off the surface so the long fibres start clear of the folds
    hub.hub = true
    hub.p.addScaledVector(hub.n, .020)
    hubs.set(`${id}:${side}`, hub)
  }
  nodes.forEach(n => { if (!n.hub) n.p.addScaledVector(n.n, .007) })
  return { nodes, edges, hubs }
}

const SCALE = 1.46

export function makeBrain(parent: T.Group) {
  const group = new T.Group()
  group.userData.dynamic = true
  group.position.set(...brainReserve)
  group.scale.setScalar(.72)
  parent.add(group)

  const clock = { value: 0 }
  const pixelRatio = { value: 1 }
  const level = { value: new Array<number>(COUNT).fill(0) }
  const target = new Array<number>(COUNT).fill(0)
  const hue = { value: queues.map(q => new T.Color(cast[q].accent)) }

  // 1 draw call: solid holographic cortex
  const cortexGeo = buildCortex()
  const cortexMat = new T.ShaderMaterial({
    uniforms: { clock, level, hue },
    transparent: true,
    toneMapped: false,
    vertexShader: `
      attribute float fold;
      attribute float region;
      uniform float level[${COUNT}];
      uniform vec3 hue[${COUNT}];
      varying float vFold;
      varying float vLevel;
      varying vec3 vHue;
      varying vec3 vNormalView;
      varying vec3 vView;
      varying vec3 vLocal;
      void main() {
        int id = int(region + .5);
        vLevel = level[id];
        vHue = hue[id];
        vFold = fold;
        vLocal = position;
        vNormalView = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float clock;
      varying float vFold;
      varying float vLevel;
      varying vec3 vHue;
      varying vec3 vNormalView;
      varying vec3 vView;
      varying vec3 vLocal;
      void main() {
        vec3 n = normalize(vNormalView);
        float facing = clamp(dot(n, normalize(vView)), 0., 1.);
        float rim = pow(1. - facing, 3.);
        float lamp = clamp(dot(n, normalize(vec3(-.42, .78, .46))), 0., 1.);
        float crown = 1. - smoothstep(.05, .62, vFold);
        float groove = smoothstep(.45, .95, vFold);
        // Resting tissue: dark smoked glass, gyri barely lit, grooves almost black
        vec3 color = mix(vec3(.004, .012, .022), vec3(.018, .058, .088), crown) * (.35 + 1.1 * lamp);
        color += vec3(.10, .34, .46) * crown * lamp * lamp * .30;
        color += vec3(.55, .85, 1.) * pow(lamp, 26.) * crown * .22;
        color += vec3(.16, .52, .70) * rim * .60;
        // A working region: light runs along its gyri in a wave; grooves stay dark so the folds read
        float wave = pow(max(0., cos(vLocal.z * 11. - clock * 2.1 + vLocal.y * 6.)), 4.);
        float breath = .82 + .18 * sin(clock * 1.7 + vLocal.z * 4.);
        vec3 hot = vHue * vHue;
        color += hot * vLevel * (crown * (.10 + .30 * lamp) * breath + crown * wave * .34 + rim * .30 + (1. - groove) * .035);
        color += mix(hot, vec3(1.), .35) * vLevel * crown * pow(lamp, 9.) * .22;
        color *= .93 + .07 * sin(vLocal.y * 260. - clock * 3.);
        // The brainstem dissolves into the projector beam
        float alpha = .95 * smoothstep(-.50, -.37, vLocal.y);
        gl_FragColor = vec4(color, alpha);
        #include <colorspace_fragment>
      }`,
  })
  const cortex = new T.Mesh(cortexGeo, cortexMat)
  cortex.scale.setScalar(SCALE)
  cortex.renderOrder = 4
  group.add(cortex)

  // Neural graph: nodes seated on the gyri, each one linked to its nearest neighbours
  const graph = buildGraph(cortexGeo)
  const nodeGeo = new T.BufferGeometry()
  nodeGeo.setAttribute('position', new T.Float32BufferAttribute(graph.nodes.flatMap(n => n.p.toArray()), 3))
  nodeGeo.setAttribute('seed', new T.Float32BufferAttribute(graph.nodes.map((_, i) => (i * .61803398875) % 1), 1))
  nodeGeo.setAttribute('region', new T.Float32BufferAttribute(graph.nodes.map(n => n.region), 1))
  nodeGeo.setAttribute('hub', new T.Float32BufferAttribute(graph.nodes.map(n => (n.hub ? 1 : 0)), 1))
  const nodeMat = new T.ShaderMaterial({
    uniforms: { clock, pixelRatio, level, hue },
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false,
    vertexShader: `
      attribute float seed;
      attribute float region;
      attribute float hub;
      uniform float clock;
      uniform float pixelRatio;
      uniform float level[${COUNT}];
      uniform vec3 hue[${COUNT}];
      varying float vStrength;
      varying vec3 vColor;
      void main() {
        int id = int(region + .5);
        float lit = level[id];
        float fire = pow(max(0., sin(clock * (1.1 + 1.7 * seed) + seed * 43.)), 14.);
        vStrength = mix(.42 + .30 * fire + lit * .35, 1., hub);
        vColor = mix(mix(vec3(.55, .86, 1.), hue[id], .35 + .4 * lit), mix(hue[id], vec3(1.), .35), hub);
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        gl_PointSize = pixelRatio * clamp(mix(17. + 14. * fire, 64., hub) / -mv.z, 1.6, mix(6., 20., hub));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying float vStrength;
      varying vec3 vColor;
      void main() {
        vec2 d = 2. * gl_PointCoord - 1.;
        float r = dot(d, d);
        float a = max(0., 1. - r);
        gl_FragColor = vec4(mix(vColor, vec3(1.), smoothstep(.35, 0., r) * .7), a * vStrength);
        #include <colorspace_fragment>
      }`,
  })
  const nodesMesh = new T.Points(nodeGeo, nodeMat)
  nodesMesh.scale.setScalar(SCALE)
  nodesMesh.renderOrder = 6
  group.add(nodesMesh)

  // 1 draw call: every synapse of the graph, with a pulse that runs along it while its region works
  const synapseGeo = new T.BufferGeometry()
  {
    const position: number[] = [], along: number[] = [], region: number[] = [], seed: number[] = []
    graph.edges.forEach(([i, j], k) => {
      const a = graph.nodes[i], b = graph.nodes[j]
      const mid = a.p.clone().add(b.p).multiplyScalar(.5).add(a.n.clone().add(b.n).multiplyScalar(.008))
      for (const [p, t, id] of [[a.p, 0, a.region], [mid, .5, a.region], [mid, .5, b.region], [b.p, 1, b.region]] as const) {
        position.push(p.x, p.y, p.z)
        along.push(t)
        region.push(id)
        seed.push((k * .7548776662) % 1)
      }
    })
    synapseGeo.setAttribute('position', new T.Float32BufferAttribute(position, 3))
    synapseGeo.setAttribute('along', new T.Float32BufferAttribute(along, 1))
    synapseGeo.setAttribute('region', new T.Float32BufferAttribute(region, 1))
    synapseGeo.setAttribute('seed', new T.Float32BufferAttribute(seed, 1))
  }
  const synapseMat = new T.ShaderMaterial({
    uniforms: { clock, level, hue },
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false,
    vertexShader: `
      attribute float along;
      attribute float region;
      attribute float seed;
      uniform float level[${COUNT}];
      uniform vec3 hue[${COUNT}];
      varying float vAlong;
      varying float vSeed;
      varying float vLit;
      varying vec3 vHue;
      void main() {
        int id = int(region + .5);
        vLit = level[id];
        vHue = hue[id];
        vAlong = along;
        vSeed = seed;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform float clock;
      varying float vAlong;
      varying float vSeed;
      varying float vLit;
      varying vec3 vHue;
      void main() {
        float t = fract(clock * (.22 + .2 * vSeed) + vSeed * 7.);
        float pulse = exp(-pow((vAlong - t) * 9., 2.));
        vec3 base = mix(vec3(.36, .74, .92), vHue, .30 + .45 * vLit);
        gl_FragColor = vec4(mix(base, vec3(1.), pulse * .6), .30 + .26 * vLit + pulse * (.16 + .55 * vLit));
        #include <colorspace_fragment>
      }`,
  })
  const synapses = new T.LineSegments(synapseGeo, synapseMat)
  synapses.scale.setScalar(SCALE)
  synapses.renderOrder = 5
  group.add(synapses)

  // 1 draw call: long fibres between the hubs of every pair of regions. Thickness of light = delegations on the board
  const pairs: [number, number][] = []
  for (let i = 0; i < COUNT; i++) for (let j = i + 1; j < COUNT; j++) pairs.push([i, j])
  const tie = { value: new Array<number>(pairs.length).fill(0) }
  const tieTarget = new Array<number>(pairs.length).fill(0)
  const tieGeo = (() => {
    const parts: T.BufferGeometry[] = []
    for (const side of [-1, 1]) pairs.forEach(([i, j], k) => {
      const a = graph.hubs.get(`${i}:${side}`), b = graph.hubs.get(`${j}:${side}`)
      if (!a || !b) return
      // Great-circle path: it follows the cortex a little above the folds instead of cutting through or flying off
      const from0 = a.p.clone().normalize(), angle = from0.angleTo(b.p.clone().normalize())
      const axis = new T.Vector3().crossVectors(a.p, b.p).normalize()
      const points = Array.from({ length: 13 }, (_, n) => {
        const t = n / 12
        const radius = T.MathUtils.lerp(a.p.length(), b.p.length(), t) * (1 + (.10 + .05 * angle) * Math.sin(Math.PI * t))
        return from0.clone().applyAxisAngle(axis, angle * t).multiplyScalar(radius)
      })
      const tube = new T.TubeGeometry(new T.CatmullRomCurve3(points), 36, .0036, 5, false)
      const uv = tube.getAttribute('uv')
      const along = new Float32Array(uv.count), pair = new Float32Array(uv.count).fill(k)
      const from = new Float32Array(uv.count).fill(i), to = new Float32Array(uv.count).fill(j)
      for (let v = 0; v < uv.count; v++) along[v] = uv.getX(v)
      tube.deleteAttribute('uv')
      tube.setAttribute('along', new T.BufferAttribute(along, 1))
      tube.setAttribute('pair', new T.BufferAttribute(pair, 1))
      tube.setAttribute('from', new T.BufferAttribute(from, 1))
      tube.setAttribute('to', new T.BufferAttribute(to, 1))
      parts.push(tube)
    })
    const merged = mergeGeometries(parts, false)
    parts.forEach(p => p.dispose())
    if (!merged) throw new Error('brain: incompatible links')
    return merged
  })()
  const tieMat = new T.ShaderMaterial({
    uniforms: { clock, tie, hue },
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false,
    vertexShader: `
      attribute float along;
      attribute float pair;
      attribute float from;
      attribute float to;
      uniform float tie[${pairs.length}];
      uniform vec3 hue[${COUNT}];
      varying float vAlong;
      varying float vTie;
      varying vec3 vHue;
      void main() {
        vTie = tie[int(pair + .5)];
        vAlong = along;
        vHue = mix(hue[int(from + .5)], hue[int(to + .5)], along);
        // A stronger tie is a thicker fibre
        vec4 mv = modelViewMatrix * vec4(position + normal * .0046 * min(vTie, 1.), 1.);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float clock;
      varying float vAlong;
      varying float vTie;
      varying vec3 vHue;
      void main() {
        // tie 0 = only anatomy, up to 1 = history on the board, 2 = delegating right now
        float now = clamp(vTie - 1., 0., 1.);
        float pulse = pow(max(0., cos((vAlong * 2. - clock * (.22 + .5 * now)) * 6.2832)), 24.);
        float a = .16 + .50 * min(vTie, 1.) + pulse * (.10 + .5 * min(vTie, 1.) + .4 * now);
        gl_FragColor = vec4(mix(vHue, vec3(1.), .12 + pulse * .5), a);
        #include <colorspace_fragment>
      }`,
  })
  const ties = new T.Mesh(tieGeo, tieMat)
  ties.scale.setScalar(SCALE)
  ties.renderOrder = 7
  group.add(ties)

  // 1 draw call: silver orbits around the brain (the CAOS mark)
  const orbitGeo = mergeGeometries([
    new T.TorusGeometry(.95, .0042, 5, 120).rotateX(Math.PI / 2).rotateZ(.30),
    new T.TorusGeometry(1.06, .0034, 5, 120).rotateX(Math.PI / 2).rotateZ(-.42).rotateY(.8),
  ], false)
  const orbitMat = new T.MeshBasicMaterial({
    color: '#cbd6e2', transparent: true, opacity: .50, depthWrite: false, toneMapped: false,
  })
  const orbits = new T.Mesh(orbitGeo, orbitMat)
  orbits.renderOrder = 6
  orbits.visible = false   // the globe is the orbit now

  // 1 draw call: fibres from the brainstem to each desk
  const fibreGeo = buildFibres()
  const flow = { value: new Array<number>(COUNT).fill(0) }
  const flowTarget = new Array<number>(COUNT).fill(0)
  const fibreMat = new T.ShaderMaterial({
    uniforms: { clock, flow, hue },
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    toneMapped: false,
    vertexShader: `
      attribute float along;
      attribute float region;
      uniform float flow[${COUNT}];
      uniform vec3 hue[${COUNT}];
      varying float vAlong;
      varying float vFlow;
      varying vec3 vHue;
      void main() {
        int id = int(region + .5);
        vFlow = flow[id];
        vHue = hue[id];
        vAlong = along;
        gl_Position = vFlow < .01 ? vec4(2., 2., 2., 1.) : projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform float clock;
      varying float vAlong;
      varying float vFlow;
      varying vec3 vHue;
      void main() {
        // flow 1 = at work (a faint thread). flow 2 = delegated (bright pulses from the brain to the desk)
        float delegated = clamp(vFlow - 1., 0., 1.);
        float pulse = pow(max(0., cos((vAlong * 2.2 - clock * .55) * 6.2832)), 22.);
        float ends = smoothstep(0., .07, vAlong) * smoothstep(1., .95, vAlong);
        float a = (.20 + .34 * delegated + pulse * (.34 + .9 * delegated)) * ends * min(vFlow, 1.);
        gl_FragColor = vec4(mix(vHue, vec3(1.), pulse * .55), a);
        #include <colorspace_fragment>
      }`,
  })
  const fibres = new T.Mesh(fibreGeo, fibreMat)
  fibres.frustumCulled = false
  fibres.userData.dynamic = true
  fibres.renderOrder = 7
  fibres.visible = false   // the route says who does what
  parent.add(fibres)

  function buildFibres(): T.BufferGeometry {
    const parts: T.BufferGeometry[] = []
    queues.forEach((queue, id) => {
      const { desk: [x, z], side } = cast[queue]
      const start = new T.Vector3(brainReserve[0], brainReserve[1] - .26, brainReserve[2])
      const end = new T.Vector3(x, queue === 'person' ? 1.02 : 1.00, z + side * (queue === 'person' ? -.30 : .46))
      const reach = Math.hypot(end.x - start.x, end.z - start.z)
      const lift = 1.18 + Math.min(.55, reach * .10)
      const curve = new T.CubicBezierCurve3(
        start,
        new T.Vector3(T.MathUtils.lerp(start.x, end.x, .22), lift - .04, T.MathUtils.lerp(start.z, end.z, .22)),
        new T.Vector3(T.MathUtils.lerp(start.x, end.x, .80), lift + .26, T.MathUtils.lerp(start.z, end.z, .86)),
        end,
      )
      const tube = new T.TubeGeometry(curve, 48, .0085, 5, false)
      const uv = tube.getAttribute('uv')
      const along = new Float32Array(uv.count)
      for (let i = 0; i < uv.count; i++) along[i] = uv.getX(i)
      tube.deleteAttribute('uv')
      tube.setAttribute('along', new T.BufferAttribute(along, 1))
      tube.setAttribute('region', new T.BufferAttribute(new Float32Array(uv.count).fill(id), 1))
      parts.push(tube)
    })
    const merged = mergeGeometries(parts, false)
    parts.forEach(p => p.dispose())
    if (!merged) throw new Error('brain: incompatible fibres')
    return merged
  }

  // Emitter on the console
  const aperture = new T.Group()
  aperture.userData.dynamic = true
  aperture.position.set(consoleCenter[0], .974, consoleCenter[2])
  aperture.visible = false
  parent.add(aperture)
  const rimGeo = new T.RingGeometry(.142, .162, 48)
  const rimMat = new T.MeshBasicMaterial({ color: '#ebd3bb', toneMapped: false, side: T.DoubleSide })
  const rimMesh = new T.Mesh(rimGeo, rimMat)
  rimMesh.rotation.x = -Math.PI / 2
  aperture.add(rimMesh)
  const coneGeo = new T.CylinderGeometry(.40, .115, .42, 40, 1, true)
  const coneMat = new T.ShaderMaterial({
    uniforms: { clock },
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, forceSinglePass: true,
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `
      uniform float clock;
      varying vec2 vUv;
      void main() {
        float fan = pow(max(0., cos(vUv.x * 75.398)), 10.);
        float scan = .65 + .35 * sin(vUv.y * 26. - clock * 2.4);
        gl_FragColor = vec4(.64, .89, .97, pow(1. - vUv.y, 1.6) * (.03 + .13 * fan * scan));
      }`,
  })
  const cone = new T.Mesh(coneGeo, coneMat)
  cone.position.y = .21
  aperture.add(cone)

  const hitGeo = new T.SphereGeometry(.60, 12, 10)
  const hitMat = new T.MeshBasicMaterial({ visible: false })
  const hitMesh = new T.Mesh(hitGeo, hitMat)
  hitMesh.name = 'caos-brain-hit'
  group.add(hitMesh)

  let last = 0
  return {
    hitMesh,
    mountEmitter() { aperture.visible = false },
    state(people: Record<Queue, FigureState>, runs: readonly OfficeOrchestration[], links: readonly AgentLink[]) {
      const delegated = new Set(runs.flatMap(run => run.subtasks.filter(s => s.state === 'running').map(s => s.agent)))
      queues.forEach((queue, i) => {
        target[i] = regionLevel(people[queue])
        flowTarget[i] = delegated.has(queue) ? 2 : target[i] === 1 ? 1 : 0
      })
      const most = Math.max(1, ...links.map(l => l.count))
      pairs.forEach(([i, j], k) => {
        const joins = (a: string, b: string) => (a === queues[i] && b === queues[j]) || (a === queues[j] && b === queues[i])
        const now = runs.some(run => run.subtasks.some(sub => sub.state === 'running' && joins(run.orchestrator, sub.agent)))
        const past = links.filter(l => joins(l.from, l.to)).reduce((n, l) => n + l.count, 0)
        tieTarget[k] = now ? 2 : past ? .35 + .65 * Math.min(1, past / most) : 0
      })
    },
    update(elapsed: number, frozen: boolean) {
      clock.value = frozen ? 0 : elapsed
      const step = frozen ? 1 : Math.min(1, Math.max(0, elapsed - last) * 2.6)
      last = elapsed
      for (let i = 0; i < COUNT; i++) {
        level.value[i] += (target[i] - level.value[i]) * step
        flow.value[i] += (flowTarget[i] - flow.value[i]) * step
      }
      for (let k = 0; k < tieTarget.length; k++) tie.value[k] += (tieTarget[k] - tie.value[k]) * step
      // Sways around its profile instead of spinning: the silhouette always reads as a brain
      group.rotation.y = 1.22 + (frozen ? 0 : Math.sin(elapsed * .22) * .50)
      group.position.y = brainReserve[1] + .16 + (frozen ? 0 : Math.sin(elapsed * 1.1) * .018)
      orbits.rotation.y = frozen ? 0 : elapsed * .16
    },
    quality(ratio: number) { pixelRatio.value = ratio },
    dispose() {
      for (const item of [cortexGeo, cortexMat, nodeGeo, nodeMat, synapseGeo, synapseMat, tieGeo, tieMat, orbitGeo, orbitMat, fibreGeo, fibreMat,
        rimGeo, rimMat, coneGeo, coneMat, hitGeo, hitMat]) item.dispose()
      fibres.removeFromParent()
      aperture.removeFromParent()
    },
  }
}
