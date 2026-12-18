import * as T from 'three'
import type { DayPhase } from './Period'
import { STREET, frontCut, northWall, westWall } from './LabLayout'

/**
 * The city, as three instanced shapes with one facade shader: floors, bays, blinds, spandrels, lobbies and crowns are drawn by the shader, so a
 * tower has a thousand windows and costs nothing. Far away the windows melt into the tone of the facade, and everything sinks in the haze.
 */

/** The street, seen from one of the last floors of the tower. */
export const GROUND = -34
const BLOCK = 6.4
const BEND = 1 / 4294967296

function seeded(seed: number) {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s * BEND }
}

/** kind: 0 curtain wall, 1 ribbons, 2 punched windows, 3 fins. */
interface Mass { shape: 'box' | 'round' | 'taper'; x: number; y: number; z: number; w: number; h: number; d: number; turn: number; kind: number; seed: number; lit: number; tint: number; crown: number; lobby: number }

interface Look {
  wall: string; wall2: string; glass: string; sky: string; haze: string; warm: string; cool: string; edge: string
  lit: number; glow: number; reflect: number; street: number; fog: number
}
const LOOK: Record<DayPhase, Look> = {
  noche: { wall: '#0b1220', wall2: '#191c2b', glass: '#0a1322', sky: '#345a92', haze: '#1f2b48', warm: '#ffb867', cool: '#cfe6ff', edge: '#33465c', lit: 1, glow: .78, reflect: .34, street: 1, fog: .86 },
  amanecer: { wall: '#4a4e5c', wall2: '#63616b', glass: '#394a66', sky: '#ffb98a', haze: '#c9a8a4', warm: '#ffd0a0', cool: '#e4e2ee', edge: '#a89aa0', lit: .34, glow: .5, reflect: .55, street: .35, fog: .66 },
  día: { wall: '#8b949d', wall2: '#c4b8a6', glass: '#215a86', sky: '#8fc6f0', haze: '#b3d2ea', warm: '#fff3de', cool: '#f4fafe', edge: '#e9eef2', lit: .04, glow: .25, reflect: .62, street: 0, fog: .62 },
  atardecer: { wall: '#23263a', wall2: '#36333f', glass: '#23304c', sky: '#ff8a52', haze: '#7f5568', warm: '#ffc388', cool: '#dcd9ee', edge: '#8d7482', lit: .62, glow: .58, reflect: .48, street: .6, fog: .74 },
}

const SUN: Record<DayPhase, [number, number, number]> = { noche: [.3, 0, 1], amanecer: [1, 0, .25], día: [.5, 0, .9], atardecer: [-1, 0, .35] }

/** Avenues and river: nothing is built on them. */
const CLEAR: readonly [number, number, number, number][] = [[-160, 160, STREET.river - 4.2, STREET.north + 2.8], [STREET.east - 3, STREET.east + 3, -160, 90], [STREET.west - 3, STREET.west + 3, -160, 90], [-160, 160, STREET.south - 2.8, STREET.south + 2.8], [westWall - 6, 19, northWall - 4, frontCut + 5]]
const blocked = (x: number, z: number, r: number) => CLEAR.some(([x0, x1, z0, z1]) => x + r > x0 && x - r < x1 && z + r > z0 && z - r < z1)

function masses(): { list: Mass[]; masts: [number, number, number, number][] } {
  const rand = seeded(20261125)
  const list: Mass[] = []
  const masts: [number, number, number, number][] = []   // x, y of its base, z, height
  const put = (m: Omit<Mass, 'seed' | 'tint'> & Partial<Pick<Mass, 'seed' | 'tint'>>) => list.push({ seed: rand() * 100, tint: rand(), ...m })
  const tower = (x: number, z: number, w: number, d: number, h: number, near: boolean) => {
    const kind = Math.floor(rand() * 4), lit = .16 + rand() * .34, tint = rand(), seed = rand() * 100
    const base = { z, x, turn: 0, kind, lit, tint, seed, crown: 0, lobby: 0 }
    const type = rand()
    const box = (bw: number, bh: number, bd: number, y: number, over: Partial<Mass> = {}) => put({ ...base, shape: 'box', y, w: bw, h: bh, d: bd, ...over } as Mass)
    const podium = near && rand() < .7
    if (podium) box(w * 1.16, 1.15, d * 1.16, GROUND, { kind: 1, lobby: 1, lit: .5 })
    const y0 = GROUND + (podium ? 1.15 : 0)
    const lobby = podium ? 0 : 1
    let top = y0 + h
    if (type < .20) {                       // stepped back three times
      const hs = [.56, .26, .18], ws = [1, .78, .54]
      let y = y0
      hs.forEach((s, i) => { box(w * ws[i], h * s, d * ws[i], y, { lobby: i ? 0 : lobby, crown: i === 2 ? 1 : 0 }); y += h * s })
      top = y
    } else if (type < .36) {                // slab with a service core standing out of it
      box(w, h, d * .72, y0, { lobby, crown: .6 })
      box(w * .26, h * 1.06, d * .96, y0, { kind: 3, lit: .05 })
      top = y0 + h * 1.06
    } else if (type < .52) {                // two slim volumes that slide past each other
      box(w * .56, h, d * .9, y0, { x: x - w * .20, lobby, crown: 1 })
      box(w * .50, h * .84, d * .9, y0, { x: x + w * .24, z: z + d * .12, lobby, kind: (kind + 1) % 4 })
    } else if (type < .66) {                // round
      put({ ...base, shape: 'round', y: y0, w, h, d: w, lobby, crown: 1, kind: kind === 2 ? 1 : kind } as Mass)
      put({ ...base, shape: 'round', y: y0 + h, w: w * .62, h: h * .05 + .3, d: w * .62, kind: 3, lit: .0 } as Mass)
      top = y0 + h * 1.05 + .3
    } else if (type < .80) {                // tapering
      put({ ...base, shape: 'taper', y: y0, w, h, d, lobby, crown: 1, kind: kind === 2 ? 0 : kind } as Mass)
    } else {                                // plain shaft, machine room and parapet
      box(w, h, d, y0, { lobby, crown: rand() < .5 ? .7 : 0 })
      box(w * .55, .55 + rand() * .5, d * .5, y0 + h, { kind: 3, lit: 0 })
      top = y0 + h + .8
    }
    if (h > 24 && rand() < .5) masts.push([x, top, z, 1.4 + rand() * 2.6])
  }
  // One lot per block, so the streets stay clean from above: downtown to the north, lower to the horizon and under the camera
  for (let j = -18; j < 9; j++) for (let i = -17; i < 17; i++) {
    const x = (i + .5) * BLOCK, z = (j + .5) * BLOCK
    const w = 3.9 + rand() * 1.2, d = 3.9 + rand() * 1.2, skip = rand(), tall = rand(), high = rand()
    if (blocked(x, z, 2.5) || skip < .09) continue
    const core = Math.exp(-(((x - 5) / 30) ** 2)) * Math.exp(-(((z + 50) / 22) ** 2))
    const near = Math.exp(-(((z + 24) / 12) ** 2))   // the first row past the river stays under the windows
    const h = z > frontCut ? 5 + high * 8 : 10 + high * 11 + core * (12 + high * 13) * (1 - near * .5) + (tall < .05 ? 9 : 0)
    tower(x, z, w, d, h, Math.hypot(x, z) < 48)
  }
  return { list, masts }
}

const VERTEX = /* glsl */ `
  attribute vec4 facade;   // kind, seed, lit share, tint
  attribute vec2 extra;    // crown, lobby
  varying vec3 vWorld; varying vec3 vNormalW; varying vec2 vUvM; varying vec2 vTop; varying vec4 vF; varying vec2 vE; varying float vWidth; varying vec3 vBox; varying vec3 vSize;
  void main() {
    vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.);
    vWorld = w.xyz; vF = facade; vE = extra;
    vNormalW = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * (normal / (size * size))));
    bool side = abs(normal.x) > abs(normal.z);
    #ifdef ROUND
      vUvM = vec2(uv.x * 3.14159 * size.x, (position.y + .5) * size.y); vWidth = 999.;
    #else
      float across = side ? size.z : size.x;
      vUvM = vec2(((side ? position.z : position.x) + .5) * across, (position.y + .5) * size.y); vWidth = across;
    #endif
    vTop = vec2(size.y, position.y + .5); vBox = position; vSize = size;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`

const FRAGMENT = /* glsl */ `
  uniform vec3 wall; uniform vec3 wall2; uniform vec3 glass; uniform vec3 sky; uniform vec3 haze; uniform vec3 warm; uniform vec3 cool; uniform vec3 edge; uniform vec3 sun;
  uniform float lit; uniform float glow; uniform float reflectK; uniform float fogK; uniform float time;
  varying vec3 vWorld; varying vec3 vNormalW; varying vec2 vUvM; varying vec2 vTop; varying vec4 vF; varying vec2 vE; varying float vWidth; varying vec3 vBox; varying vec3 vSize;
  float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float band(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x)); }
  void main() {
    vec3 n = normalize(vNormalW);
    float kind = vF.x, seed = vF.y;
    vec3 base = mix(wall, wall2, vF.w);
    float up = step(.6, n.y);
    float floorH = kind < .5 ? .42 : kind < 1.5 ? .48 : kind < 2.5 ? .52 : kind < 3.5 ? .44 : 1.02;
    float bay = kind < .5 ? .42 : kind < 1.5 ? 1.10 : kind < 2.5 ? .50 : kind < 3.5 ? .26 : .74;
    vec2 cell = vec2(vUvM.x / bay, vUvM.y / floorH);
    vec2 id = floor(cell), f = fract(cell);
    vec2 fw = max(fwidth(cell), vec2(1e-4));
    float near = 1. - smoothstep(.45, 1.15, max(fw.x, fw.y));   // how much of the grid can be seen from here
    vec2 m = kind < .5 ? vec2(.035, .13) : kind < 1.5 ? vec2(.02, .30) : kind < 2.5 ? vec2(.20, .24) : kind < 3.5 ? vec2(.24, .10) : vec2(.045, .20);
    float win = band(f.x, m.x, 1. - m.x, fw.x * .6) * band(f.y, m.y, 1. - m.y * .55, fw.y * .6);
    float share = (1. - 2. * m.x) * (1. - 1.55 * m.y);
    float inside = step(vUvM.y, vTop.x - (kind > 3.5 ? .90 : floorH * 1.1)) * step(floorH * 1.6, vUvM.y + (1. - vE.y) * 9.);
    win *= inside; share *= inside;
    // Who is still at work: whole floors, then desks
    vec3 lamp = vec3(0.); float on = 0.;
    float litUp = win * near * lit * (1. - up);
    if (litUp > .004) {
      float fl = h21(vec2(id.y, seed)), desk = h21(id + seed * 7.3 + .37 * floor(time * .035 + h21(id + 2.)));
      on = step(desk, clamp(vF.z * lit * (fl > .86 ? 2.4 : fl < .22 ? .25 : 1.), 0., 1.));
      if (on > .5) {
        float blind = smoothstep(0., .06, f.y - (1. - .55 * step(.62, h21(id + 3.1)) * h21(id + 9.7)));
        float temp = h21(vec2(id.y * .37, seed + 2.)) * .6 + h21(id + 1.7) * .4, b = h21(id + 5.5);
        lamp = mix(warm, cool, smoothstep(.30, .85, temp)) * (.22 + .78 * b * sqrt(b)) * (1. - .55 * blind) * mix(.45, 1.15, f.y) * (.86 + .14 * sin(f.x * 19. + id.x * 3.));
      }
    }
    // Glass: a piece of sky, brighter up and where the facade looks to the light
    float face = .5 + .5 * dot(n, normalize(sun * vec3(1., 0., 1.) + vec3(0., 0., 1e-3)));
    float cloud = .5 + .5 * sin(vWorld.x * .31 + vWorld.y * .47 + seed) * sin(vWorld.z * .27 - vWorld.y * .22);
    vec3 pane = mix(glass, sky, reflectK * (.22 + .78 * face) * (.45 + .55 * smoothstep(GROUND_Y, GROUND_Y + 40., vWorld.y)) * (.75 + .5 * cloud) * (.85 + .3 * h21(id + 11.)));
    vec3 solid = base * (.62 + .55 * face) * (.92 + .16 * h11(id.y + seed));
    if (kind > 2.5 && kind < 3.5) solid *= .82 + .30 * step(.5, f.x) * near + .15 * (1. - near);
    if (kind > .5 && kind < 1.5) solid *= 1.05;
    if (kind > 3.5) pane = mix(pane, base, .55);
    vec3 day = mix(solid, pane, win * near + share * (1. - near));
    vec3 far = mix(warm, cool, .45) * vF.z * lit * share * .40;
    vec3 light = mix(far, lamp * on * win, near) * glow;
    // Lobby and crown
    float lobby = vE.y * band(vUvM.y, .05, .62, .05);
    float shop = floor(vUvM.x / .9); light += mix(warm, cool, step(.72, h11(shop + seed * 3.))) * lobby * lit * (.08 + .40 * step(.45, h11(shop + seed))) * step(.06, fract(vUvM.x / .45)) * glow;
    float rim = smoothstep(vTop.x - .16, vTop.x - .10, vUvM.y) * (1. - smoothstep(vTop.x - .06, vTop.x - .01, vUvM.y));
    // Some towers carry colour in the crown, and a few a slow wave of it down the last floors
    float hueAt = h11(floor(seed * 13.));
    vec3 hue = hueAt < .34 ? vec3(.80, .90, 1.) : hueAt < .50 ? vec3(.16, .78, .86) : hueAt < .66 ? vec3(.52, .40, 1.) : hueAt < .82 ? vec3(1., .42, .56) : vec3(.24, .86, .58);
    light += hue * rim * vE.x * lit * .85;
    float show = step(.74, h11(floor(seed * 7.))) * step(.34, hueAt) * step(.5, vE.x) * (1. - up);
    float down = clamp((vTop.x - vUvM.y) / 5., 0., 1.);
    light += hue * show * lit * (1. - down) * (.06 + .22 * pow(.5 + .5 * sin(down * 7. - time * .8 + seed), 3.)) * (.35 + .65 * win * near + .4 * (1. - near));
    // Corners and parapet catch the light
    float corner = vWidth > 900. ? 0. : 1. - smoothstep(.02, .06, min(vUvM.x, vWidth - vUvM.x));
    day = mix(day, edge * (.5 + .5 * face), (corner * .55 + smoothstep(vTop.x - .07, vTop.x, vUvM.y) * .7) * (1. - up));
    vec3 roof = base;
    if (up > .5) {
    vec2 q = vBox.xz * vSize.xz;
    float border = min(vSize.x * .5 - abs(q.x), vSize.z * .5 - abs(q.y));
    vec2 unit = floor(q / .62 + seed); vec2 uf = fract(q / .62 + seed);
    float plant = step(.66, h21(unit)) * band(uf.x, .14, .86, .04) * band(uf.y, .14, .86, .04) * step(.34, border);
    roof = base * (.58 + .12 * h21(unit + 4.)) + edge * .05;
    roof = mix(roof, base * 1.05 + edge * .16, plant * .8);
    roof = mix(roof, edge * .62, 1. - smoothstep(.07, .13, border));
    float pad = length(q); float ring = step(.80, h11(seed)) * step(2.8, min(vSize.x, vSize.z)) * (1. - smoothstep(.05, .09, abs(pad - 1.05)));
    roof += (cool * .55 * ring + hue * vE.x * (1. - smoothstep(.0, .5, border)) * .22) * (.15 + lit * .85);
    }
    vec3 col = mix(day + light, roof, up);
    // Air
    float dist = length(vWorld.xz - vec2(-1.5, 6.));
    float low = 1. - smoothstep(GROUND_Y, GROUND_Y + 15., vWorld.y);
    float air = clamp(smoothstep(30., 118., dist) * fogK + low * smoothstep(34., 100., dist) * .20, 0., .96);
    col = mix(col, haze, air);
    float base2 = 1. - smoothstep(GROUND_Y, GROUND_Y + 7., vWorld.y); col += warm * base2 * base2 * lit * .16 * (1. - air) * (1. - up);
    gl_FragColor = vec4(col, 1.);
    #include <colorspace_fragment>
  }`

export interface Skyline {
  /** The colour the far city melts into. */
  readonly haze: T.Color
  phase(phase: DayPhase): void
  update(time: number): void
  dispose(): void
}

export function createSkyline(group: T.Group, host: readonly { x: number; y: number; z: number; w: number; h: number; d: number; kind: number; lit: number; crown?: number }[]): Skyline {
  const { list, masts } = masses()
  host.forEach((b, i) => list.push({ shape: 'box', turn: 0, seed: 31 + i, tint: .25, crown: 0, lobby: 0, ...b }))
  const uniforms: Record<string, { value: unknown }> = {
    ...Object.fromEntries((['wall', 'wall2', 'glass', 'sky', 'haze', 'warm', 'cool', 'edge'] as const).map(k => [k, { value: new T.Color() }])),
    sun: { value: new T.Vector3(1, 0, 1) }, lit: { value: 1 }, glow: { value: 1 }, reflectK: { value: .2 }, fogK: { value: .8 }, time: { value: 0 },
  }
  const geometries: T.BufferGeometry[] = []
  const materials: T.Material[] = []
  const dummy = new T.Object3D()
  const shapes: Record<Mass['shape'], () => T.BufferGeometry> = {
    box: () => new T.BoxGeometry(1, 1, 1),
    round: () => new T.CylinderGeometry(.5, .5, 1, 28, 1),
    taper: () => new T.CylinderGeometry(.5 * .62 * Math.SQRT2, .5 * Math.SQRT2, 1, 4, 1).rotateY(Math.PI / 4).toNonIndexed(),
  }
  for (const shape of ['box', 'round', 'taper'] as const) {
    // Front to back, and after the room: what is hidden costs nothing
    const mine = list.filter(m => m.shape === shape).sort((a, b) => Math.hypot(a.x + 1.5, a.z - 22) - Math.hypot(b.x + 1.5, b.z - 22))
    if (!mine.length) continue
    const g = shapes[shape]()
    if (shape === 'taper') g.computeVertexNormals()
    g.setAttribute('facade', new T.InstancedBufferAttribute(new Float32Array(mine.flatMap(m => [m.kind, m.seed, m.lit, m.tint])), 4))
    g.setAttribute('extra', new T.InstancedBufferAttribute(new Float32Array(mine.flatMap(m => [m.crown, m.lobby])), 2))
    const material = new T.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT.replace(/GROUND_Y/g, GROUND.toFixed(2)), defines: shape === 'round' ? { ROUND: 1 } : {}, fog: false, toneMapped: false })
    const mesh = new T.InstancedMesh(g, material, mine.length)
    mine.forEach((m, i) => {
      dummy.position.set(m.x, m.y + m.h / 2, m.z)
      dummy.rotation.set(0, m.turn, 0)
      dummy.scale.set(m.w, m.h, m.d)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.frustumCulled = false
    mesh.userData.dynamic = true
    mesh.renderOrder = 1
    mesh.name = `caos-skyline-${shape}`
    geometries.push(g)
    materials.push(material)
    group.add(mesh)
  }
  // Masts and their lamps
  const mastMat = new T.MeshBasicMaterial({ color: '#5d6a7a', fog: false }), lampMat = new T.MeshBasicMaterial({ color: '#b84246', fog: false })
  const thin = new T.CylinderGeometry(.018, .05, 1, 5), dot = new T.SphereGeometry(.075, 8, 6)
  const mast = new T.InstancedMesh(thin, mastMat, masts.length), lamp = new T.InstancedMesh(dot, lampMat, masts.length)
  masts.forEach(([x, y, z, h], i) => {
    dummy.rotation.set(0, 0, 0)
    dummy.position.set(x, y + h / 2, z); dummy.scale.set(1, h, 1); dummy.updateMatrix(); mast.setMatrixAt(i, dummy.matrix)
    dummy.position.set(x, y + h, z); dummy.scale.setScalar(1); dummy.updateMatrix(); lamp.setMatrixAt(i, dummy.matrix)
  })
  for (const mesh of [mast, lamp]) { mesh.frustumCulled = false; mesh.userData.dynamic = true; group.add(mesh) }
  // Two lights that cross the sky
  const planeMat = new T.MeshBasicMaterial({ color: '#ffffff', fog: false }), planes = new T.InstancedMesh(dot, planeMat, 2)
  planes.frustumCulled = false
  planes.userData.dynamic = true
  group.add(planes)
  // The ground: blocks, streets with their lamps, and what drives along them
  const groundMat = new T.ShaderMaterial({
    uniforms, fog: false, toneMapped: false,
    vertexShader: `varying vec3 vWorld; void main() { vec4 w = modelMatrix * vec4(position, 1.); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 wall; uniform vec3 wall2; uniform vec3 haze; uniform vec3 warm; uniform vec3 cool; uniform float lit; uniform float fogK; uniform float time; varying vec3 vWorld;
      float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      // Lights that run along a street: white one way, red the other
      vec3 traffic(float s, float off, float row, float lanes, float width) {
        float dir = off > 0. ? 1. : -1., lane = (abs(off) - lanes) / width;
        float p = fract((s * -dir + time * (2.2 + 1.6 * h11(row))) / 11. + h11(row * 3. + dir));
        float gap = fract(p * 2. + h11(row + dir * 5.));
        float spot = exp(-pow((p - .5) * 26., 2.)) + .7 * exp(-pow((gap - .5) * 20., 2.)) * step(.4, h11(row * 9.));
        return (dir > 0. ? vec3(1., .92, .80) : vec3(1., .20, .16)) * spot * exp(-lane * lane * 2.);
      }
      void main() {
        vec2 P = vWorld.xz;
        float gone = length(P - vec2(-1.5, 6.));
        if (gone > 124.) { gl_FragColor = vec4(haze, 1.);
          #include <colorspace_fragment>
          return; }
        float px = max(fwidth(P.x), fwidth(P.y)), seen = 1. - smoothstep(.18, .9, px);
        float ax = P.x - ${STREET.east.toFixed(2)}, bx = P.x - (${STREET.west.toFixed(2)}), az = P.y - (${STREET.north.toFixed(2)}), bz = P.y - ${STREET.south.toFixed(2)};
        float nx = abs(ax) < abs(bx) ? ax : bx, nz = abs(az) < abs(bz) ? az : bz;
        float avenue = 1. - smoothstep(2.4, 2.6, min(abs(nx), abs(nz)));
        vec2 f = fract(P / ${BLOCK.toFixed(1)}) * ${BLOCK.toFixed(1)}, id = floor(P / ${BLOCK.toFixed(1)});
        vec2 toEdge = min(f, ${BLOCK.toFixed(1)} - f); float e = min(toEdge.x, toEdge.y);
        float street = max(1. - smoothstep(.50, .58, e), avenue);
        float green = step(.80, h21(id + 3.)) * (1. - street);
        vec3 col = mix(mix(wall, wall2, .5 + .3 * h21(id)) * .62, wall * vec3(.50, .78, .52), green * .8);
        col *= .92 + .16 * h21(floor(P * 2.)) * seen;
        col = mix(col, wall * .34, street);
        // Kerbs, dashes
        col = mix(col, wall2 * 1.1, (1. - smoothstep(.02, .06, abs(e - .60))) * (1. - avenue) * seen * .5);
        float run = abs(nx) < abs(nz) ? P.y : P.x;
        col = mix(col, vec3(.55, .58, .62) * (.35 + .4 * length(wall2)), avenue * (1. - smoothstep(.04, .08, min(abs(nx), abs(nz)))) * step(.5, fract(run / 2.4)) * seen);
        // Lamps on the pavement and the traffic
        vec2 q = fract(P / 1.6) - .5; float lamp = exp(-dot(q, q) * 34.) * (1. - smoothstep(.5, 1.1, e)) * smoothstep(.2, .55, e);
        col += warm * lit * (lamp * .55 * seen + (1. - smoothstep(.0, 1.2, e)) * .035);
        col += warm * lit * avenue * .05;
        vec2 near2 = fract(P / ${BLOCK.toFixed(1)} + .5) * ${BLOCK.toFixed(1)} - ${(BLOCK / 2).toFixed(1)};
        vec2 row = floor(P / ${BLOCK.toFixed(1)} + .5);
        float glowing = (.10 + .90 * lit);
        if (seen * glowing < .02) {} else if (avenue < .5) {
          if (abs(near2.y) < .5) col += traffic(P.x, near2.y, row.y, .22, .12) * glowing * .55 * seen;
          else if (abs(near2.x) < .5) col += traffic(P.y, near2.x, row.x + 40., .22, .12) * glowing * .55 * seen;
        } else {
          if (abs(nz) < abs(nx)) col += (traffic(P.x, nz, 3., .8, .16) + traffic(P.x + 4., nz, 5., 1.7, .16)) * glowing * .7 * seen;
          else col += (traffic(P.y, nx, 11., .8, .16) + traffic(P.y + 5., nx, 13., 1.7, .16)) * glowing * .7 * seen;
        }
        float dist = length(P - vec2(-1.5, 6.));
        float air = clamp(smoothstep(30., 118., dist) * fogK + smoothstep(34., 100., dist) * .20, 0., 1.);
        air = max(air, smoothstep(96., 124., dist));
        gl_FragColor = vec4(mix(col, haze, air), 1.);
        #include <colorspace_fragment>
      }`,
  })
  const plane = new T.PlaneGeometry(420, 420).rotateX(-Math.PI / 2)
  const ground = new T.Mesh(plane, groundMat)
  ground.position.set(0, GROUND - .03, -20)
  ground.userData.dynamic = true
  ground.renderOrder = 2
  group.add(ground)
  geometries.push(thin, dot, plane)
  materials.push(mastMat, lampMat, groundMat, planeMat)
  return {
    haze: uniforms.haze.value as T.Color,
    phase(phase) {
      const l = LOOK[phase]
      for (const k of ['wall', 'wall2', 'glass', 'sky', 'haze', 'warm', 'cool', 'edge'] as const) (uniforms[k].value as T.Color).set(l[k])
      uniforms.lit.value = l.lit
      uniforms.glow.value = l.glow
      uniforms.reflectK.value = l.reflect
      uniforms.fogK.value = l.fog
      ;(uniforms.sun.value as T.Vector3).fromArray(SUN[phase])
      mastMat.color.set(phase === 'día' ? '#8c98a4' : '#4a5666')
    },
    update(time) {
      uniforms.time.value = time
      for (let i = 0; i < 2; i++) {
        const u = (time * (i ? .011 : .016) + i * .47) % 1
        dummy.position.set((i ? -1 : 1) * (u * 220 - 110), 26 + i * 9 + Math.sin(u * 3.1) * 4, -84 - i * 8)
        dummy.scale.setScalar(1.5 + (Math.sin(time * (3.4 + i)) > .55 ? 1.6 : 0))
        dummy.updateMatrix()
        planes.setMatrixAt(i, dummy.matrix)
      }
      planes.instanceMatrix.needsUpdate = true
      const beat = .35 + .65 * Math.pow(.5 + .5 * Math.sin(time * 2.2), 4)
      lampMat.color.setRGB(.85 * beat, .16 * beat, .18 * beat)
    },
    dispose() {
      for (const g of geometries) g.dispose()
      for (const m of materials) m.dispose()
    },
  }
}
