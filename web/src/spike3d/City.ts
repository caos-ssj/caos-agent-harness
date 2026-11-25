import * as T from 'three'
import type { DayPhase } from './Period'
import { balconyEdge, balconyNorth, balconySouth, eastWall, frontCut, northWall, westWall } from './LabLayout'
import { mergeBakedGeometries } from './Batch'
import { createSkyline } from './Skyline'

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
          float band = exp(-pow((h - 0.10) * 7.5, 2.0)) * uGlowStrength * smoothstep(0.0, 0.14, h);
          col += uGlow * band;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  )
  const skyDome = new T.Mesh(trackGeo(new T.SphereGeometry(130, 32, 20)), skyMat)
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
  moonHalo.position.set(-24, 33, -104)
  moonHalo.scale.set(14, 14, 1)
  nightCelestials.add(moonHalo)

  const moonDisc = new T.Mesh(
    trackGeo(new T.CircleGeometry(1.4, 32)),
    trackMat(new T.MeshBasicMaterial({ color: '#E2EBF5', fog: false })),
  )
  moonDisc.position.set(-24, 33, -103.6)
  nightCelestials.add(moonDisc)

  const starCount = 120
  const starPositions = new Float32Array(starCount * 3)
  for (let i = 0; i < starCount; i++) {
    starPositions[i * 3] = -120 + rand() * 240
    starPositions[i * 3 + 1] = 18 + rand() * 56
    starPositions[i * 3 + 2] = -100 - rand() * 14
  }
  const starGeo = trackGeo(new T.BufferGeometry())
  starGeo.setAttribute('position', new T.BufferAttribute(starPositions, 3))
  const starsMat = trackMat(
    new T.PointsMaterial({ color: '#A8B8CC', size: 0.30, transparent: true, opacity: 0.65, fog: false }),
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
  sunHalo.position.set(-34, 40, -104)
  sunHalo.scale.set(36, 36, 1)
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
    [-58, 30, -102, 46, 6, 0.4],
    [-12, 37, -106, 58, 7, 0.3],
    [38, 29, -103, 46, 6, 0.36],
    [78, 34, -100, 48, 6, 0.28],
  ] as const) {
    const cloud = new T.Mesh(trackGeo(new T.PlaneGeometry(sx, sy)), cloudMat)
    cloud.position.set(cx, cy, cz)
    dayCelestials.add(cloud)
    cloudPlanes.push({ mesh: cloud, baseX: cx, speed: sp })
  }
  group.add(dayCelestials)

  // ── 2. Shared Architectural, Street & River Materials ──────────────────────
  const hostWallMat = trackMat(
    new T.MeshStandardMaterial({ color: '#161A22', roughness: 0.62, metalness: 0.22 }),
  )
  const hostPilasterMat = trackMat(
    new T.MeshStandardMaterial({ color: '#646C76', roughness: 0.42, metalness: 0.52 }),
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

  // ── 4. Urban Street Grid, Riverfront & Animated Water Reflections ──────────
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

  // ── 5. Skyline: every tower, drawn by one facade shader (Skyline.ts) ──────────────────────
  const skyline = createSkyline(group, [
    { x: cx, y: -5.64, z: cz, w: width, h: 5.15, d: depth },
  ])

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
    skyline.phase(phase)
    skyUniforms.uHorizon.value.copy(skyline.haze)   // the city sinks in the same air the sky starts with

    if (phase === 'día') {
      nightCelestials.visible = false
      dayCelestials.visible = true
      sunHalo.position.set(-34, 42, -104)
      sunHalo.scale.set(30, 30, 1)
      sunHaloMat.color.set('#FFF9EC')
      sunHaloMat.opacity = 0.52
      cloudMat.color.set('#EFF5FB')
      cloudMat.opacity = 0.34

      skyUniforms.uZenith.value.set('#3E6FA2')
      skyUniforms.uMid.value.set('#7CA9D2')
      skyUniforms.uGlow.value.set('#E2EEF8')
      skyUniforms.uGlowStrength.value = 0.14

      hostWallMat.color.set('#64707E')
      hostPilasterMat.color.set('#8E98A4')
      sidewalkMat.color.set('#88929C')
      asphaltMat.color.set('#505964')
      laneMarkMat.color.set('#B4BEC8')
      promenadeMat.color.set('#808B96')

      lampPoolMat.opacity = 0.0

      riverUniforms.uBaseColor.value.set('#4B78A0')
      riverUniforms.uReflectColor.value.set('#A8CBE6')
      riverUniforms.uWarmReflect.value.set('#DCE8F2')
      riverUniforms.uShimmer.value = 0.38
    } else if (phase === 'amanecer') {
      nightCelestials.visible = false
      dayCelestials.visible = true
      sunHalo.position.set(26, 17, -104)
      sunHalo.scale.set(64, 40, 1)
      sunHaloMat.color.set('#F5BC90')
      sunHaloMat.opacity = 0.72
      cloudMat.color.set('#E8C0AC')
      cloudMat.opacity = 0.38

      skyUniforms.uZenith.value.set('#283B64')
      skyUniforms.uMid.value.set('#846884')
      skyUniforms.uGlow.value.set('#F2BF98')
      skyUniforms.uGlowStrength.value = 0.46

      hostWallMat.color.set('#383C4C')
      hostPilasterMat.color.set('#928A8C')
      sidewalkMat.color.set('#505262')
      asphaltMat.color.set('#2C303D')
      laneMarkMat.color.set('#8C8B96')
      promenadeMat.color.set('#505264')

      lampPoolMat.opacity = 0.12

      riverUniforms.uBaseColor.value.set('#364260')
      riverUniforms.uReflectColor.value.set('#B492AA')
      riverUniforms.uWarmReflect.value.set('#E0AC88')
      riverUniforms.uShimmer.value = 0.58
    } else if (phase === 'atardecer') {
      nightCelestials.visible = false
      dayCelestials.visible = true
      sunHalo.position.set(-30, 15, -104)
      sunHalo.scale.set(70, 42, 1)
      sunHaloMat.color.set('#E48458')
      sunHaloMat.opacity = 0.76
      cloudMat.color.set('#CE8A76')
      cloudMat.opacity = 0.36

      skyUniforms.uZenith.value.set('#1C2246')
      skyUniforms.uMid.value.set('#724462')
      skyUniforms.uGlow.value.set('#E48C60')
      skyUniforms.uGlowStrength.value = 0.50

      hostWallMat.color.set('#282538')
      hostPilasterMat.color.set('#8A787A')
      sidewalkMat.color.set('#383244')
      asphaltMat.color.set('#1E1B2B')
      laneMarkMat.color.set('#7A7080')
      promenadeMat.color.set('#3C354A')

      lampPoolMat.opacity = 0.18

      riverUniforms.uBaseColor.value.set('#26223C')
      riverUniforms.uReflectColor.value.set('#966E92')
      riverUniforms.uWarmReflect.value.set('#DE8E62')
      riverUniforms.uShimmer.value = 0.66
    } else {
      // Noche (sober deep-blue skyline that lets the illuminated lab stay the focal point)
      nightCelestials.visible = true
      dayCelestials.visible = false

      skyUniforms.uZenith.value.set('#070C18')
      skyUniforms.uMid.value.set('#101B30')
      skyUniforms.uGlow.value.set('#5A4A52')
      skyUniforms.uGlowStrength.value = 0.40

      hostWallMat.color.set('#181E2A')
      hostPilasterMat.color.set('#666E78')
      sidewalkMat.color.set('#1E2430')
      asphaltMat.color.set('#10141D')
      laneMarkMat.color.set('#4C586A')
      promenadeMat.color.set('#262E3C')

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
      skyline.update(reducedMotion ? 1 : simTime)

      if (dayCelestials.visible && !reducedMotion) {
        for (const c of cloudPlanes) {
          c.mesh.position.x = ((c.baseX + simTime * c.speed + 110) % 220) - 110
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
      skyline.dispose()
      for (const g of geometries) g.dispose()
      for (const m of materials) m.dispose()
      for (const t of textures) t.dispose()
    },
  }
}
