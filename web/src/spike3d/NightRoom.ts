import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { cast, queues, type Queue, type Pose } from './Cast'
import { deskTop, keyboardAt } from './Typing'
import type { DayPhase } from './Period'
import { makeEnvironment, makeFinishMaps } from './Finish'
import type { QualityProfile } from './Quality'
import { mergeBakedGeometries, type BakedGeometryPart } from './Batch'
import {
  DIRECTOR_DESK_POS,
  archiveAnchor,
  balconyEdge,
  balconyLampPos,
  balconyNorth,
  balconySeat,
  balconySouth,
  brainReserve,
  ceiling,
  consoleCenter,
  doorZ,
  eastWall,
  frontCut,
  localAnchor,
  mutationAnchor,
  scopeAnchor,
  northWall,
  planAnchor,
  westWall,
} from './LabLayout'

const sharedUnitBox = new T.BoxGeometry(1, 1, 1)

export function addBox(
  parent: T.Object3D,
  size: [number, number, number],
  pos: [number, number, number],
  material: T.Material,
) {
  const mesh = new T.Mesh(sharedUnitBox, material)
  mesh.scale.set(...size)
  mesh.position.set(...pos)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

export function softMap() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, '#ffffffb0')
  gradient.addColorStop(0.36, '#ffffff72')
  gradient.addColorStop(1, '#ffffff00')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 64, 64)
  return new T.CanvasTexture(canvas)
}

export type Display = {
  update: (pose: Pose, phase: DayPhase) => void
  panelMaterial?: T.MeshStandardMaterial
  ledMaterial?: T.MeshBasicMaterial
  setLedColor?: (color: T.Color) => void
  rows?: T.Mesh[]
  screenPos?: T.Vector3
  screenRotY?: number
}

export function contact(parent: T.Object3D, mask: T.Texture, x: number, z: number, width: number, depth: number) {
  const shadow = new T.Mesh(
    new T.PlaneGeometry(width, depth),
    new T.MeshBasicMaterial({
      map: mask,
      color: '#060607',
      opacity: 0.72,
      transparent: true,
      depthWrite: false,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(x, 0.014, z)
  parent.add(shadow)
  return shadow
}

const matte = (color: string) => new T.MeshStandardMaterial({ color, roughness: .92 })
const slab = matte('#4c5561')
const structure = matte('#596574')
const partition = matte('#788491')
const consoleBody = matte('#596576')
const consoleTop = matte('#a2abb4')
const chair = matte('#475464')
const lit = (color: string) => new T.MeshBasicMaterial({ color })
const pane = new T.MeshBasicMaterial({
  color: '#a6b7c4', transparent: true, opacity: .13, depthWrite: false, side: T.DoubleSide,
})

export interface RoomRig {
  door: T.Group
  mutationBayAnchor: T.Vector3
  traceArchiveAnchor: T.Vector3
  localRoomAnchor: T.Vector3
  oscilloscopeAnchor: T.Vector3
  whiteboardAnchor: T.Vector3
  trayAnchor: T.Vector3
  balconyTablePos: T.Vector3
  tvAnchor: { position: T.Vector3; size: [number, number] }
  phase(phase: DayPhase): void
  setPilot(active: boolean): void
  setAttentionPos(pos: T.Vector3 | null): void
  applyQuality(profile: QualityProfile): void
  dispose(): void
}

export function buildRoom(scene: T.Scene, props: T.Group, renderer: T.WebGLRenderer, finished: boolean): RoomRig {
  const environment = finished ? makeEnvironment(renderer) : null
  const maps = finished ? makeFinishMaps() : null
  const floor = maps ? new T.MeshStandardMaterial({
    color: '#ffffff', map: maps.slab, roughness: .48, roughnessMap: maps.roughness, metalness: .14, envMapIntensity: .90,
  }) : slab
  const frame = finished ? new T.MeshStandardMaterial({ color: '#424957', metalness: .48, roughness: .38, envMapIntensity: 1.05 }) : structure
  const silverCap = finished ? new T.MeshStandardMaterial({ color: '#cfd3da', metalness: .82, roughness: .22 }) : partition
  const wall = finished ? new T.MeshStandardMaterial({ color: '#6c7484', roughness: .84, metalness: .06 }) : structure
  const deck = finished ? new T.MeshStandardMaterial({ color: '#565e6c', roughness: .50, metalness: .16, envMapIntensity: .95 }) : partition
  const rackFace = finished ? matte('#2c323d') : slab
  const glass = finished ? new T.MeshStandardMaterial({
    color: '#a8bfd4',
    transparent: true,
    opacity: .145,
    depthWrite: false,
    roughness: .06,
    metalness: .62,
    envMapIntensity: 1.75,
    side: T.DoubleSide,
    forceSinglePass: true,
  }) : pane
  const balconyGlass = finished ? new T.MeshStandardMaterial({
    color: '#b2cce2',
    transparent: true,
    opacity: .20,
    depthWrite: false,
    roughness: .05,
    metalness: .68,
    envMapIntensity: 1.95,
    side: T.DoubleSide,
    forceSinglePass: true,
  }) : pane
  const architecture = new T.Group()
  props.add(architecture)
  const extraGeos: T.BufferGeometry[] = []
  const staticGlassParts: BakedGeometryPart[] = []
  const balconyGlassParts: BakedGeometryPart[] = []
  const box = addBox.bind(null, architecture)
  const middleX = (westWall + eastWall) / 2
  const middleZ = (northWall + frontCut) / 2
  const width = eastWall - westWall, depth = frontCut - northWall
  box([width, .34, depth], [middleX, -.18, middleZ], floor).castShadow = false
  box([width, .082, .071], [middleX, -.115, frontCut], partition).castShadow = false
  // Architectural perimeter enclosure along front mezzanine edge (frontCut) & west wing (westWall)
  box([width + .08, .16, .14], [middleX, .08, frontCut - .04], frame).castShadow = false
  box([width + .10, .024, .16], [middleX, .168, frontCut - .04], silverCap).castShadow = false
  box([width + .06, .034, .052], [middleX, .54, frontCut - .04], silverCap).castShadow = false
  for (let i = 0; i <= 8; i++) {
    const px = westWall + (width * i) / 8
    box([.048, .54, .056], [px, .27, frontCut - .04], frame).castShadow = false
    box([.020, .52, .064], [px, .27, frontCut - .04], silverCap).castShadow = false
  }

  box([.24, ceiling, depth], [westWall, ceiling / 2, middleZ], wall)
  box([.68, .18, depth], [westWall + .04, ceiling, middleZ], structure)
  // West wall structural pilasters & brushed-silver technical dado rails
  box([.08, .18, depth - .12], [westWall + .14, .09, middleZ], frame).castShadow = false
  box([.09, .024, depth - .12], [westWall + .145, .185, middleZ], silverCap).castShadow = false
  box([.06, .048, depth - .16], [westWall + .13, 1.18, middleZ], frame).castShadow = false
  box([.065, .018, depth - .16], [westWall + .135, 1.208, middleZ], silverCap).castShadow = false
  box([.06, .048, depth - .16], [westWall + .13, 2.74, middleZ], frame).castShadow = false
  box([.065, .018, depth - .16], [westWall + .135, 2.768, middleZ], silverCap).castShadow = false
  for (let i = 0; i <= 5; i++) {
    const pz = northWall + (depth * i) / 5
    box([.16, ceiling - .18, .16], [westWall + .14, ceiling / 2, pz], frame).castShadow = false
    box([.024, ceiling - .24, .032], [westWall + .225, ceiling / 2, pz], silverCap).castShadow = false
  }

  const glassXY = (
    parent: T.Group,
    size: [number, number],
    x: number,
    z: number,
    y: number,
    side: boolean,
    mat: T.Material = glass,
  ) => {
    const paneMesh = new T.Mesh(new T.PlaneGeometry(...size), mat)
    paneMesh.position.set(x, y, z)
    if (side) paneMesh.rotation.y = Math.PI / 2
    parent.add(paneMesh)
  }
  const pushGlassPart = (
    target: BakedGeometryPart[],
    size: [number, number],
    x: number,
    z: number,
    y: number,
    side: boolean,
  ) => {
    target.push({
      geometry: new T.PlaneGeometry(...size),
      position: [x, y, z],
      rotation: side ? [0, Math.PI / 2, 0] : undefined,
      disposeSource: true,
    })
  }
  // Architectural deep-mullion curtain wall (North facade) with 1 glass sheet to keep fill-rate at 60 FPS!
  pushGlassPart(staticGlassParts, [width - .12, .34], middleX, frontCut - .04, .35, false)
  pushGlassPart(staticGlassParts, [width, ceiling - .22], middleX, northWall, ceiling / 2, false)
  for (let i = 0; i <= 9; i++) {
    const mx = westWall + width * i / 9
    box([.14, ceiling, .24], [mx, ceiling / 2, northWall], frame)
    box([.026, ceiling - .12, .022], [mx, ceiling / 2, northWall + .125], silverCap).castShadow = false
  }
  for (const height of [.11, 3.44, ceiling]) {
    const hThick = height === ceiling ? .44 : height < .2 ? .22 : .16
    box([width + .16, hThick, .28], [middleX, height, northWall], frame)
    box([width + .14, .022, .026], [middleX, height + (height < .2 ? .115 : -.082), northWall + .142], silverCap).castShadow = false
  }

  // Architectural East Curtain Wall + Heavy Sliding Glass Balcony Door
  const openWidth = 3.4
  const northDoor = doorZ - openWidth / 2
  const southDoor = doorZ + openWidth / 2
  const door = new T.Group()
  door.userData.dynamic = true
  architecture.add(door)
  glassXY(door, [1.67, 3.30], eastWall + .02, doorZ + .85, 1.69, true)
  const doorFrameGeo = mergeBakedGeometries([
    { geometry: sharedUnitBox, position: [eastWall + .02, 1.68, doorZ + .055], scale: [.16, 3.36, .095] },
    { geometry: sharedUnitBox, position: [eastWall + .02, 1.68, southDoor - .045], scale: [.16, 3.36, .095] },
  ])
  extraGeos.push(doorFrameGeo)
  const doorFrameMesh = new T.Mesh(doorFrameGeo, frame)
  doorFrameMesh.castShadow = false
  doorFrameMesh.receiveShadow = true
  door.add(doorFrameMesh)
  const doorSilverGeo = mergeBakedGeometries([
    { geometry: sharedUnitBox, position: [eastWall - .06, 1.68, doorZ + .055], scale: [.036, 3.34, .028] },
    { geometry: sharedUnitBox, position: [eastWall + .085, 1.18, doorZ + .19], scale: [.14, .48, .036] },
  ])
  extraGeos.push(doorSilverGeo)
  const doorSilverMesh = new T.Mesh(doorSilverGeo, silverCap)
  doorSilverMesh.castShadow = false
  doorSilverMesh.receiveShadow = true
  door.add(doorSilverMesh)
  pushGlassPart(staticGlassParts, [1.64, 3.30], eastWall - .045, doorZ - .85, 1.69, true)
  pushGlassPart(staticGlassParts, [openWidth, 1.28], eastWall, doorZ, 4.06, true)
  for (const [start, end] of [[northWall, northDoor], [southDoor, frontCut]]) {
    const span = end - start
    pushGlassPart(staticGlassParts, [span, ceiling - .22], eastWall, (start + end) / 2, ceiling / 2, true)
    const bays = Math.ceil(span / 2.38)
    for (let i = 0; i <= bays; i++) {
      const mz = start + span * i / bays
      box([.24, ceiling, .13], [eastWall, ceiling / 2, mz], frame)
      box([.022, ceiling - .12, .026], [eastWall - .125, ceiling / 2, mz], silverCap).castShadow = false
    }
  }
  for (const height of [0.09, 3.44, ceiling]) {
    box([.28, height === ceiling ? .38 : .16, depth + .10], [eastWall, height, middleZ], frame)
    box([.026, .022, depth + .08], [eastWall - .142, height + (height < .2 ? .085 : -.082), middleZ], silverCap).castShadow = false
  }

  // Zone 4 · Balcony slab & thick reflective glass railing (structural stainless posts/handrail baked in Pilot_balcon)
  const balconyWidth = balconyEdge - eastWall
  const balconyDepth = balconySouth - balconyNorth
  const balconyX = (eastWall + balconyEdge) / 2
  const balconyZ = (balconyNorth + balconySouth) / 2
  box([balconyWidth, .22, balconyDepth], [balconyX, -.12, balconyZ], deck).castShadow = false
  for (const z of [balconyNorth, balconySouth]) {
    pushGlassPart(balconyGlassParts, [balconyWidth - .04, .98], balconyX, z, .55, false)
  }
  pushGlassPart(balconyGlassParts, [balconyDepth - .04, .98], balconyEdge, balconyZ, .55, true)
  architecture.add(new T.Mesh(mergeBakedGeometries(staticGlassParts), glass))
  architecture.add(new T.Mesh(mergeBakedGeometries(balconyGlassParts), balconyGlass))

  const fallbackTech: T.Mesh[] = []
  const tbox = (size: [number, number, number], pos: [number, number, number], mat: T.Material, shadow = true) => {
    const m = box(size, pos, mat)
    m.castShadow = shadow
    fallbackTech.push(m)
    return m
  }
  for (const x of [-7.2, -5.96, -4.72]) {
    tbox([.92, 2.60, .95], [x, 1.30, -5.0], frame, true)
    tbox([.73, 2.34, .046], [x, 1.31, -4.50], rackFace, false)
    for (const dx of [-.26, .26]) {
      tbox([.065, 2.06, .064], [x + dx, 1.33, -4.442], partition, false)
    }
  }
  tbox([3.33, .090, 1.22], [-5.96, .045, -5.0], slab, false)
  tbox([3.42, .90, .060], [-8.50, .45, 2.46], partition, false)
  tbox([.060, .90, 2.15], [-10.18, .45, 1.42], partition, false)

  // Neutral silver-white ambient & key lights inside + cooler softer balcony fill + ONE small warm champagne balcony lamp
  const ambient = new T.HemisphereLight('#eceae6', '#56585e', 1.88)
  const key = new T.DirectionalLight('#eae8e4', 2.02)
  key.position.set(-5, 13, 10)
  Object.assign(key.shadow.camera, { left: -15, right: 15, top: 12, bottom: -12, near: .15, far: 34 })
  key.shadow.normalBias = .028
  const attention = new T.PointLight('#ffb000', 0, 1.42, 2)
  // Zone 4 Balcony light: cool soft fill is baked in Pilot_balcon; ONE small dynamic champagne lamp (#EBD3BB)
  const balconyLamp = new T.PointLight('#ebd3bb', 2.45, 4.6, 1.8)
  balconyLamp.position.set(...balconyLampPos)
  scene.add(ambient, key, attention, balconyLamp)
  const hero = finished ? new T.SpotLight('#ebd3bb', 37, 8.1, .60, .77, 1.7) : null
  if (hero) {
    hero.position.set(consoleCenter[0] - .46, 4.54, .95)
    hero.target.position.set(consoleCenter[0], .59, -.26)
    scene.add(hero, hero.target)
  }
  const lampShadeBulb = new T.Mesh(
    new T.CylinderGeometry(.088, .112, .135, 16),
    new T.MeshBasicMaterial({ color: '#f2ddc6' }),
  )
  lampShadeBulb.position.set(balconyLampPos[0], balconyLampPos[1] - .06, balconyLampPos[2])
  architecture.add(lampShadeBulb)
  const consoleAo: T.Mesh[] = []
  if (maps) {
    const material = new T.MeshBasicMaterial({ map: maps.ao, transparent: true, depthWrite: false })
    const aoPlane = new T.PlaneGeometry(1, 1)
    const consolePatch = new T.Mesh(aoPlane, material)
    consolePatch.rotation.x = -Math.PI / 2
    consolePatch.position.set(-.6, .002, -.52)
    consolePatch.scale.set(6.40, 2.65, 1)
    architecture.add(consolePatch)
    consoleAo.push(consolePatch)

    const staticAoGeo = mergeBakedGeometries([
      {
        geometry: aoPlane,
        position: [DIRECTOR_DESK_POS[0], .002, DIRECTOR_DESK_POS[2]],
        rotation: [-Math.PI / 2, 0, 0],
        scale: [2.9, 1.60, 1],
      },
      {
        geometry: aoPlane,
        position: [-5.96, .002, -4.96],
        rotation: [-Math.PI / 2, 0, 0],
        scale: [4.18, 1.80, 1],
      },
    ])
    architecture.add(new T.Mesh(staticAoGeo, material))
  }
  const backdrop = new T.Color()
  // Soft sunlit window-bay patches projected onto the architectural floor (1 draw call; hidden at night)
  const sunCanvas = document.createElement('canvas')
  sunCanvas.width = 128
  sunCanvas.height = 128
  const sunCtx = sunCanvas.getContext('2d')!
  const sunGrad = sunCtx.createLinearGradient(0, 0, 0, 128)
  sunGrad.addColorStop(0, 'rgba(255,255,255,0)')
  sunGrad.addColorStop(0.14, 'rgba(255,255,255,0.85)')
  sunGrad.addColorStop(0.74, 'rgba(255,255,255,0.58)')
  sunGrad.addColorStop(1, 'rgba(255,255,255,0)')
  sunCtx.fillStyle = sunGrad
  sunCtx.fillRect(10, 0, 108, 128)
  // Soft horizontal feathering so patches blend like natural sunlight through tall curtain-wall bays
  sunCtx.globalCompositeOperation = 'destination-in'
  const sideGrad = sunCtx.createLinearGradient(0, 0, 128, 0)
  sideGrad.addColorStop(0, 'rgba(255,255,255,0)')
  sideGrad.addColorStop(0.16, 'rgba(255,255,255,1)')
  sideGrad.addColorStop(0.84, 'rgba(255,255,255,1)')
  sideGrad.addColorStop(1, 'rgba(255,255,255,0)')
  sunCtx.fillStyle = sideGrad
  sunCtx.fillRect(0, 0, 128, 128)
  const sunTex = new T.CanvasTexture(sunCanvas)
  const sunPatchMat = new T.MeshBasicMaterial({
    map: sunTex,
    color: '#fff2d8',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: T.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  const unitPatch = new T.PlaneGeometry(1, 1)
  const sunPatchesGeo = mergeBakedGeometries([
    // Window-bay sun pools streaming diagonally from north & east curtain walls across open floor lanes
    { geometry: unitPatch, position: [-5.4, .0045, 3.8], rotation: [-Math.PI / 2, 0, .38], scale: [2.6, 5.2, 1] },
    { geometry: unitPatch, position: [-1.4, .0045, 3.5], rotation: [-Math.PI / 2, 0, .38], scale: [2.8, 5.4, 1] },
    { geometry: unitPatch, position: [2.6, .0045, 4.1], rotation: [-Math.PI / 2, 0, .38], scale: [2.5, 4.8, 1] },
    { geometry: unitPatch, position: [6.4, .0045, 2.7], rotation: [-Math.PI / 2, 0, .38], scale: [2.4, 5.0, 1] },
    { geometry: unitPatch, position: [6.8, .0045, -1.6], rotation: [-Math.PI / 2, 0, .38], scale: [2.2, 4.4, 1] },
    { geometry: unitPatch, position: [1.0, .0045, -3.4], rotation: [-Math.PI / 2, 0, .38], scale: [2.4, 4.2, 1] },
  ])
  unitPatch.dispose()
  const sunPatches = new T.Mesh(sunPatchesGeo, sunPatchMat)
  sunPatches.name = 'caos-sun-patches'
  sunPatches.visible = false
  sunPatches.userData.dynamic = true
  architecture.add(sunPatches)
  // Architectural obsidian & brushed-silver header plaque framing the gothic "caos" emblem
  const signX = -1.78
  const signY = ceiling - .12
  box([2.72, .62, .10], [signX, signY, northWall + .11], frame).castShadow = false
  box([2.78, .024, .12], [signX, signY + .315, northWall + .12], silverCap).castShadow = false
  box([2.78, .024, .12], [signX, signY - .315, northWall + .12], silverCap).castShadow = false
  for (const dx of [-1.36, 1.36]) {
    box([.032, .64, .12], [signX + dx, signY, northWall + .12], silverCap).castShadow = false
  }
  const signMat = new T.MeshBasicMaterial({ transparent: true, depthWrite: false })
  const sign = new T.Mesh(new T.PlaneGeometry(2.58, .56), signMat)
  sign.name = 'caos-gothic-sign'
  sign.position.set(signX, signY, northWall + .172)
  architecture.add(sign)
  const signCanvas = document.createElement('canvas')
  signCanvas.width = 512
  signCanvas.height = 112
  const signCtx = signCanvas.getContext('2d')!
  const signTexture = new T.CanvasTexture(signCanvas)
  signTexture.colorSpace = T.SRGBColorSpace
  signMat.map = signTexture
  let disposed = false
  const markSign = () => {
    if (disposed) return
    signCtx.clearRect(0, 0, 512, 112)
    signCtx.fillStyle = 'rgba(10, 12, 16, 0.82)'
    signCtx.fillRect(4, 4, 504, 104)
    signCtx.strokeStyle = 'rgba(235, 211, 187, 0.42)'
    signCtx.lineWidth = 2
    signCtx.strokeRect(8, 8, 496, 96)
    signCtx.save()
    signCtx.shadowColor = 'rgba(235, 211, 187, 0.55)'
    signCtx.shadowBlur = 14
    signCtx.fillStyle = '#f2ede4'
    signCtx.font = '78px UnifrakturMaguntia, serif'
    signCtx.textAlign = 'center'
    signCtx.fillText('caos', 256, 74)
    signCtx.restore()
    signCtx.fillStyle = '#ebd3bb'
    signCtx.font = '600 11px "JetBrains Mono", monospace'
    signCtx.textAlign = 'center'
    signCtx.fillText('AI LAB  ·  AUTOMATION STUDIO', 256, 96)
    signTexture.needsUpdate = true
  }
  markSign()
  void document.fonts.load('78px UnifrakturMaguntia').then(markSign, () => {})
  const fog = new T.FogExp2('#0b0e16', finished ? .018 : .015)
  scene.fog = fog

  return {
    door,
    mutationBayAnchor: new T.Vector3(...mutationAnchor),
    traceArchiveAnchor: new T.Vector3(...archiveAnchor),
    localRoomAnchor: new T.Vector3(...localAnchor),
    oscilloscopeAnchor: new T.Vector3(...scopeAnchor),
    whiteboardAnchor: new T.Vector3(...planAnchor),
    trayAnchor: new T.Vector3(DIRECTOR_DESK_POS[0] + .62, deskTop, DIRECTOR_DESK_POS[2] - .17),
    balconyTablePos: new T.Vector3(11.95, .44, -.58),
    tvAnchor: { position: new T.Vector3(1.88, 3.58, northWall + .28), size: [3.28, 1.52] },
    phase(time) {
      const day = time === 'día'
      const dawn = time === 'amanecer'
      const dusk = time === 'atardecer'
      if (day) {
        ambient.color.set('#e6f0fa')
        ambient.groundColor.set('#68707e')
        ambient.intensity = finished ? 1.52 : 2.30
        key.color.set('#fff3de')
        key.intensity = finished ? 2.60 : 2.55
        key.position.set(12, 12.0, -12)
        fog.color.set('#b8d0e6')
        fog.density = finished ? .0110 : .0115
        balconyLamp.intensity = .35
        floor.color.set('#c2cad6')
        wall.color.set('#78808e')
        sunPatches.visible = finished
        sunPatches.rotation.y = 0
        sunPatchMat.color.set('#fff3dc')
        sunPatchMat.opacity = .09
        if (hero) hero.intensity = 18
      } else if (dawn) {
        ambient.color.set('#dac4d8')
        ambient.groundColor.set('#504c62')
        ambient.intensity = finished ? 1.82 : 2.05
        key.color.set('#ffcca0')
        key.intensity = finished ? 2.35 : 2.25
        key.position.set(16, 7.2, -5)
        fog.color.set('#5e4f68')
        fog.density = finished ? .0135 : .0140
        balconyLamp.intensity = 1.65
        floor.color.set('#b4adb8')
        wall.color.set('#726c7e')
        sunPatches.visible = finished
        sunPatches.rotation.y = .22
        sunPatchMat.color.set('#ffc696')
        sunPatchMat.opacity = .16
        if (hero) hero.intensity = 26
      } else if (dusk) {
        ambient.color.set('#d8b4c8')
        ambient.groundColor.set('#5a4d64')
        ambient.intensity = finished ? 1.98 : 2.10
        key.color.set('#ffa882')
        key.intensity = finished ? 2.15 : 2.10
        key.position.set(8.5, 8.2, -13)
        fog.color.set('#463554')
        fog.density = finished ? .0140 : .0145
        balconyLamp.intensity = 2.30
        floor.color.set('#b2a2b4')
        wall.color.set('#7a6e84')
        sunPatches.visible = finished
        sunPatches.rotation.y = -.14
        sunPatchMat.color.set('#ff9e74')
        sunPatchMat.opacity = .10
        if (hero) hero.intensity = 32
      } else {
        ambient.color.set('#d2dced')
        ambient.groundColor.set('#5a6476')
        ambient.intensity = finished ? 1.80 : 2.05
        key.color.set('#dae4f2')
        key.intensity = finished ? 1.64 : 1.85
        key.position.set(6, 12, 8)
        fog.color.set(finished ? '#152033' : '#181E2B')
        fog.density = finished ? .0150 : .0155
        balconyLamp.intensity = 2.65
        floor.color.set('#7a8596')
        wall.color.set('#626c7e')
        sunPatches.visible = false
        sunPatchMat.opacity = 0
        if (hero) hero.intensity = 38
      }
      if (environment) {
        const env = environment.forPhase(time)
        scene.environment = env   // the metals without a map of their own reflect the room instead of black
        scene.environmentIntensity = day ? .55 : .40
        floor.envMap = environment.forFloor(time)
        frame.envMap = env
        glass.envMap = env
        balconyGlass.envMap = env
        deck.envMap = env
      }
      scene.background = backdrop.copy(fog.color)
    },
    setPilot(active) {
      for (const patch of consoleAo) patch.visible = !active
      for (const item of fallbackTech) item.visible = !active
    },
    setAttentionPos(pos) {
      attention.intensity = pos ? .85 : 0
      if (pos) attention.position.set(pos.x, 1.38, pos.z)
    },
    applyQuality(profile) {
      key.castShadow = profile.shadows
      const size = profile.shadowMapSize
      if (key.shadow.mapSize.x !== size) {
        key.shadow.mapSize.set(size, size)
        key.shadow.map?.dispose()
        key.shadow.map = null
      }
    },
    dispose() {
      disposed = true
      sign.geometry.dispose()
      signMat.dispose()
      signTexture.dispose()
      sunPatchesGeo.dispose()
      sunPatchMat.dispose()
      sunTex.dispose()
      lampShadeBulb.geometry.dispose()
      lampShadeBulb.material.dispose()
      key.shadow.dispose()
      environment?.dispose()
      extraGeos.forEach(geo => geo.dispose())
      let aoMatDisposed = false
      architecture.traverse(child => {
        if (!(child instanceof T.Mesh)) return
        if (child.material === glass || child.material === balconyGlass || (maps && child.material.map === maps.ao)) child.geometry.dispose()
        if (maps && child.material.map === maps.ao && !aoMatDisposed) {
          aoMatDisposed = true
          child.material.dispose()
        }
      })
      maps?.dispose()
      if (finished) for (const material of [floor, frame, silverCap, wall, deck, rackFace, glass, balconyGlass]) material.dispose()
    },
  }
}

export const planningCenter = new T.Vector3(...consoleCenter)

export function addFurniture(props: T.Group, glow: T.Texture, finished: boolean, reserveVolume: boolean, pilot = false): Record<Queue, Display> {
  const box = addBox.bind(null, props)
  const topMaterial = finished ? new T.MeshStandardMaterial({ color: '#444f60', roughness: .35, metalness: .58 }) : consoleTop
  if (!pilot) {
    const bodyMaterial = finished ? new T.MeshStandardMaterial({ color: '#232832', roughness: .49, metalness: .55 }) : consoleBody
    const edgeMaterial = finished ? lit('#718897') : structure
    const x = consoleCenter[0], z = consoleCenter[2]
    box([5.75, .142, 1.56], [x, deskTop - .071, z], topMaterial)
    box([5.18, .47, .96], [x, .30, z], bodyMaterial)
    box([5.42, .09, 1.12], [x, .049, z], structure)
    // One console with a joined command head. Keep all desk and typing coordinates.
    box([1.85, .142, .94], [-4.38, deskTop - .071, .88], topMaterial)
    box([1.65, .49, .72], [-4.38, .31, .88], bodyMaterial)
    box([1.52, .142, .69], [-3.72, deskTop - .071, .25], topMaterial)
    box([1.19, .49, .47], [-3.74, .31, .25], bodyMaterial)
    box([1.19, consoleCenter[1] - deskTop, .59],
      [x, (consoleCenter[1] + deskTop) / 2, z], finished ? bodyMaterial : partition)
    if (reserveVolume) {
      const reserve = new T.Mesh(new T.BoxGeometry(.95, .72, .43), new T.MeshBasicMaterial({
        color: '#d3e0ed', transparent: true, opacity: .28, depthWrite: false,
      }))
      reserve.position.set(...brainReserve)
      props.add(reserve)
    }
    if (finished) {
      const rim = new T.Mesh(new RoundedBoxGeometry(5.76,.095,1.59,2,.048), topMaterial)
      rim.position.set(x,deskTop-.041,z)
      rim.receiveShadow = true
      props.add(rim)
      box([5.52,.022,.015],[x,deskTop-.046,z+.79],edgeMaterial).castShadow=false
      box([5.52,.022,.015],[x,deskTop-.046,z-.79],edgeMaterial).castShadow=false
      box([1.16,.020,.018],[x,.936,z+.30],edgeMaterial).castShadow=false
      const lens = new T.Mesh(new T.CircleGeometry(.214,24), new T.MeshBasicMaterial({color:'#314a63'}))
      lens.rotation.x = -Math.PI/2
      lens.position.set(x,.951,z)
      props.add(lens)
      const emitter = new T.Mesh(new T.RingGeometry(.137,.147,24),lit('#8cd6ed'))
      emitter.position.copy(lens.position).add(new T.Vector3(0,.002,0))
      emitter.rotation.x = lens.rotation.x
      props.add(emitter)
    }
  }

  // Only create procedural fallback balcony/lounge furniture when the baked CC0 Pilot_balcon is not loaded
  if (!pilot) {
    const cushions = finished ? new T.MeshStandardMaterial({ color: '#2b353e', roughness: .88 }) : chair
    const padded = (parent: T.Group, size: [number,number,number], position: [number,number,number]) => {
      if (!finished) return addBox(parent,size,position,chair)
      const mesh = new T.Mesh(new RoundedBoxGeometry(...size,2,.055),cushions)
      mesh.position.set(...position)
      mesh.castShadow = mesh.receiveShadow = true
      parent.add(mesh)
      return mesh
    }
    const upholstered = new T.Group()
    upholstered.position.set(balconySeat[0], 0, balconySeat[2])
    upholstered.rotation.y = .22
    props.add(upholstered)
    addBox(upholstered,[1.56,.16,.74],[0,.12,0],chair)
    padded(upholstered,[1.56,.16,.70],[0,.28,0])
    padded(upholstered,[1.56,.42,.16],[0,.55,-.34])
    contact(props,glow,balconySeat[0],balconySeat[2],1.78,1)
    box([.74, .065, .58], [11.95, .387, -.58], topMaterial)
    box([.13, .35, .18], [11.95, .175, -.58], chair)
  }

  const monitors = {} as Record<Queue, Display>
  const ledMat = new T.MeshBasicMaterial({ color: '#ffffff' })
  const ledInst = new T.InstancedMesh(sharedUnitBox, ledMat, queues.length)
  ledInst.name = 'caos-desk-leds'
  ledInst.castShadow = false
  ledInst.receiveShadow = true
  ledInst.frustumCulled = false
  const ledDummy = new T.Object3D()
  const ledColor = new T.Color()
  for (const [idx, queue] of queues.entries()) {
    const { desk: [px, pz], side, accent } = cast[queue]
    const director = queue === 'person'
    if (!pilot) {
      const cz = pz + side * (director ? .66 : .975)
      box([.54, .092, .53], [px, .395, cz], chair)
      box([.076, .342, .092], [px, .184, cz], chair)
      box([.49, .47, .073], [px, .657, cz + side * .23], chair)
    }
    const mx = px + (side === -1 ? -.28 : .23)
    const mz = pz + side * (director ? -.20 : .22)
    if (!pilot) {
      box([.055, .13, .036], [mx, deskTop + .061, mz], chair).castShadow = false
      box([.45, .272, .043], [mx, deskTop + .196, mz], chair).castShadow = false
      const [kx, , kz] = keyboardAt(queue)
      box([.38, .026, .15], [kx, deskTop + .013, kz], chair).castShadow = false
    }
    const panel = new T.MeshStandardMaterial({ color: '#252d37', emissive: '#a9c0d7', emissiveIntensity: 0 })
    const screenPos = new T.Vector3(mx, deskTop + .196, mz + side * .026)
    box([.415, .232, .011], screenPos.toArray(), panel).castShadow = false
    const ledY = pilot ? deskTop + .003 : deskTop - .008
    const ledZ = pz + side * (director ? .442 : .765)
    ledDummy.position.set(px - .22, ledY, pilot ? ledZ : pz + side * (director ? .474 : .786))
    ledDummy.scale.set(.23, .015, .023)
    ledDummy.updateMatrix()
    ledInst.setMatrixAt(idx, ledDummy.matrix)
    ledInst.setColorAt(idx, ledColor.set('#444e5a'))
    const setLedColor = (color: T.Color) => {
      ledInst.setColorAt(idx, color)
      if (ledInst.instanceColor) ledInst.instanceColor.needsUpdate = true
    }
    monitors[queue] = {
      panelMaterial: panel, setLedColor, rows: [], screenPos, screenRotY: side === 1 ? 0 : Math.PI,
      update(pose, time) {
        const needs = pose === 'attention'
        const active = pose !== 'absent' && pose !== 'sleep'
        panel.emissive.set(needs ? '#ffb000' : '#a9c0d7')
        panel.emissiveIntensity = active ? (needs ? .95 : time === 'día' ? .62 : time === 'noche' ? .46 : .54) : 0
        setLedColor(ledColor.set(needs ? '#ffb000' : active ? accent : '#444e5a'))
      },
    }
  }
  ledInst.instanceMatrix.needsUpdate = true
  if (ledInst.instanceColor) ledInst.instanceColor.needsUpdate = true
  ledInst.computeBoundingSphere()
  props.add(ledInst)
  return monitors
}
