import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { DayPhase } from './Period'
import { balconyEdge, balconyNorth, balconySouth, eastWall, frontCut, northWall, westWall } from './LabLayout'
import { mergeBakedGeometries } from './Batch'

export interface CityRig {
  group: T.Group
  update(
    elapsed: number,
    phase: DayPhase,
    reducedMotion: boolean,
    opts?: { rainScale?: number; forceRain?: boolean },
  ): void
  dispose(): void
}

interface TrafficCar {
  axis: 'x' | 'z'
  coord: number
  dir: 1 | -1
  span: number
  speed: number
  phase: number
  y: number
}

interface RainDrop {
  x: number
  y: number
  z: number
  speed: number
  len: number
}

function makeSeededRandom(seedInit: number) {
  let seed = seedInit >>> 0
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function createCity(calm = false): CityRig {
  const group = new T.Group()
  group.name = 'caos-city'

  const geometries: T.BufferGeometry[] = []
  const materials: T.Material[] = []
  const textures: T.Texture[] = []

  const trackGeo = <G extends T.BufferGeometry>(g: G): G => {
    geometries.push(g)
    return g
  }
  const trackMat = <M extends T.Material>(m: M): M => {
    materials.push(m)
    return m
  }

  const rand = makeSeededRandom(20261120)
  const dummy = new T.Object3D()

  // ── 1. Full 4-Phase Colombia Sky Dome ──────────────────────────────────────
  const skyUniforms = {
    uZenith: { value: new T.Color('#05070D') },
    uMid: { value: new T.Color('#0C1422') },
    uHorizon: { value: new T.Color('#1B2A3E') },
    uGlow: { value: new T.Color('#273A54') },
    uGlowStrength: { value: 0.48 },
  }
  const skyMat = trackMat(
    new T.ShaderMaterial({
      uniforms: skyUniforms,
      side: T.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uGlow;
        uniform float uGlowStrength;
        varying vec3 vWorldPos;
        void main() {
          float h = clamp((vWorldPos.y + 6.0) / 46.0, 0.0, 1.0);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.34, h));
          col = mix(col, uZenith, smoothstep(0.28, 0.92, h));
          float band = exp(-pow((h - 0.10) * 7.5, 2.0)) * uGlowStrength;
          col += uGlow * band;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  )
  const skyDome = new T.Mesh(trackGeo(new T.SphereGeometry(96, 28, 16)), skyMat)
  skyDome.position.set(0, 0, -6)
  group.add(skyDome)

  // Shared soft radial glow texture for moon, sun, streetlamps, traffic streaks
  const glowCanvas = document.createElement('canvas')
  glowCanvas.width = 128
  glowCanvas.height = 128
  const gctx = glowCanvas.getContext('2d')!
  const ggrad = gctx.createRadialGradient(64, 64, 2, 64, 64, 64)
  ggrad.addColorStop(0, 'rgba(255, 255, 255, 0.92)')
  ggrad.addColorStop(0.28, 'rgba(235, 242, 250, 0.38)')
  ggrad.addColorStop(0.65, 'rgba(160, 182, 205, 0.08)')
  ggrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
  gctx.fillStyle = ggrad
  gctx.fillRect(0, 0, 128, 128)
  const radialTex = new T.CanvasTexture(glowCanvas)
  radialTex.colorSpace = T.SRGBColorSpace
  textures.push(radialTex)

  // Night celestials (moon + subtle starfield)
  const nightCelestials = new T.Group()
  const moonHalo = new T.Sprite(
    trackMat(
      new T.SpriteMaterial({
        map: radialTex,
        color: '#C8D8EA',
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        fog: false,
      }),
    ),
  )
  moonHalo.position.set(-11.5, 13.5, -48)
  moonHalo.scale.set(6.8, 6.8, 1)
  nightCelestials.add(moonHalo)

  const moonDisc = new T.Mesh(
    trackGeo(new T.CircleGeometry(0.66, 24)),
    trackMat(new T.MeshBasicMaterial({ color: '#E2EBF5', fog: false })),
  )
  moonDisc.position.set(-11.5, 13.5, -47.6)
  nightCelestials.add(moonDisc)

  const starCount = 120
  const starPositions = new Float32Array(starCount * 3)
  for (let i = 0; i < starCount; i++) {
    starPositions[i * 3] = -58 + rand() * 116
    starPositions[i * 3 + 1] = 8 + rand() * 26
    starPositions[i * 3 + 2] = -50 - rand() * 16
  }
  const starGeo = trackGeo(new T.BufferGeometry())
  starGeo.setAttribute('position', new T.BufferAttribute(starPositions, 3))
  const starsMat = trackMat(
    new T.PointsMaterial({ color: '#A8B8CC', size: 0.16, transparent: true, opacity: 0.65, fog: false }),
  )
  nightCelestials.add(new T.Points(starGeo, starsMat))
  group.add(nightCelestials)

  // Day & twilight celestials (sun glow + clouds)
  const dayCelestials = new T.Group()
  const sunHaloMat = trackMat(
    new T.SpriteMaterial({
      map: radialTex,
      color: '#FFF9EC',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      fog: false,
    }),
  )
  const sunHalo = new T.Sprite(sunHaloMat)
  sunHalo.position.set(-15, 16, -48)
  sunHalo.scale.set(16, 16, 1)
  dayCelestials.add(sunHalo)

  const cloudMat = trackMat(
    new T.MeshBasicMaterial({
      map: radialTex,
      color: '#F4F8FC',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      fog: false,
    }),
  )
  const cloudPlanes: Array<{ mesh: T.Mesh; baseX: number; speed: number }> = []
  for (const [cx, cy, cz, sx, sy, sp] of [
    [-26, 11.2, -46, 15, 2.4, 0.25],
    [-6, 13.4, -49, 18, 2.8, 0.18],
    [16, 10.6, -47, 14, 2.2, 0.22],
    [34, 12.2, -44, 15, 2.5, 0.16],
  ] as const) {
    const cloud = new T.Mesh(trackGeo(new T.PlaneGeometry(sx, sy)), cloudMat)
    cloud.position.set(cx, cy, cz)
    dayCelestials.add(cloud)
    cloudPlanes.push({ mesh: cloud, baseX: cx, speed: sp })
  }
  group.add(dayCelestials)

  // ── 2. Shared Architectural, Street & River Materials ──────────────────────
  const towerDarkMat = trackMat(
    new T.MeshStandardMaterial({ color: '#141B26', roughness: 0.66, metalness: 0.24 }),
  )
  const towerGlassMat = trackMat(
    new T.MeshStandardMaterial({ color: '#1A2636', roughness: 0.38, metalness: 0.44 }),
  )
  const towerMidMat = trackMat(
    new T.MeshStandardMaterial({ color: '#1E2532', roughness: 0.58, metalness: 0.28 }),
  )
  const midTierMat = trackMat(
    new T.MeshStandardMaterial({ color: '#161E2B', roughness: 0.78, metalness: 0.14 }),
  )
  const towerTrimMat = trackMat(
    new T.MeshStandardMaterial({ color: '#5A6370', roughness: 0.42, metalness: 0.52 }),
  )
  const spireMat = trackMat(
    new T.MeshStandardMaterial({ color: '#707A88', roughness: 0.36, metalness: 0.62 }),
  )
  const beaconMat = trackMat(new T.MeshBasicMaterial({ color: '#B84246', fog: false }))

  const hostWallMat = trackMat(
    new T.MeshStandardMaterial({ color: '#161A22', roughness: 0.62, metalness: 0.22 }),
  )
  const hostPilasterMat = trackMat(
    new T.MeshStandardMaterial({ color: '#646C76', roughness: 0.42, metalness: 0.52 }),
  )
  const groundMat = trackMat(
    new T.MeshStandardMaterial({ color: '#07090D', roughness: 0.88, metalness: 0.08 }),
  )
  const sidewalkMat = trackMat(
    new T.MeshStandardMaterial({ color: '#1B1F27', roughness: 0.76, metalness: 0.12 }),
  )
  const asphaltMat = trackMat(
    new T.MeshStandardMaterial({ color: '#0C0E14', roughness: 0.28, metalness: 0.24 }),
  )
  const laneMarkMat = trackMat(new T.MeshBasicMaterial({ color: '#465060' }))
  const promenadeMat = trackMat(
    new T.MeshStandardMaterial({ color: '#242A34', roughness: 0.62, metalness: 0.24 }),
  )

  // Sober window materials (single instanced lit mesh tinted per instance + subdued host windows)
  const winDimMat = trackMat(new T.MeshBasicMaterial({ color: '#141C28' }))
  const winHostLitMat = trackMat(new T.MeshBasicMaterial({ color: '#587490' }))
  const winLitMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    }),
  )

  // ── 3. Host Building Shell (grounds the lab + expanded balcony in a real tower) ──
  const boxGeo = trackGeo(new T.BoxGeometry(1, 1, 1))
  const addScaledBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: T.Material,
  ) => {
    const m = new T.Mesh(boxGeo, mat)
    m.scale.set(w, h, d)
    m.position.set(x, y, z)
    group.add(m)
    return m
  }

  const width = eastWall - westWall, depth = frontCut - northWall
  const cx = (eastWall + westWall) / 2, cz = (frontCut + northWall) / 2
  const wingWidth = balconyEdge - eastWall, wingDepth = balconySouth - balconyNorth
  const wingX = (balconyEdge + eastWall) / 2, wingZ = (balconySouth + balconyNorth) / 2
  addScaledBox(width + .12, .24, depth + .12, cx, -.44, cz, hostWallMat)
  addScaledBox(width + .17, .042, depth + .17, cx, -.35, cz, hostPilasterMat)
  addScaledBox(wingWidth, .18, wingDepth, wingX, -.285, wingZ, hostWallMat)
  for (const z of [balconyNorth + .3, wingZ, balconySouth - .3]) {
    addScaledBox(wingWidth - .15, .17, .14, wingX, -.45, z, hostPilasterMat)
  }

  // Lower floors are subordinate to the open last floor.
  addScaledBox(width, 5.15, depth, cx, -3.06, cz, hostWallMat)
  for (const y of [-1.18, -2.53, -3.89, -5.31]) {
    addScaledBox(width + .04, .052, depth + .04, cx, y, cz, hostPilasterMat)
  }
  const hostWinGeo = trackGeo(new T.PlaneGeometry(.78, .57))
  for (const y of [-1.85, -3.19, -4.55]) {
    for (let i = 1; i < 15; i++) {
      const light = new T.Mesh(hostWinGeo, (i + Math.round(y)) % 4 === 0 ? winHostLitMat : winDimMat)
      light.position.set(westWall + width * i / 15, y, frontCut + .013)
      group.add(light)
    }
    for (let i = 1; i < 8; i++) {
      const light = new T.Mesh(hostWinGeo, i % 3 === 0 ? winHostLitMat : winDimMat)
      light.rotation.y = Math.PI / 2
      light.position.set(eastWall + .013, y, northWall + depth * i / 8)
      group.add(light)
    }
  }

  // ── 4. Urban Street Grid, Riverfront & Animated Water Reflections ──────────
  const groundPlane = new T.Mesh(trackGeo(new T.PlaneGeometry(180, 180)), groundMat)
  groundPlane.rotation.x = -Math.PI / 2
  groundPlane.position.set(0, -5.66, -6)
  group.add(groundPlane)

  const roadGeo = trackGeo(
    mergeBakedGeometries([
      { geometry: new T.PlaneGeometry(140, 5.2), position: [0, -5.63, -9.8], rotation: [-Math.PI / 2, 0, 0], disposeSource: true },
      { geometry: new T.PlaneGeometry(6.2, 140), position: [15.6, -5.63, -6], rotation: [-Math.PI / 2, 0, 0], disposeSource: true },
      { geometry: new T.PlaneGeometry(140, 5.2), position: [0, -5.63, 8.8], rotation: [-Math.PI / 2, 0, 0], disposeSource: true },
      { geometry: new T.PlaneGeometry(5.2, 140), position: [-14.2, -5.63, -6], rotation: [-Math.PI / 2, 0, 0], disposeSource: true },
    ]),
  )
  group.add(new T.Mesh(roadGeo, asphaltMat))

  // Waterfront embankment & promenade between avenue and river
  addScaledBox(140, 0.34, 1.1, 0, -5.48, -12.85, promenadeMat)
  addScaledBox(140, 0.34, 1.1, 0, -5.48, -19.55, promenadeMat)

  // Cinematic Urban River (z = -16.2, width = 5.8) with GLSL skyline reflections
  const riverUniforms = {
    uTime: { value: 0 },
    uBaseColor: { value: new T.Color('#070D16') },
    uReflectColor: { value: new T.Color('#4B6682') },
    uWarmReflect: { value: new T.Color('#B89C80') },
    uShimmer: { value: 0.72 },
  }
  const riverMat = trackMat(
    new T.ShaderMaterial({
      uniforms: riverUniforms,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uBaseColor;
        uniform vec3 uReflectColor;
        uniform vec3 uWarmReflect;
        uniform float uShimmer;
        varying vec2 vUv;
        varying vec3 vWorldPos;

        void main() {
          float x = vWorldPos.x;
          float z = vWorldPos.z;
          float ripple1 = sin(x * 1.45 + uTime * 1.35 + sin(z * 2.8) * 1.1) * 0.5 + 0.5;
          float ripple2 = sin(x * 3.1 - uTime * 0.95 + z * 4.2) * 0.5 + 0.5;
          float wave = ripple1 * 0.6 + ripple2 * 0.4;

          // Vertical skyline light reflection columns across the water
          float colA = pow(max(0.0, sin(x * 0.52 + 0.4)), 6.0);
          float colB = pow(max(0.0, sin(x * 0.87 - 1.3)), 8.0);
          float colC = pow(max(0.0, sin(x * 0.31 + 2.1)), 5.0);
          float centerBand = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.75, vUv.y);

          vec3 col = mix(uBaseColor, uReflectColor * 0.62, wave * 0.32 * centerBand);
          col += uReflectColor * (colA * 0.55 + colC * 0.40) * (0.45 + 0.55 * wave) * uShimmer * centerBand;
          col += uWarmReflect * colB * (0.42 + 0.58 * ripple2) * uShimmer * centerBand;

          // Subtle riverside quay edge specular line
          float edgeGlow = (1.0 - smoothstep(0.0, 0.14, vUv.y)) + (1.0 - smoothstep(0.0, 0.14, 1.0 - vUv.y));
          col += uReflectColor * edgeGlow * 0.14;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  )
  const riverMesh = new T.Mesh(trackGeo(new T.PlaneGeometry(140, 5.8)), riverMat)
  riverMesh.rotation.x = -Math.PI / 2
  riverMesh.position.set(0, -5.60, -16.2)
  group.add(riverMesh)

  // Dashed lane markings (1 InstancedMesh)
  const dashGeo = trackGeo(new T.PlaneGeometry(1.3, 0.11))
  const dashPositions: Array<{ x: number; z: number; rotY: number }> = []
  for (let x = -48; x <= 48; x += 3.6) {
    dashPositions.push({ x, z: -9.8, rotY: 0 })
    dashPositions.push({ x, z: 8.8, rotY: 0 })
  }
  for (let z = -48; z <= 36; z += 3.6) {
    dashPositions.push({ x: 15.6, z, rotY: Math.PI / 2 })
    dashPositions.push({ x: -14.2, z, rotY: Math.PI / 2 })
  }
  const dashes = new T.InstancedMesh(dashGeo, laneMarkMat, dashPositions.length)
  dashPositions.forEach((d, i) => {
    dummy.position.set(d.x, -5.615, d.z)
    dummy.rotation.set(-Math.PI / 2, 0, d.rotY)
    dummy.scale.set(1, 1, 1)
    dummy.updateMatrix()
    dashes.setMatrixAt(i, dummy.matrix)
  })
  group.add(dashes)

  // Promenade & avenue streetlamp light pools (1 InstancedMesh)
  const lampPoolMat = trackMat(
    new T.MeshBasicMaterial({
      map: radialTex,
      color: '#B8B0A4',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  const lampPoolGeo = trackGeo(new T.PlaneGeometry(3.4, 3.4))
  const lampCoords: Array<[number, number]> = [
    [-22, -12.6], [-14, -12.6], [-6, -12.6], [2, -12.6], [10, -12.6], [18, -12.6],
    [-16, -7.2], [-8, -7.2], [0, -7.2], [8, -7.2],
    [12.4, -5.5], [12.4, 0.5], [12.4, 5.5],
    [-8, 6.2], [2, 6.2],
  ]
  const lampPools = new T.InstancedMesh(lampPoolGeo, lampPoolMat, lampCoords.length)
  lampCoords.forEach(([lx, lz], i) => {
    dummy.position.set(lx, -5.605, lz)
    dummy.rotation.set(-Math.PI / 2, 0, 0)
    dummy.scale.set(1, 1, 1)
    dummy.updateMatrix()
    lampPools.setMatrixAt(i, dummy.matrix)
  })
  group.add(lampPools)

  // ── 5. Sober 3-Tier Architectural Skyline (Near detail + Mid silhouettes + Far horizon) ──
  interface TowerSpec {
    x: number
    z: number
    w: number
    d: number
    h: number
    tier: 1 | 2
    style: 'setback' | 'spire' | 'glass' | 'midrise'
    matIdx: 0 | 1 | 2
    windowsFront?: boolean
    windowsRight?: boolean
    windowsLeft?: boolean
  }

  const towers: TowerSpec[] = [
    // Tier 1: Near riverfront & flanking blocks (only tier with subtle individual windows)
    { x: -30.5, z: -24.5, w: 4.8, d: 4.4, h: 12.2, tier: 1, style: 'setback', matIdx: 0, windowsFront: true, windowsRight: true },
    { x: -23.5, z: -23.6, w: 3.8, d: 3.8, h: 14.8, tier: 1, style: 'spire', matIdx: 1, windowsFront: true, windowsRight: true },
    { x: -17.2, z: -24.8, w: 4.6, d: 4.2, h: 9.8, tier: 1, style: 'glass', matIdx: 2, windowsFront: true, windowsRight: true },
    { x: -11.0, z: -23.4, w: 4.0, d: 4.0, h: 15.6, tier: 1, style: 'setback', matIdx: 1, windowsFront: true, windowsRight: true },
    { x: -4.8, z: -24.6, w: 4.2, d: 4.0, h: 11.4, tier: 1, style: 'glass', matIdx: 0, windowsFront: true, windowsRight: true },
    { x: 1.4, z: -23.5, w: 4.4, d: 4.2, h: 16.4, tier: 1, style: 'spire', matIdx: 1, windowsFront: true, windowsRight: true, windowsLeft: true },
    { x: 8.2, z: -24.4, w: 4.8, d: 4.4, h: 12.6, tier: 1, style: 'setback', matIdx: 2, windowsFront: true, windowsLeft: true },
    { x: 15.6, z: -23.8, w: 4.2, d: 4.0, h: 14.4, tier: 1, style: 'glass', matIdx: 1, windowsFront: true, windowsLeft: true },
    { x: 22.8, z: -23.2, w: 4.6, d: 4.4, h: 17.2, tier: 1, style: 'spire', matIdx: 1, windowsFront: true, windowsLeft: true },

    // Tier 2: Mid-ground clean architectural silhouettes receding into atmospheric haze (no busy window quads)
    { x: -36.5, z: -33.5, w: 5.8, d: 5.4, h: 18.5, tier: 2, style: 'setback', matIdx: 0 },
    { x: -27.4, z: -32.8, w: 5.2, d: 5.0, h: 22.4, tier: 2, style: 'spire', matIdx: 1 },
    { x: -19.2, z: -34.2, w: 5.0, d: 4.8, h: 16.8, tier: 2, style: 'glass', matIdx: 2 },
    { x: -12.4, z: -32.4, w: 4.8, d: 4.8, h: 24.8, tier: 2, style: 'spire', matIdx: 1 },
    { x: -5.4, z: -34.5, w: 5.4, d: 5.0, h: 19.6, tier: 2, style: 'setback', matIdx: 0 },
    { x: 2.2, z: -33.0, w: 5.0, d: 5.0, h: 26.2, tier: 2, style: 'spire', matIdx: 1 },
    { x: 10.6, z: -34.0, w: 5.4, d: 4.8, h: 20.5, tier: 2, style: 'glass', matIdx: 2 },
    { x: 19.4, z: -32.6, w: 5.2, d: 5.0, h: 23.2, tier: 2, style: 'setback', matIdx: 0 },
    { x: 28.6, z: -31.8, w: 5.8, d: 5.2, h: 21.0, tier: 2, style: 'spire', matIdx: 1 },

    // East skyline across East Boulevard (panoramic skyline framed right behind the Balcony)
    { x: 23.6, z: -13.5, w: 4.4, d: 4.6, h: 14.8, tier: 1, style: 'setback', matIdx: 1, windowsFront: true, windowsLeft: true },
    { x: 23.8, z: -5.2, w: 4.4, d: 4.4, h: 11.4, tier: 1, style: 'glass', matIdx: 2, windowsFront: true, windowsLeft: true },
    { x: 31.2, z: -16.5, w: 5.4, d: 5.2, h: 22.8, tier: 2, style: 'spire', matIdx: 1 },
    { x: 31.6, z: -6.8, w: 5.2, d: 5.0, h: 18.6, tier: 2, style: 'setback', matIdx: 0 },
    { x: 31.4, z: 2.8, w: 5.0, d: 4.8, h: 13.8, tier: 2, style: 'glass', matIdx: 2 },
    // Low foreground east & south buildings kept below camera sightline (h <= 4.3 -> topY <= -1.3)
    { x: 23.2, z: 6.4, w: 5.8, d: 5.6, h: 4.3, tier: 1, style: 'midrise', matIdx: 0, windowsLeft: true, windowsFront: true },
    { x: 23.6, z: 15.6, w: 6.4, d: 6.0, h: 4.0, tier: 2, style: 'midrise', matIdx: 2 },

    // West skyline
    { x: -22.2, z: -10.5, w: 5.2, d: 5.6, h: 14.5, tier: 1, style: 'setback', matIdx: 0, windowsFront: true, windowsRight: true },
    { x: -21.8, z: 0.5, w: 5.4, d: 5.4, h: 11.2, tier: 1, style: 'glass', matIdx: 2, windowsFront: true, windowsRight: true },
    { x: -21.4, z: 11.4, w: 6.4, d: 6.2, h: 4.4, tier: 2, style: 'midrise', matIdx: 0 },

    // South foreground low-rise frames
    { x: -9.5, z: 16.0, w: 7.4, d: 5.8, h: 4.1, tier: 2, style: 'midrise', matIdx: 0 },
    { x: 0.5, z: 16.4, w: 7.2, d: 5.8, h: 3.8, tier: 2, style: 'midrise', matIdx: 2 },
    { x: 10.5, z: 16.0, w: 7.0, d: 5.8, h: 4.0, tier: 2, style: 'midrise', matIdx: 0 },
  ]

  const bodyBuckets: [T.Matrix4[], T.Matrix4[], T.Matrix4[], T.Matrix4[]] = [[], [], [], []]
  const trimMatrices: T.Matrix4[] = []
  const spireMatrices: T.Matrix4[] = []
  const beaconMatrices: T.Matrix4[] = []

  const winDim: T.Matrix4[] = []
  const winLit: Array<{ matrix: T.Matrix4; tone: 0 | 1 | 2 | 3 }> = []

  const pushBox = (bucket: T.Matrix4[], x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    dummy.position.set(x, y, z)
    dummy.rotation.set(0, 0, 0)
    dummy.scale.set(sx, sy, sz)
    dummy.updateMatrix()
    bucket.push(dummy.matrix.clone())
  }

  const pushWin = (
    wx: number,
    wy: number,
    wz: number,
    rotY: number,
    scaleX: number,
    scaleY: number,
    floorLitBias: number,
  ) => {
    const p = rand()
    dummy.position.set(wx, wy, wz)
    dummy.rotation.set(0, rotY, 0)
    dummy.scale.set(scaleX, scaleY, 1)
    dummy.updateMatrix()
    const m = dummy.matrix.clone()
    if (p > floorLitBias) {
      winDim.push(m)
    } else {
      const tint = rand()
      const tone: 0 | 1 | 2 | 3 = tint < 0.44 ? 0 : tint < 0.72 ? 1 : tint < 0.90 ? 2 : 3
      winLit.push({ matrix: m, tone })
    }
  }

  const baseY = -5.65
  for (const t of towers) {
    const bucket = t.tier === 2 ? bodyBuckets[3] : bodyBuckets[t.matIdx]
    const mainH = t.style === 'setback' ? t.h * 0.68 : t.style === 'spire' ? t.h * 0.78 : t.h
    pushBox(bucket, t.x, baseY + mainH / 2, t.z, t.w, mainH, t.d)
    if (t.tier === 1) {
      pushBox(trimMatrices, t.x, baseY + mainH + 0.04, t.z, t.w + 0.14, 0.11, t.d + 0.14)
    }

    // Stepped upper setbacks & slender spires for skyscraper silhouettes
    let crownTop = baseY + mainH
    if (t.style === 'setback') {
      const h2 = t.h * 0.22
      pushBox(bucket, t.x, crownTop + h2 / 2, t.z, t.w * 0.72, h2, t.d * 0.72)
      if (t.tier === 1) pushBox(trimMatrices, t.x, crownTop + h2 + 0.04, t.z, t.w * 0.74, 0.10, t.d * 0.74)
      crownTop += h2
      const h3 = t.h * 0.10
      pushBox(bucket, t.x, crownTop + h3 / 2, t.z, t.w * 0.42, h3, t.d * 0.42)
      crownTop += h3
    } else if (t.style === 'spire') {
      const h2 = t.h * 0.16
      pushBox(bucket, t.x, crownTop + h2 / 2, t.z, t.w * 0.64, h2, t.d * 0.64)
      if (t.tier === 1) pushBox(trimMatrices, t.x, crownTop + h2 + 0.04, t.z, t.w * 0.67, 0.10, t.d * 0.67)
      const spireH = 2.6 + rand() * 2.0
      const spireBase = baseY + t.h * 0.80
      pushBox(spireMatrices, t.x, spireBase + spireH / 2, t.z, 0.11, spireH, 0.11)
      pushBox(beaconMatrices, t.x, spireBase + spireH + 0.08, t.z, 0.16, 0.16, 0.16)
      crownTop += h2
    } else if (t.style === 'glass') {
      const pentH = 0.85
      pushBox(bucket, t.x, crownTop + pentH / 2, t.z, t.w * 0.56, pentH, t.d * 0.56)
      if (t.tier === 1) pushBox(trimMatrices, t.x, crownTop + pentH + 0.04, t.z, t.w * 0.58, 0.09, t.d * 0.58)
    }

    // Restrained micro-windows only on Tier 1 facades so distant tiers stay calm behind the glass
    if (t.tier !== 1) continue
    const isRibbon = t.style === 'glass'
    const stepX = isRibbon ? .68 : .56
    const stepY = .68
    const sx = isRibbon ? .34 : .16
    const sy = isRibbon ? 0.10 : 0.18
    const yStart = baseY + 1.5
    const yEnd = baseY + mainH - 0.6

    for (let wy = yStart; wy < yEnd; wy += stepY) {
      const floorBias = rand() < .22 ? .38 : .14
      if (t.windowsFront) {
        for (let wx = t.x - t.w * 0.39; wx <= t.x + t.w * 0.39; wx += stepX) {
          pushWin(wx, wy, t.z + t.d / 2 + 0.06, 0, sx, sy, floorBias)
        }
      }
      if (t.windowsRight) {
        for (let wz = t.z - t.d * 0.37; wz <= t.z + t.d * 0.37; wz += stepX) {
          pushWin(t.x + t.w / 2 + 0.06, wy, wz, Math.PI / 2, sx, sy, floorBias)
        }
      }
      if (t.windowsLeft) {
        for (let wz = t.z - t.d * 0.37; wz <= t.z + t.d * 0.37; wz += stepX) {
          pushWin(t.x - t.w / 2 - 0.06, wy, wz, -Math.PI / 2, sx, sy, floorBias)
        }
      }
    }
  }

  const fallbackBodies: T.InstancedMesh[] = []
  const addInstancedBoxes = (matrices: T.Matrix4[], mat: T.Material, trackFallback = false) => {
    if (!matrices.length) return
    const inst = new T.InstancedMesh(boxGeo, mat, matrices.length)
    matrices.forEach((m, i) => inst.setMatrixAt(i, m))
    group.add(inst)
    if (trackFallback) fallbackBodies.push(inst)
  }
  addInstancedBoxes(bodyBuckets[0], towerDarkMat, true)
  addInstancedBoxes(bodyBuckets[1], towerGlassMat, true)
  addInstancedBoxes(bodyBuckets[2], towerMidMat, true)
  addInstancedBoxes(bodyBuckets[3], midTierMat, true)
  addInstancedBoxes(trimMatrices, towerTrimMat, true)
  addInstancedBoxes(spireMatrices, spireMat)
  addInstancedBoxes(beaconMatrices, beaconMat)

  // Tier 3: Distant horizon panoramic skyline ribbon (1 draw call) + soft atmospheric haze veil (1 draw call)
  const horizonCanvas = document.createElement('canvas')
  horizonCanvas.width = 1024
  horizonCanvas.height = 256
  const hctx = horizonCanvas.getContext('2d')!
  const horizonTex = new T.CanvasTexture(horizonCanvas)
  horizonTex.colorSpace = T.SRGBColorSpace
  textures.push(horizonTex)

  const horizonSpecs = Array.from({ length: 34 }, (_, i) => {
    const bw = 18 + Math.floor(rand() * 26)
    const bh = 54 + Math.floor(rand() * 116)
    const bx = Math.floor((i / 34) * 1024) - 4 + Math.floor(rand() * 8)
    const hasSpire = rand() < 0.24
    const dots: Array<[number, number]> = []
    for (let d = 0; d < 10; d++) {
      if (rand() < 0.58) {
        dots.push([bx + 4 + Math.floor(rand() * Math.max(4, bw - 8)), 256 - bh + 12 + Math.floor(rand() * Math.max(12, bh - 26))])
      }
    }
    return { bx, bw, bh, hasSpire, dots }
  })

  const paintHorizon = (bodyTop: string, bodyBot: string, dotColor: string, dotAlpha: number) => {
    hctx.clearRect(0, 0, 1024, 256)
    const grad = hctx.createLinearGradient(0, 56, 0, 256)
    grad.addColorStop(0, bodyTop)
    grad.addColorStop(1, bodyBot)
    hctx.fillStyle = grad
    for (const b of horizonSpecs) {
      hctx.fillRect(b.bx, 256 - b.bh, b.bw, b.bh)
      if (b.bw > 24) {
        hctx.fillRect(b.bx + Math.floor(b.bw * 0.18), 256 - b.bh - 10, Math.floor(b.bw * 0.64), 10)
      }
      if (b.hasSpire) {
        hctx.fillRect(b.bx + Math.floor(b.bw / 2) - 1, 256 - b.bh - 22, 2, 22)
      }
    }
    if (dotAlpha > 0.02) {
      hctx.fillStyle = dotColor
      hctx.globalAlpha = dotAlpha
      for (const b of horizonSpecs) {
        for (const [dx, dy] of b.dots) hctx.fillRect(dx, dy, 2, 2)
      }
      hctx.globalAlpha = 1
    }
    horizonTex.needsUpdate = true
  }

  const horizonMat = trackMat(
    new T.MeshBasicMaterial({
      map: horizonTex,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
      fog: true,
    }),
  )
  const horizonMesh = new T.Mesh(trackGeo(new T.PlaneGeometry(148, 16)), horizonMat)
  horizonMesh.position.set(0, 2.0, -48.5)
  group.add(horizonMesh)

  const hazeCanvas = document.createElement('canvas')
  hazeCanvas.width = 64
  hazeCanvas.height = 128
  const hzctx = hazeCanvas.getContext('2d')!
  const hzGrad = hzctx.createLinearGradient(0, 0, 0, 128)
  hzGrad.addColorStop(0, 'rgba(255,255,255,0)')
  hzGrad.addColorStop(0.55, 'rgba(255,255,255,0.28)')
  hzGrad.addColorStop(0.85, 'rgba(255,255,255,0.62)')
  hzGrad.addColorStop(1, 'rgba(255,255,255,0.18)')
  hzctx.fillStyle = hzGrad
  hzctx.fillRect(0, 0, 64, 128)
  const hazeTex = new T.CanvasTexture(hazeCanvas)
  hazeTex.colorSpace = T.SRGBColorSpace
  textures.push(hazeTex)

  const hazeMat = trackMat(
    new T.MeshBasicMaterial({
      map: hazeTex,
      color: '#B8D0E6',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      fog: false,
    }),
  )
  const hazeMesh = new T.Mesh(trackGeo(new T.PlaneGeometry(132, 18)), hazeMat)
  hazeMesh.position.set(0, 3.2, -37.0)
  group.add(hazeMesh)

  // Async load baked/normalized CC0 City Kit Commercial skyscraper archetypes (ciudad.gltf) -> instanced draw calls
  let disposedCity = false
  const cityModelInsts: T.InstancedMesh[] = []
  const cityLoader = new GLTFLoader()
  void cityLoader.loadAsync('/prueba3d/piloto/ciudad.gltf').then(gltf => {
    if (disposedCity) return
    const archetypes = new Map<string, T.BufferGeometry>()
    gltf.scene.traverse(obj => {
      if (obj instanceof T.Mesh && obj.geometry) {
        archetypes.set(obj.name, obj.geometry)
      }
    })
    const skyNames = ['Skyscraper_A', 'Skyscraper_B', 'Skyscraper_C', 'Skyscraper_D', 'Skyscraper_E'].filter(n => archetypes.has(n))
    const midNames = ['Midrise_A', 'Midrise_B', 'Midrise_C'].filter(n => archetypes.has(n))
    if (!skyNames.length) return

    const buckets = new Map<string, { mat: T.Material; matrices: T.Matrix4[] }>()
    const mats = [towerDarkMat, towerGlassMat, towerMidMat]
    towers.forEach((t, idx) => {
      const isMid = t.style === 'midrise' && midNames.length > 0
      const name = isMid ? midNames[idx % midNames.length] : skyNames[idx % skyNames.length]
      const key = `${t.tier}:${name}`
      let entry = buckets.get(key)
      if (!entry) {
        const matIndex = isMid ? 0 : skyNames.indexOf(name) % 3
        entry = { mat: t.tier === 2 ? midTierMat : mats[matIndex], matrices: [] }
        buckets.set(key, entry)
      }
      const mainH = t.style === 'setback' ? t.h * 0.72 : t.style === 'spire' ? t.h * 0.80 : t.h
      dummy.position.set(t.x, baseY, t.z)
      dummy.rotation.set(0, (idx % 4) * (Math.PI / 2), 0)
      dummy.scale.set(t.w * 0.985, mainH, t.d * 0.985)
      dummy.updateMatrix()
      entry.matrices.push(dummy.matrix.clone())
    })
    for (const [key, entry] of buckets) {
      const archName = key.split(':')[1]
      const geo = archetypes.get(archName)
      if (!geo || !entry.matrices.length) continue
      const inst = new T.InstancedMesh(geo, entry.mat, entry.matrices.length)
      entry.matrices.forEach((m, i) => inst.setMatrixAt(i, m))
      inst.instanceMatrix.needsUpdate = true
      group.add(inst)
      cityModelInsts.push(inst)
      geometries.push(geo)
    }
    if (cityModelInsts.length > 0) {
      for (const fb of fallbackBodies) fb.visible = false
    }
  }).catch(() => {
    // Graceful fallback to stepped skyscraper boxes if ciudad.gltf is absent
  })

  const unitWinGeo = trackGeo(new T.PlaneGeometry(1, 1))
  if (winDim.length) {
    const dimInst = new T.InstancedMesh(unitWinGeo, winDimMat, winDim.length)
    winDim.forEach((m, i) => dimInst.setMatrixAt(i, m))
    group.add(dimInst)
    fallbackBodies.push(dimInst)
  }
  const winLitInst = winLit.length ? new T.InstancedMesh(unitWinGeo, winLitMat, winLit.length) : null
  if (winLitInst) {
    winLit.forEach((entry, i) => winLitInst.setMatrixAt(i, entry.matrix))
    group.add(winLitInst)
  }
  const winColorTmp = new T.Color()
  const tintWindows = (palette: readonly [string, string, string, string], opacity: number) => {
    winLitMat.opacity = opacity
    if (!winLitInst) return
    const cols = palette.map(hex => new T.Color(hex))
    for (let i = 0; i < winLit.length; i++) {
      winColorTmp.copy(cols[winLit[i].tone])
      winLitInst.setColorAt(i, winColorTmp)
    }
    if (winLitInst.instanceColor) winLitInst.instanceColor.needsUpdate = true
  }

  // ── 6. 100% Instanced Moving Traffic (5 draw calls total instead of 126!) ──
  const cars: TrafficCar[] = []
  const laneSpecs: Array<{ axis: 'x' | 'z'; coord: number; dir: 1 | -1; count: number; speed: number; span: number }> = [
    { axis: 'x', coord: -8.8, dir: 1, count: 6, speed: 5.4, span: 100 },
    { axis: 'x', coord: -10.8, dir: -1, count: 6, speed: 6.1, span: 100 },
    { axis: 'z', coord: 14.4, dir: 1, count: 4, speed: 4.8, span: 92 },
    { axis: 'z', coord: 16.8, dir: -1, count: 4, speed: 5.3, span: 92 },
    { axis: 'x', coord: 7.8, dir: 1, count: 3, speed: 4.2, span: 82 },
    { axis: 'x', coord: 9.8, dir: -1, count: 3, speed: 4.7, span: 82 },
  ]
  for (const spec of laneSpecs) {
    for (let i = 0; i < spec.count; i++) {
      cars.push({
        axis: spec.axis,
        coord: spec.coord,
        dir: spec.dir,
        span: spec.span,
        speed: spec.speed,
        phase: (i + rand() * 0.4) / spec.count,
        y: -5.50,
      })
    }
  }

  const chassisMat = trackMat(new T.MeshStandardMaterial({ color: '#161922', roughness: 0.46, metalness: 0.45 }))
  const headBulbMat = trackMat(new T.MeshBasicMaterial({ color: '#E6EFF8' }))
  const tailBulbMat = trackMat(new T.MeshBasicMaterial({ color: '#B43E42' }))
  const headStreakMat = trackMat(
    new T.MeshBasicMaterial({
      map: radialTex,
      color: '#DDE8F4',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  const tailStreakMat = trackMat(
    new T.MeshBasicMaterial({
      map: radialTex,
      color: '#A8383C',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )

  const carBodyInst = new T.InstancedMesh(trackGeo(new T.BoxGeometry(0.48, 0.22, 0.98)), chassisMat, cars.length)
  const headLightInst = new T.InstancedMesh(trackGeo(new T.BoxGeometry(0.38, 0.06, 0.05)), headBulbMat, cars.length)
  const tailLightInst = new T.InstancedMesh(trackGeo(new T.BoxGeometry(0.38, 0.06, 0.05)), tailBulbMat, cars.length)
  const streakGeo = trackGeo(new T.PlaneGeometry(0.66, 2.2))
  const headStreakInst = new T.InstancedMesh(streakGeo, headStreakMat, cars.length)
  const tailStreakInst = new T.InstancedMesh(streakGeo, tailStreakMat, cars.length)
  group.add(carBodyInst, headLightInst, tailLightInst, headStreakInst, tailStreakInst)

  // ── 7. Exterior & Balcony Rain (1 InstancedMesh + wet balcony sheen) ──────
  // Strictly clipped outside the building envelope (x >= eastWall + 0.55 on balcony, or z <= northWall - 0.55 outside north glass)
  const maxDrops = 320
  const drops: RainDrop[] = Array.from({ length: maxDrops }, () => {
    const nearBalcony = rand() < 0.64
    return {
      x: nearBalcony ? eastWall + 0.62 + rand() * 4.55 : -11.5 + rand() * 20.5,
      y: -1.5 + rand() * 8.2,
      z: nearBalcony ? balconyNorth + 0.15 + rand() * (balconySouth - balconyNorth - 0.30) : northWall - 0.65 - rand() * 4.2,
      speed: 7.4 + rand() * 3.6,
      len: 0.32 + rand() * 0.24,
    }
  })
  const rainMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#C6DAF0',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  )
  const rainInst = new T.InstancedMesh(trackGeo(new T.BoxGeometry(0.010, 1, 0.010)), rainMat, maxDrops)
  rainInst.visible = false
  group.add(rainInst)

  // Subtle wet shimmer overlay on the balcony deck visible when raining
  const wetDeckMat = trackMat(
    new T.MeshBasicMaterial({
      map: radialTex,
      color: '#9CBAD6',
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  const wetDeckMesh = new T.Mesh(trackGeo(new T.PlaneGeometry(4.3, 6.8)), wetDeckMat)
  wetDeckMesh.rotation.x = -Math.PI / 2
  wetDeckMesh.position.set(11.85, 0.012, 0.1)
  wetDeckMesh.visible = false
  group.add(wetDeckMesh)

  let simTime = 0
  let lastElapsed: number | null = null
  let appliedPhase: DayPhase | null = null

  const updateTraffic = (t: number, phase: DayPhase) => {
    const isDay = phase === 'día'
    headStreakMat.opacity = isDay ? 0.03 : phase === 'noche' ? 0.30 : 0.16
    tailStreakMat.opacity = isDay ? 0.02 : phase === 'noche' ? 0.24 : 0.14

    for (let i = 0; i < cars.length; i++) {
      const c = cars[i]
      const progress = (((c.phase + (t * c.speed) / c.span) % 1) + 1) % 1
      const pos = (progress - 0.5) * c.span * c.dir
      const cx = c.axis === 'x' ? pos : c.coord
      const cz = c.axis === 'x' ? c.coord : pos
      const yaw = c.axis === 'x' ? (c.dir === 1 ? Math.PI / 2 : -Math.PI / 2) : c.dir === 1 ? 0 : Math.PI
      const fx = Math.sin(yaw)
      const fz = Math.cos(yaw)

      dummy.position.set(cx, c.y, cz)
      dummy.rotation.set(0, yaw, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      carBodyInst.setMatrixAt(i, dummy.matrix)

      dummy.position.set(cx + fx * 0.50, c.y, cz + fz * 0.50)
      dummy.updateMatrix()
      headLightInst.setMatrixAt(i, dummy.matrix)

      dummy.position.set(cx - fx * 0.50, c.y, cz - fz * 0.50)
      dummy.updateMatrix()
      tailLightInst.setMatrixAt(i, dummy.matrix)

      dummy.position.set(cx + fx * 1.38, -5.605, cz + fz * 1.38)
      dummy.rotation.set(-Math.PI / 2, 0, yaw)
      dummy.updateMatrix()
      headStreakInst.setMatrixAt(i, dummy.matrix)

      dummy.position.set(cx - fx * 1.25, -5.605, cz - fz * 1.25)
      dummy.updateMatrix()
      tailStreakInst.setMatrixAt(i, dummy.matrix)
    }
    carBodyInst.instanceMatrix.needsUpdate = true
    headLightInst.instanceMatrix.needsUpdate = true
    tailLightInst.instanceMatrix.needsUpdate = true
    headStreakInst.instanceMatrix.needsUpdate = true
    tailStreakInst.instanceMatrix.needsUpdate = true
  }

  const updateRain = (t: number, phase: DayPhase, rainScale: number, forceRain: boolean) => {
    // Natural occasional rain: 24s gentle shower every 84s at night/dusk, or forced in balcony showcase
    const cycle = t % 84
    const naturalRain =
      (phase === 'noche' || phase === 'atardecer') && cycle > 14 && cycle < 38
        ? Math.sin(((cycle - 14) / 24) * Math.PI)
        : 0
    const strength = forceRain ? 1.0 : naturalRain
    const activeCount = Math.floor(maxDrops * Math.max(0, Math.min(1, rainScale)))
    if (strength <= 0.02 || activeCount <= 0) {
      rainInst.visible = false
      wetDeckMesh.visible = false
      return
    }
    rainInst.visible = true
    rainInst.count = activeCount
    rainMat.opacity = (phase === 'día' ? 0.20 : 0.36) * strength
    wetDeckMesh.visible = true
    wetDeckMat.opacity = (phase === 'día' ? 0.08 : 0.16) * strength

    for (let i = 0; i < activeCount; i++) {
      const d = drops[i]
      const y = 6.2 - (((6.2 - d.y + t * d.speed) % 8.2) + 8.2) % 8.2
      dummy.position.set(d.x - (6.2 - y) * 0.055, y, d.z)
      dummy.rotation.set(0, 0, 0.07)
      dummy.scale.set(1, d.len, 1)
      dummy.updateMatrix()
      rainInst.setMatrixAt(i, dummy.matrix)
    }
    rainInst.instanceMatrix.needsUpdate = true
  }

  const applyPhase = (phase: DayPhase) => {
    if (appliedPhase === phase) return
    appliedPhase = phase

    if (phase === 'día') {
      nightCelestials.visible = false
      dayCelestials.visible = true
      sunHalo.position.set(-14, 18, -48)
      sunHalo.scale.set(12.5, 12.5, 1)
      sunHaloMat.color.set('#FFF9EC')
      sunHaloMat.opacity = 0.52
      cloudMat.color.set('#EFF5FB')
      cloudMat.opacity = 0.34

      skyUniforms.uZenith.value.set('#3E6FA2')
      skyUniforms.uMid.value.set('#7CA9D2')
      skyUniforms.uHorizon.value.set('#C8DDF0')
      skyUniforms.uGlow.value.set('#E2EEF8')
      skyUniforms.uGlowStrength.value = 0.14

      towerDarkMat.color.set('#6F7E90')
      towerGlassMat.color.set('#66819A')
      towerMidMat.color.set('#7E8C9C')
      midTierMat.color.set('#8FA2B6')
      towerTrimMat.color.set('#96A2AE')
      hostWallMat.color.set('#64707E')
      hostPilasterMat.color.set('#8E98A4')
      groundMat.color.set('#687480')
      sidewalkMat.color.set('#88929C')
      asphaltMat.color.set('#505964')
      laneMarkMat.color.set('#B4BEC8')
      promenadeMat.color.set('#808B96')

      winDimMat.color.set('#4D6176')
      winHostLitMat.color.set('#7894AE')
      tintWindows(['#6C849C', '#7F98B0', '#607890', '#88A0B8'], 0.16)
      paintHorizon('#8EA6BE', '#B4CADE', '#D8E6F2', 0)
      horizonMat.opacity = 0.54
      hazeMat.color.set('#BCD2E6')
      hazeMat.opacity = 0.34
      lampPoolMat.opacity = 0.0

      riverUniforms.uBaseColor.value.set('#4B78A0')
      riverUniforms.uReflectColor.value.set('#A8CBE6')
      riverUniforms.uWarmReflect.value.set('#DCE8F2')
      riverUniforms.uShimmer.value = 0.38
    } else if (phase === 'amanecer') {
      nightCelestials.visible = false
      dayCelestials.visible = true
      sunHalo.position.set(12, 7.5, -46)
      sunHalo.scale.set(22, 13, 1)
      sunHaloMat.color.set('#F5BC90')
      sunHaloMat.opacity = 0.72
      cloudMat.color.set('#E8C0AC')
      cloudMat.opacity = 0.38

      skyUniforms.uZenith.value.set('#283B64')
      skyUniforms.uMid.value.set('#846884')
      skyUniforms.uHorizon.value.set('#DF9E78')
      skyUniforms.uGlow.value.set('#F2BF98')
      skyUniforms.uGlowStrength.value = 0.46

      towerDarkMat.color.set('#3A4054')
      towerGlassMat.color.set('#4D5A74')
      towerMidMat.color.set('#484A5E')
      midTierMat.color.set('#58546C')
      towerTrimMat.color.set('#968C8E')
      hostWallMat.color.set('#383C4C')
      hostPilasterMat.color.set('#928A8C')
      groundMat.color.set('#303342')
      sidewalkMat.color.set('#505262')
      asphaltMat.color.set('#2C303D')
      laneMarkMat.color.set('#8C8B96')
      promenadeMat.color.set('#505264')

      winDimMat.color.set('#343E54')
      winHostLitMat.color.set('#7A8EA8')
      tintWindows(['#7088A4', '#949CA8', '#B89680', '#C6A68C'], 0.44)
      paintHorizon('#5B536E', '#987A84', '#E0BFA4', 0.24)
      horizonMat.opacity = 0.78
      hazeMat.color.set('#947C8C')
      hazeMat.opacity = 0.30
      lampPoolMat.opacity = 0.12

      riverUniforms.uBaseColor.value.set('#364260')
      riverUniforms.uReflectColor.value.set('#B492AA')
      riverUniforms.uWarmReflect.value.set('#E0AC88')
      riverUniforms.uShimmer.value = 0.58
    } else if (phase === 'atardecer') {
      nightCelestials.visible = false
      dayCelestials.visible = true
      sunHalo.position.set(-14, 6.8, -46)
      sunHalo.scale.set(24, 14, 1)
      sunHaloMat.color.set('#E48458')
      sunHaloMat.opacity = 0.76
      cloudMat.color.set('#CE8A76')
      cloudMat.opacity = 0.36

      skyUniforms.uZenith.value.set('#1C2246')
      skyUniforms.uMid.value.set('#724462')
      skyUniforms.uHorizon.value.set('#D4724A')
      skyUniforms.uGlow.value.set('#E48C60')
      skyUniforms.uGlowStrength.value = 0.50

      towerDarkMat.color.set('#28263C')
      towerGlassMat.color.set('#3A3754')
      towerMidMat.color.set('#332E46')
      midTierMat.color.set('#443856')
      towerTrimMat.color.set('#8A7678')
      hostWallMat.color.set('#282538')
      hostPilasterMat.color.set('#8A787A')
      groundMat.color.set('#1D1A2B')
      sidewalkMat.color.set('#383244')
      asphaltMat.color.set('#1E1B2B')
      laneMarkMat.color.set('#7A7080')
      promenadeMat.color.set('#3C354A')

      winDimMat.color.set('#28273E')
      winHostLitMat.color.set('#7884A0')
      tintWindows(['#6C7C98', '#9894A4', '#BA8A6E', '#C8A482'], 0.52)
      paintHorizon('#423452', '#7E5466', '#E0B28C', 0.32)
      horizonMat.opacity = 0.80
      hazeMat.color.set('#7A566E')
      hazeMat.opacity = 0.28
      lampPoolMat.opacity = 0.18

      riverUniforms.uBaseColor.value.set('#26223C')
      riverUniforms.uReflectColor.value.set('#966E92')
      riverUniforms.uWarmReflect.value.set('#DE8E62')
      riverUniforms.uShimmer.value = 0.66
    } else {
      // Noche (sober deep-blue skyline that lets the illuminated lab stay the focal point)
      nightCelestials.visible = true
      dayCelestials.visible = false

      skyUniforms.uZenith.value.set('#0F1828')
      skyUniforms.uMid.value.set('#17253B')
      skyUniforms.uHorizon.value.set('#243852')
      skyUniforms.uGlow.value.set('#304766')
      skyUniforms.uGlowStrength.value = 0.40

      towerDarkMat.color.set('#1A2434')
      towerGlassMat.color.set('#223248')
      towerMidMat.color.set('#232D3F')
      midTierMat.color.set('#1E2C40')
      towerTrimMat.color.set('#5C6674')
      hostWallMat.color.set('#181E2A')
      hostPilasterMat.color.set('#666E78')
      groundMat.color.set('#0C111A')
      sidewalkMat.color.set('#1E2430')
      asphaltMat.color.set('#10141D')
      laneMarkMat.color.set('#4C586A')
      promenadeMat.color.set('#262E3C')

      winDimMat.color.set('#161F2D')
      winHostLitMat.color.set('#62809E')
      tintWindows(['#6686A6', '#84A4C2', '#9C8B74', '#B4A086'], 0.72)
      paintHorizon('#1B2A40', '#253854', '#9CB4CC', 0.52)
      horizonMat.opacity = 0.80
      hazeMat.color.set('#1E2E46')
      hazeMat.opacity = 0.26
      lampPoolMat.opacity = 0.18

      riverUniforms.uBaseColor.value.set('#080E18')
      riverUniforms.uReflectColor.value.set('#44607E')
      riverUniforms.uWarmReflect.value.set('#A68E74')
      riverUniforms.uShimmer.value = 0.62
    }
    // Note: keep all 4 Colombia-time phases vivid and distinct (calm parameter preserved for API compatibility)
    void calm
  }

  applyPhase('noche')
  updateTraffic(0, 'noche')
  let trafficAt = 0
  let trafficPhase: DayPhase = 'noche'

  return {
    group,
    update(elapsed, phase, reducedMotion, opts) {
      applyPhase(phase)
      if (!reducedMotion) {
        if (lastElapsed !== null) {
          const dt = Math.max(0, Math.min(0.25, elapsed - lastElapsed))
          simTime += dt
        }
        lastElapsed = elapsed
      } else {
        lastElapsed = elapsed
      }
      riverUniforms.uTime.value = simTime
      // Gentle aviation beacon pulse at night/twilight
      const beaconPulse = reducedMotion ? 0.9 : 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(simTime * 2.4), 3)
      beaconMat.color.setRGB(0.76 * beaconPulse, 0.24 * beaconPulse, 0.26 * beaconPulse)

      if (dayCelestials.visible && !reducedMotion) {
        for (const c of cloudPlanes) {
          c.mesh.position.x = ((c.baseX + simTime * c.speed + 55) % 110) - 55
        }
      }

      if (phase !== trafficPhase || simTime - trafficAt >= 1 / 15) {
        updateTraffic(simTime, phase)
        trafficAt = simTime
        trafficPhase = phase
      }
      updateRain(simTime, phase, opts?.rainScale ?? 1.0, opts?.forceRain ?? false)
    },
    dispose() {
      disposedCity = true
      for (const g of geometries) g.dispose()
      for (const m of materials) m.dispose()
      for (const t of textures) t.dispose()
    },
  }
}
