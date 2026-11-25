import * as T from 'three'
import type { DayPhase } from './Period'

/**
 * The city, as three instanced shapes with one facade shader: floors, bays, blinds, spandrels, lobbies and crowns are drawn by the shader, so a
 * tower has a thousand windows and costs nothing. Far away the windows melt into the tone of the facade, and everything sinks in the haze.
 */

const GROUND = -5.65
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
  noche: { wall: '#0b111b', wall2: '#161b26', glass: '#0a111c', sky: '#33507a', haze: '#1d2940', warm: '#ffc27c', cool: '#d8e8fa', edge: '#33465c', lit: 1, glow: .66, reflect: .34, street: 1, fog: .86 },
  amanecer: { wall: '#4a4e5c', wall2: '#63616b', glass: '#394a66', sky: '#eab792', haze: '#b6a4a6', warm: '#ffd0a0', cool: '#e4e2ee', edge: '#a89aa0', lit: .34, glow: .5, reflect: .55, street: .35, fog: .66 },
  día: { wall: '#8f959b', wall2: '#b9b4ab', glass: '#2c4a66', sky: '#a9cbe6', haze: '#bfd3e3', warm: '#fff3de', cool: '#f4fafe', edge: '#e9eef2', lit: .04, glow: .25, reflect: .62, street: 0, fog: .62 },
  atardecer: { wall: '#23263a', wall2: '#36333f', glass: '#23304c', sky: '#e08a5c', haze: '#6f5566', warm: '#ffc388', cool: '#dcd9ee', edge: '#8d7482', lit: .62, glow: .58, reflect: .48, street: .6, fog: .74 },
}

const SUN: Record<DayPhase, [number, number, number]> = { noche: [.3, 0, 1], amanecer: [1, 0, .25], día: [.5, 0, .9], atardecer: [-1, 0, .35] }

/** Streets of the model: nothing is built on them. */
const CLEAR: readonly [number, number, number, number][] = [[-80, 80, -21.0, -6.4], [12.2, 19.2, -90, 60], [-17.4, -11.0, -90, 60], [-80, 80, 5.6, 12.0], [-15, 18, -10, 10]]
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
    if (h > 17 && rand() < .45) masts.push([x, top, z, 1.4 + rand() * 2.6])
  }
  // North: blocks behind the river, higher towards the middle distance, lower and paler to the horizon
  for (let z = -25; z > -84; z -= 6.4 + (z < -50 ? 1.6 : 0)) {
    const far = (-25 - z) / 59, wide = 52 + far * 46
    for (let x = -wide; x < wide; x += 6.2 + far * 2.2) {
      const px = x + (rand() - .5) * 1.6, pz = z + (rand() - .5) * 1.8
      const w = 3.0 + rand() * 2.0 + far * .9, d = 3.0 + rand() * 1.8 + far * .9
      if (blocked(px, pz, Math.max(w, d) * .6)) continue
      if (rand() < .10) continue
      const core = Math.exp(-(((px - 3) / 30) ** 2)) * Math.exp(-(((pz + 44) / 20) ** 2))
      tower(px, pz, w, d, 6.5 + rand() * 6 + core * (10 + rand() * 11) + (rand() < .06 ? 6 : 0), far < .3)
    }
  }
  // East and west banks
  for (const [from, to, side] of [[21.8, 62, 1], [-21.5, -62, -1]] as const) {
    for (let z = -24; z < 34; z += 6.4) for (let k = 0; k < 6; k++) {
      const x = from + side * k * 6.6 + (rand() - .5) * 1.2, pz = z + (rand() - .5) * 1.4
      if (Math.abs(x) > Math.abs(to)) continue
      const w = 3.4 + rand() * 1.6, d = 3.4 + rand() * 1.6
      if (blocked(x, pz, 2.6)) continue
      const low = pz > 2   // what stands between the camera and the office stays below it
      tower(x, pz, w, d, low ? 2.4 + rand() * 1.4 + (k > 2 ? k * .9 : 0) : 7 + rand() * 7 + k * .9, k < 2)
    }
  }
  // South: low roofs under the camera
  for (let x = -60; x < 60; x += 7.2) for (let z = 15; z < 40; z += 6.8) {
    if (blocked(x, z, 3)) continue
    tower(x + (rand() - .5), z + (rand() - .5), 4.4 + rand() * 1.6, 4.2 + rand() * 1.4, 2.2 + rand() * 1.5, true)
  }
  return { list, masts }
}

const VERTEX = /* glsl */ `
  attribute vec4 facade;   // kind, seed, lit share, tint
  attribute vec2 extra;    // crown, lobby
  varying vec3 vWorld; varying vec3 vNormalW; varying vec2 vUvM; varying vec2 vTop; varying vec4 vF; varying vec2 vE; varying float vWidth;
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
    vTop = vec2(size.y, position.y + .5);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`

const FRAGMENT = /* glsl */ `
  uniform vec3 wall; uniform vec3 wall2; uniform vec3 glass; uniform vec3 sky; uniform vec3 haze; uniform vec3 warm; uniform vec3 cool; uniform vec3 edge; uniform vec3 sun;
  uniform float lit; uniform float glow; uniform float reflectK; uniform float fogK; uniform float time;
  varying vec3 vWorld; varying vec3 vNormalW; varying vec2 vUvM; varying vec2 vTop; varying vec4 vF; varying vec2 vE; varying float vWidth;
  float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float band(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x)); }
  void main() {
    vec3 n = normalize(vNormalW);
    float kind = vF.x, seed = vF.y;
    vec3 base = mix(wall, wall2, vF.w);
    float up = step(.6, n.y);
    float floorH = kind < .5 ? .34 : kind < 1.5 ? .40 : kind < 2.5 ? .44 : .36;
    float bay = kind < .5 ? .42 : kind < 1.5 ? 1.10 : kind < 2.5 ? .42 : .22;
    vec2 cell = vec2(vUvM.x / bay, vUvM.y / floorH);
    vec2 id = floor(cell), f = fract(cell);
    vec2 fw = max(fwidth(cell), vec2(1e-4));
    float near = 1. - smoothstep(.45, 1.15, max(fw.x, fw.y));   // how much of the grid can be seen from here
    vec2 m = kind < .5 ? vec2(.035, .13) : kind < 1.5 ? vec2(.02, .30) : kind < 2.5 ? vec2(.20, .24) : vec2(.24, .10);
    float win = band(f.x, m.x, 1. - m.x, fw.x * .6) * band(f.y, m.y, 1. - m.y * .55, fw.y * .6);
    float share = (1. - 2. * m.x) * (1. - 1.55 * m.y);
    float inside = step(vUvM.y, vTop.x - floorH * 1.1) * step(floorH * 1.6, vUvM.y + (1. - vE.y) * 9.);
    win *= inside; share *= inside;
    // Who is still at work: whole floors, then desks
    float fl = h21(vec2(id.y, seed)), desk = h21(id + seed * 7.3);
    float share2 = clamp(vF.z * lit * (fl > .86 ? 2.4 : fl < .22 ? .25 : 1.), 0., 1.);
    float on = step(desk, share2);
    float blind = smoothstep(0., .06, f.y - (1. - .55 * step(.62, h21(id + 3.1)) * h21(id + 9.7)));
    float temp = h21(vec2(id.y * .37, seed + 2.)) * .6 + h21(id + 1.7) * .4;
    vec3 lamp = mix(warm, cool, smoothstep(.30, .85, temp)) * (.22 + .78 * pow(h21(id + 5.5), 1.6)) * (1. - .55 * blind) * mix(.45, 1.15, f.y) * (.86 + .14 * sin(f.x * 19. + id.x * 3.));
    // Glass: a piece of sky, brighter up and where the facade looks to the light
    float face = .5 + .5 * dot(n, normalize(sun * vec3(1., 0., 1.) + vec3(0., 0., 1e-3)));
    float cloud = .5 + .5 * sin(vWorld.x * .31 + vWorld.y * .47 + seed) * sin(vWorld.z * .27 - vWorld.y * .22);
    vec3 pane = mix(glass, sky, reflectK * (.22 + .78 * face) * (.45 + .55 * smoothstep(GROUND_Y, GROUND_Y + 24., vWorld.y)) * (.75 + .5 * cloud) * (.85 + .3 * h21(id + 11.)));
    vec3 solid = base * (.62 + .55 * face) * (.92 + .16 * h11(id.y + seed));
    if (kind > 2.5) solid *= .82 + .30 * step(.5, f.x) * near + .15 * (1. - near);
    if (kind > .5 && kind < 1.5) solid *= 1.05;
    vec3 day = mix(solid, pane, win * near + share * (1. - near));
    vec3 far = mix(warm, cool, .45) * vF.z * lit * share * .40;
    vec3 light = mix(far, lamp * on * win, near) * glow;
    // Lobby and crown
    float lobby = vE.y * band(vUvM.y, .05, .62, .05);
    float shop = floor(vUvM.x / .9); light += mix(warm, cool, step(.72, h11(shop + seed * 3.))) * lobby * lit * (.08 + .40 * step(.45, h11(shop + seed))) * step(.06, fract(vUvM.x / .45)) * glow;
    float rim = smoothstep(vTop.x - .16, vTop.x - .10, vUvM.y) * (1. - smoothstep(vTop.x - .06, vTop.x - .01, vUvM.y));
    light += cool * rim * vE.x * lit * .55;
    // Corners and parapet catch the light
    float corner = vWidth > 900. ? 0. : 1. - smoothstep(.02, .06, min(vUvM.x, vWidth - vUvM.x));
    day = mix(day, edge * (.5 + .5 * face), (corner * .55 + smoothstep(vTop.x - .07, vTop.x, vUvM.y) * .7) * (1. - up));
    vec3 roof = base * .72 + edge * .06;
    vec3 col = mix(day + light, roof, up);
    // Air
    float dist = length(vWorld.xz - vec2(-1.5, 6.));
    float low = 1. - smoothstep(GROUND_Y, GROUND_Y + 11., vWorld.y);
    float air = clamp(smoothstep(20., 92., dist) * fogK + low * smoothstep(14., 48., dist) * .42, 0., .96);
    col = mix(col, haze, air);
    float base2 = 1. - smoothstep(GROUND_Y, GROUND_Y + 4.5, vWorld.y); col += warm * base2 * base2 * lit * .055 * (1. - air);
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

export function createSkyline(group: T.Group, host: readonly { x: number; y: number; z: number; w: number; h: number; d: number }[]): Skyline {
  const { list, masts } = masses()
  host.forEach((b, i) => list.push({ shape: 'box', ...b, turn: 0, kind: 1, seed: 31 + i, lit: .05, tint: .4, crown: 0, lobby: 0 }))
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
    const mine = list.filter(m => m.shape === shape)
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
  // The ground of the far city: blocks and streets with their lamps
  const groundMat = new T.ShaderMaterial({
    uniforms, fog: false, toneMapped: false,
    vertexShader: `varying vec3 vWorld; void main() { vec4 w = modelMatrix * vec4(position, 1.); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 wall; uniform vec3 haze; uniform vec3 warm; uniform float lit; uniform float fogK; varying vec3 vWorld;
      void main() {
        vec2 g = abs(fract(vWorld.xz / vec2(6.4, 6.4)) - .5); float street = smoothstep(.40, .47, max(g.x, g.y));
        vec2 q = fract(vWorld.xz / 1.6) - .5; float lamp = exp(-dot(q, q) * 26.) * street;
        float dist = length(vWorld.xz - vec2(-1.5, 6.));
        vec3 col = wall * mix(.55, .38, street) + warm * lit * lamp * .16 * smoothstep(24., 46., length(vWorld.xz - vec2(-1.5, 6.)));
        float air = clamp(smoothstep(20., 92., dist) * fogK + smoothstep(14., 60., dist) * .60, 0., 1.);
        gl_FragColor = vec4(mix(col, haze, air), 1.);
        #include <colorspace_fragment>
      }`,
  })
  const plane = new T.PlaneGeometry(420, 420).rotateX(-Math.PI / 2)
  const ground = new T.Mesh(plane, groundMat)
  ground.position.set(0, GROUND - .03, -20)
  ground.userData.dynamic = true
  group.add(ground)
  geometries.push(thin, dot, plane)
  materials.push(mastMat, lampMat, groundMat)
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
      const beat = .35 + .65 * Math.pow(.5 + .5 * Math.sin(time * 2.2), 4)
      lampMat.color.setRGB(.85 * beat, .16 * beat, .18 * beat)
    },
    dispose() {
      for (const g of geometries) g.dispose()
      for (const m of materials) m.dispose()
    },
  }
}
