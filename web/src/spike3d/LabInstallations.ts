import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type {
  ActivityEvent,
  LabMutationGroup,
  LabMutationItem,
  OfficeLab,
  OfficeOrchestration,
  OrchestrationPlan,
  Task,
} from '../api'
import { cast, queues, type Pose, type Queue } from './Cast'
import { mergeBakedGeometries, mergeColoredParts, type ColoredGeometryPart } from './Batch'
import { addBox, type Display, type RoomRig } from './NightRoom'
import { bogotaClock, type DayPhase } from './Period'
import type { CameraPreset } from './Camera'
import type { QualityProfile } from './Quality'
import { deskTop } from './Typing'
import { CHANNELS, CHANNEL_COLOR, EVENT_LABEL, agentName, channelOf, delegations, eventsPerDay, isWorking } from './labData'
import type { LocalServerState } from './localState'

export type { LocalServerState }

interface SharedLabMaterials {
  silverBody: T.MeshStandardMaterial
  silverHighlight: T.MeshStandardMaterial
  silverValley: T.MeshStandardMaterial
  obsidianMat: T.MeshStandardMaterial
  borderMat: T.MeshStandardMaterial
}

function createSharedLabMaterials(): SharedLabMaterials {
  return {
    silverBody: new T.MeshStandardMaterial({ color: '#9A9996', roughness: 0.30, metalness: 0.76 }),
    silverHighlight: new T.MeshStandardMaterial({ color: '#E2DFDA', roughness: 0.22, metalness: 0.84 }),
    silverValley: new T.MeshStandardMaterial({ color: '#565553', roughness: 0.44, metalness: 0.64 }),
    obsidianMat: new T.MeshStandardMaterial({ color: '#14161D', roughness: 0.58, metalness: 0.24 }),
    borderMat: new T.MeshStandardMaterial({ color: '#2C2F38', roughness: 0.48, metalness: 0.32 }),
  }
}

const BOGOTA_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Bogota',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

type RouteTarget = Queue | 'local'

interface PipelineBranch {
  index: number
  target: RouteTarget
  outbound: T.CatmullRomCurve3
  inbound: T.CatmullRomCurve3
  outboundActiveGeo: T.TubeGeometry
  accent: string
}

/**
 * Clean, low-profile brushed-silver & optical-glass task pipeline.
 * ZERO overhead cables or arched tentacles: all rails run flush along the floor
 * conduit and central desk spine so no character, face or monitor is ever obscured.
 */
function createTaskPipeline(
  parent: T.Group,
  trayAnchor: T.Vector3,
  localAnchor: T.Vector3,
  glowMap: T.Texture,
  shared: SharedLabMaterials,
) {
  const group = new T.Group()
  group.name = 'caos-task-pipeline'
  parent.add(group)

  const geometries: T.BufferGeometry[] = []
  const materials: T.Material[] = []
  const trackGeo = <G extends T.BufferGeometry>(g: G): G => {
    geometries.push(g)
    return g
  }
  const trackMat = <M extends T.Material>(m: M): M => {
    materials.push(m)
    return m
  }

  const mGlassChannel = trackMat(
    new T.MeshStandardMaterial({
      color: '#9CB8D4',
      roughness: 0.14,
      metalness: 0.36,
      transparent: true,
      opacity: 0.32,
    }),
  )

  const deskRailY = deskTop + 0.015
  const floorRailY = 0.018
  const spineZ = -0.55
  const dirX = trayAnchor.x
  const dirZ = trayAnchor.z
  const aisleX = 2.62

  // Flush brushed-silver central spine rail running cleanly along the middle of the lab desk
  addBox(group, [5.48, 0.018, 0.068], [-0.52, deskTop + 0.009, spineZ], shared.silverBody).castShadow = false
  addBox(group, [5.48, 0.006, 0.008], [-0.52, deskTop + 0.020, spineZ - 0.030], shared.silverHighlight).castShadow = false
  addBox(group, [5.48, 0.006, 0.008], [-0.52, deskTop + 0.020, spineZ + 0.030], shared.silverHighlight).castShadow = false

  // Flush floor conduit housing from Zone 1 Director's desk to central desk east spine + West Local Room spur
  addBox(group, [0.065, 0.014, 3.12], [aisleX, 0.009, 1.02], shared.silverValley).castShadow = false
  addBox(group, [1.62, 0.014, 0.062], [3.44, 0.009, dirZ], shared.silverValley).castShadow = false
  // Subtle floor conduit spur toward Local Room (qwen / llama / echo)
  addBox(group, [4.65, 0.012, 0.052], [-5.62, 0.008, 1.35], shared.silverValley).castShadow = false

  // Merge the 2 static optical glass channel strips into 1 mesh
  const mergedGlassChannelGeo = trackGeo(
    mergeBakedGeometries([
      { geometry: new T.BoxGeometry(5.48, 0.006, 0.024), position: [-0.52, deskTop + 0.020, spineZ], disposeSource: true },
      { geometry: new T.BoxGeometry(0.022, 0.006, 3.12), position: [aisleX, 0.018, 1.02], disposeSource: true },
    ]),
  )
  const glassChannelMesh = new T.Mesh(mergedGlassChannelGeo, mGlassChannel)
  glassChannelMesh.castShadow = false
  glassChannelMesh.receiveShadow = false
  group.add(glassChannelMesh)

  const branchTargets: Array<{ target: RouteTarget; endX: number; endZ: number; endY: number; accent: string }> = [
    ...queues
      .filter((q): q is Exclude<Queue, 'person'> => q !== 'person')
      .map(q => {
        const m = cast[q]
        return {
          target: q as RouteTarget,
          endX: m.desk[0] + 0.42,
          endZ: m.desk[1] + m.side * 0.42,
          endY: deskTop + 0.014,
          accent: m.accent,
        }
      }),
    {
      target: 'local',
      endX: localAnchor.x + 0.25,
      endZ: localAnchor.z - 0.34,
      endY: 0.04,
      accent: '#91A8BF',
    },
  ]

  const branches = new Map<RouteTarget, PipelineBranch>()
  const padGlowGeo = trackGeo(new T.BoxGeometry(0.15, 0.004, 0.020))
  const padGlowMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.78,
    }),
  )
  const padGlowInst = new T.InstancedMesh(padGlowGeo, padGlowMat, branchTargets.length)
  padGlowInst.frustumCulled = false
  padGlowInst.userData.dynamic = true
  const padDummy = new T.Object3D()
  const tmpPadCol = new T.Color()
  const outboundGeos: T.TubeGeometry[] = []
  const inboundGeos: T.TubeGeometry[] = []

  for (const [idx, spec] of branchTargets.entries()) {
    // Low-profile brushed-silver docking pad flush on the desk/floor
    const pad = addBox(group, [0.18, 0.012, 0.14], [spec.endX, spec.endY - 0.008, spec.endZ], shared.borderMat)
    pad.castShadow = false

    padDummy.position.set(spec.endX, spec.endY + 0.001, spec.endZ)
    padDummy.rotation.set(0, 0, 0)
    padDummy.scale.set(1, 1, 1)
    padDummy.updateMatrix()
    padGlowInst.setMatrixAt(idx, padDummy.matrix)
    padGlowInst.setColorAt(idx, tmpPadCol.set('#5C6B7C'))

    const isLocal = spec.target === 'local'
    const outPoints = isLocal
      ? [
          new T.Vector3(dirX, deskRailY, dirZ),
          new T.Vector3(aisleX + 0.14, floorRailY, dirZ),
          new T.Vector3(aisleX, floorRailY, 1.35),
          new T.Vector3(-3.62, floorRailY, 1.35),
          new T.Vector3(spec.endX, spec.endY, spec.endZ),
        ]
      : [
          new T.Vector3(dirX, deskRailY, dirZ),
          new T.Vector3(aisleX + 0.12, floorRailY, dirZ),
          new T.Vector3(aisleX, floorRailY, spineZ + 0.12),
          new T.Vector3(2.26, deskRailY, spineZ - 0.014),
          new T.Vector3(spec.endX, deskRailY, spineZ - 0.014),
          new T.Vector3(spec.endX, spec.endY, spec.endZ),
        ]

    const inPoints = isLocal
      ? [
          new T.Vector3(spec.endX - 0.06, spec.endY, spec.endZ),
          new T.Vector3(-3.68, floorRailY, 1.39),
          new T.Vector3(aisleX - 0.04, floorRailY, 1.39),
          new T.Vector3(aisleX + 0.08, floorRailY, dirZ + 0.04),
          new T.Vector3(dirX - 0.04, deskRailY, dirZ + 0.04),
        ]
      : [
          new T.Vector3(spec.endX - 0.04, spec.endY, spec.endZ),
          new T.Vector3(spec.endX - 0.04, deskRailY, spineZ + 0.016),
          new T.Vector3(2.26, deskRailY, spineZ + 0.016),
          new T.Vector3(aisleX + 0.04, floorRailY, spineZ + 0.16),
          new T.Vector3(aisleX + 0.08, floorRailY, dirZ + 0.04),
          new T.Vector3(dirX - 0.04, deskRailY, dirZ + 0.04),
        ]

    const outbound = new T.CatmullRomCurve3(outPoints, false, 'catmullrom', 0.16)
    const inbound = new T.CatmullRomCurve3(inPoints, false, 'catmullrom', 0.16)

    outboundGeos.push(new T.TubeGeometry(outbound, 24, 0.0055, 6, false))
    inboundGeos.push(new T.TubeGeometry(inbound, 24, 0.0042, 6, false))
    const outboundActiveGeo = trackGeo(new T.TubeGeometry(outbound, 24, 0.0062, 6, false))

    branches.set(spec.target, {
      index: idx,
      target: spec.target,
      outbound,
      inbound,
      outboundActiveGeo,
      accent: spec.accent,
    })
  }
  padGlowInst.instanceMatrix.needsUpdate = true
  if (padGlowInst.instanceColor) padGlowInst.instanceColor.needsUpdate = true
  group.add(padGlowInst)

  // Merge all 7 idle outbound rails into 1 mesh and all 7 inbound rails into 1 mesh
  const mergedOutboundGeo = trackGeo(mergeGeometries(outboundGeos, false))
  for (const g of outboundGeos) g.dispose()
  const idleRailMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#6E7F91',
      transparent: true,
      opacity: 0.36,
    }),
  )
  const idleOutboundMesh = new T.Mesh(mergedOutboundGeo, idleRailMat)
  idleOutboundMesh.castShadow = false
  idleOutboundMesh.receiveShadow = false
  group.add(idleOutboundMesh)

  const mergedInboundGeo = trackGeo(mergeGeometries(inboundGeos, false))
  for (const g of inboundGeos) g.dispose()
  const inboundRailMesh = new T.Mesh(mergedInboundGeo, shared.silverValley)
  inboundRailMesh.castShadow = false
  inboundRailMesh.receiveShadow = false
  group.add(inboundRailMesh)

  // Vertical Micro-Holo Docking Beacons at each workstation pad (1 InstancedMesh for all 7 targets!)
  const beaconGeo = trackGeo(new T.CylinderGeometry(0.068, 0.016, 0.18, 12, 1, true))
  const beaconMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
    }),
  )
  const beaconInst = new T.InstancedMesh(beaconGeo, beaconMat, branchTargets.length)
  beaconInst.frustumCulled = false
  beaconInst.userData.dynamic = true
  for (const [idx, spec] of branchTargets.entries()) {
    padDummy.position.set(spec.endX, spec.endY + 0.092, spec.endZ)
    padDummy.rotation.set(0, 0, 0)
    padDummy.scale.set(1, 1, 1)
    padDummy.updateMatrix()
    beaconInst.setMatrixAt(idx, padDummy.matrix)
    beaconInst.setColorAt(idx, tmpPadCol.set(spec.accent))
  }
  beaconInst.instanceMatrix.needsUpdate = true
  if (beaconInst.instanceColor) beaconInst.instanceColor.needsUpdate = true
  group.add(beaconInst)

  // Single dynamic overlay rail mesh for active dispatch pulses
  const activeRailMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#EBD3BB',
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    }),
  )
  const firstOutboundGeo = branches.values().next().value!.outboundActiveGeo
  const activeRailMesh = new T.Mesh(firstOutboundGeo, activeRailMat)
  activeRailMesh.castShadow = false
  activeRailMesh.receiveShadow = false
  activeRailMesh.visible = false
  activeRailMesh.userData.dynamic = true
  group.add(activeRailMesh)

  // Reusable photonic crystal packet InstancedMesh + 2 shared halo SpriteMaterials
  const capsuleGeo = trackGeo(new T.OctahedronGeometry(0.028, 0))
  capsuleGeo.scale(0.85, 2.15, 0.85)
  const capsuleMat = trackMat(new T.MeshBasicMaterial({ color: '#ffffff' }))
  const maxCapsules = 8
  const capsulesInst = new T.InstancedMesh(capsuleGeo, capsuleMat, maxCapsules)
  capsulesInst.frustumCulled = false
  capsulesInst.userData.dynamic = true
  const outHaloMat = trackMat(
    new T.SpriteMaterial({
      map: glowMap,
      color: '#EBD3BB',
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  const retHaloMat = trackMat(
    new T.SpriteMaterial({
      map: glowMap,
      color: '#5CE1E6',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  const halos: T.Sprite[] = []
  const capDummy = new T.Object3D()
  const initCol = new T.Color('#ffffff')
  for (let i = 0; i < maxCapsules; i++) {
    capsulesInst.setMatrixAt(i, capDummy.matrix)
    capsulesInst.setColorAt(i, initCol)
    const halo = new T.Sprite(outHaloMat)
    halo.scale.set(0.24, 0.24, 1)
    halo.visible = false
    group.add(halo)
    halos.push(halo)
  }
  capsulesInst.instanceMatrix.needsUpdate = true
  if (capsulesInst.instanceColor) capsulesInst.instanceColor.needsUpdate = true
  capsulesInst.count = 0
  capsulesInst.visible = false
  group.add(capsulesInst)

  // Real Event Effect #1: Task Created photonic crystal comet + chevron trail
  interface DispatchPulse {
    target: RouteTarget
    startedAt: number
    duration: number
  }
  const activePulses: DispatchPulse[] = []
  const paperGeo = trackGeo(new T.OctahedronGeometry(0.056, 0))
  paperGeo.scale(1.15, 0.24, 1.65)
  const paperMat = trackMat(new T.MeshBasicMaterial({ color: '#5CE1E6' }))
  const pulsePaper = new T.Mesh(paperGeo, paperMat)
  pulsePaper.visible = false
  pulsePaper.userData.dynamic = true
  const pulseHaloMat = trackMat(
    new T.SpriteMaterial({
      map: glowMap,
      color: '#EBD3BB',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  const pulseHalo = new T.Sprite(pulseHaloMat)
  pulseHalo.scale.set(0.62, 0.62, 1)
  pulsePaper.add(pulseHalo)
  group.add(pulsePaper)

  // Trail segments behind the dispatched paper
  const trailCount = 10
  const trailMats: T.SpriteMaterial[] = []
  const trailSprites: T.Sprite[] = []
  for (let i = 0; i < trailCount; i++) {
    const tm = trackMat(
      new T.SpriteMaterial({
        map: glowMap,
        color: '#EBD3BB',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    const sp = new T.Sprite(tm)
    sp.scale.set(0.28 - i * 0.018, 0.28 - i * 0.018, 1)
    sp.visible = false
    group.add(sp)
    trailMats.push(tm)
    trailSprites.push(sp)
  }

  const tmpPos = new T.Vector3()
  const tmpTan = new T.Vector3()
  const upVec = new T.Vector3(0, 1, 0)
  const champagne = new T.Color('#EBD3BB')
  const silverCol = new T.Color('#E0DCD6')
  const tmpTint = new T.Color()

  interface ActivePacket {
    target: RouteTarget
    direction: 'outbound' | 'return'
    speed: number
    phaseOffset: number
  }

  function resolvePackets(
    tasks: Task[],
    runningIds: ReadonlySet<number>,
    events: ActivityEvent[],
    simVista: CameraPreset | null,
  ): ActivePacket[] {
    const packets: ActivePacket[] = []
    for (const task of tasks) {
      const q = task.queue as Queue
      const target: RouteTarget = Object.prototype.hasOwnProperty.call(cast, q) && q !== 'person' ? q : 'local'
      if (task.status === 'sending' || task.status === 'pending' || runningIds.has(task.id)) {
        packets.push({
          target,
          direction: 'outbound',
          speed: task.status === 'sending' || runningIds.has(task.id) ? 0.24 : 0.14,
          phaseOffset: (((task.id * 0.37) % 1) + 1) % 1,
        })
      } else if (
        task.state === 'to_review' ||
        task.state === 'verify' ||
        (simVista && simVista !== 'live' && (task.delivered || task.state === 'ok'))
      ) {
        packets.push({
          target,
          direction: 'return',
          speed: 0.19,
          phaseOffset: (((task.id * 0.53) % 1) + 1) % 1,
        })
      }
      if (packets.length >= maxCapsules) break
    }

    if (packets.length < 4 && events.length > 0) {
      for (const [idx, ev] of events.slice(0, 6).entries()) {
        const q = ev.agent as Queue
        const target: RouteTarget = Object.prototype.hasOwnProperty.call(cast, q) && q !== 'person' ? q : 'local'
        const isReturn = ev.kind === 'done' || ev.kind === 'returned'
        packets.push({
          target,
          direction: isReturn ? 'return' : 'outbound',
          speed: 0.18,
          phaseOffset: (((idx * 0.29 + (ev.task_id || 1) * 0.17) % 1) + 1) % 1,
        })
        if (packets.length >= maxCapsules) break
      }
    }

    if (simVista && simVista !== 'live' && packets.length < 6) {
      const demo: ActivePacket[] = [
        { target: 'claude', direction: 'outbound', speed: 0.23, phaseOffset: 0.18 },
        { target: 'opencode', direction: 'outbound', speed: 0.19, phaseOffset: 0.52 },
        { target: 'pickle', direction: 'return', speed: 0.21, phaseOffset: 0.34 },
        { target: 'agy', direction: 'outbound', speed: 0.18, phaseOffset: 0.74 },
        { target: 'haiku', direction: 'return', speed: 0.22, phaseOffset: 0.62 },
        { target: 'codex', direction: 'outbound', speed: 0.20, phaseOffset: 0.41 },
        { target: 'local', direction: 'return', speed: 0.16, phaseOffset: 0.28 },
      ]
      for (const item of demo) {
        if (packets.length >= maxCapsules) break
        packets.push(item)
      }
    }

    return packets.slice(0, maxCapsules)
  }

  let lastClock = 0
  let lastActivePadIdx = -1
  let cached: {tasks: Task[]; ids: ReadonlySet<number>; events: ActivityEvent[]; view: CameraPreset | null;
    packets: ActivePacket[] } | null = null

  return {
    triggerDispatch(queue: string) {
      const target: RouteTarget =
        Object.prototype.hasOwnProperty.call(cast, queue) && queue !== 'person' ? (queue as Queue) : 'local'
      activePulses.push({ target, startedAt: lastClock, duration: 2.5 })
      if (activePulses.length > 4) activePulses.shift()
    },
    update(
      elapsed: number,
      tasks: Task[],
      runningIds: ReadonlySet<number>,
      events: ActivityEvent[],
      simVista: CameraPreset | null,
      reducedMotion: boolean,
    ) {
      lastClock = elapsed
      if (!cached || cached.tasks !== tasks || cached.ids !== runningIds || cached.events !== events || cached.view !== simVista) {
        cached = { tasks, ids: runningIds, events, view: simVista, packets: resolvePackets(tasks, runningIds, events, simVista) }
      }
      const { packets } = cached
      const clock = reducedMotion ? 0 : elapsed

      let activeCount = 0
      for (let i = 0; i < maxCapsules; i++) {
        const pkt = packets[i]
        if (!pkt) continue
        const branch = branches.get(pkt.target)
        if (!branch) continue

        const curve = pkt.direction === 'outbound' ? branch.outbound : branch.inbound
        const t = (pkt.phaseOffset + clock * pkt.speed) % 1
        curve.getPointAt(t, tmpPos)
        curve.getTangentAt(t, tmpTan)

        capDummy.position.copy(tmpPos)
        capDummy.quaternion.setFromUnitVectors(upVec, tmpTan.normalize())
        capDummy.scale.set(1, 1, 1)
        capDummy.updateMatrix()
        capsulesInst.setMatrixAt(activeCount, capDummy.matrix)

        tmpTint.set(branch.accent)
        if (pkt.direction === 'outbound') {
          tmpTint.copy(champagne).lerp(tmpTint, 0.20)
        } else {
          tmpTint.copy(silverCol).lerp(tmpTint, 0.32)
        }
        capsulesInst.setColorAt(activeCount, tmpTint)

        const halo = halos[activeCount]
        halo.visible = true
        halo.material = pkt.direction === 'outbound' ? outHaloMat : retHaloMat
        halo.position.copy(tmpPos)
        activeCount++
      }
      for (let k = activeCount; k < maxCapsules; k++) {
        halos[k].visible = false
      }
      capsulesInst.count = activeCount
      capsulesInst.visible = activeCount > 0
      if (activeCount > 0) {
        capsulesInst.instanceMatrix.needsUpdate = true
        if (capsulesInst.instanceColor) capsulesInst.instanceColor.needsUpdate = true
      }

      // Render Task Created Effect (real event pulse OR clearly labeled simVista='efecto-encargo')
      const pulse = activePulses.find(p => elapsed - p.startedAt <= p.duration)
      let progress = pulse ? (elapsed - pulse.startedAt) / pulse.duration : -1
      let pulseTarget: RouteTarget | null = pulse?.target ?? null

      // Clean expired pulses
      while (activePulses.length > 0 && elapsed - activePulses[0].startedAt > activePulses[0].duration) {
        activePulses.shift()
      }

      if (!pulse && simVista === 'efecto-encargo') {
        pulseTarget = 'claude'
        progress = reducedMotion ? 0.56 : ((elapsed * 0.44) % 1)
      }

      let nextActivePadIdx = -1
      const activeBranch = pulseTarget && progress >= 0 && progress <= 1 ? branches.get(pulseTarget) : undefined
      if (activeBranch) {
        nextActivePadIdx = activeBranch.index
        activeRailMesh.geometry = activeBranch.outboundActiveGeo
        activeRailMesh.visible = true

        const clamped = Math.max(0.02, Math.min(0.98, progress))
        activeBranch.outbound.getPointAt(clamped, tmpPos)
        activeBranch.outbound.getTangentAt(clamped, tmpTan)
        pulsePaper.visible = true
        pulsePaper.position.set(tmpPos.x, tmpPos.y + 0.055, tmpPos.z)
        pulsePaper.rotation.set(0, Math.atan2(tmpTan.x, tmpTan.z), 0)
        pulseHaloMat.opacity = 0.85

        for (let i = 0; i < trailCount; i++) {
          const tt = clamped - (i + 1) * 0.042
          if (tt < 0) {
            trailSprites[i].visible = false
            continue
          }
          activeBranch.outbound.getPointAt(tt, tmpPos)
          trailSprites[i].visible = true
          trailSprites[i].position.set(tmpPos.x, tmpPos.y + 0.032, tmpPos.z)
          trailMats[i].opacity = (1 - i / trailCount) * 0.65
        }
      } else {
        activeRailMesh.visible = false
        pulsePaper.visible = false
        for (const sp of trailSprites) sp.visible = false
      }

      if (nextActivePadIdx !== lastActivePadIdx) {
        if (lastActivePadIdx >= 0) padGlowInst.setColorAt(lastActivePadIdx, tmpPadCol.set('#5C6B7C'))
        if (nextActivePadIdx >= 0) padGlowInst.setColorAt(nextActivePadIdx, tmpPadCol.set('#FFF5E8'))
        if (padGlowInst.instanceColor) padGlowInst.instanceColor.needsUpdate = true
        lastActivePadIdx = nextActivePadIdx
      }
    },
    dispose() {
      padGlowInst.dispose()
      beaconInst.dispose()
      capsulesInst.dispose()
      geometries.forEach(g => g.dispose())
      materials.forEach(m => m.dispose())
    },
  }
}

/**
 * Real Event Effect #2: Architectural light pulse sweeping through the room when a change lands.
 */
function createLandingPulse(parent: T.Group) {
  const uniforms = {
    uProgress: { value: -1.0 },
    uInnerColor: { value: new T.Color('#EBD3BB') },
    uOuterColor: { value: new T.Color('#CBE2F6') },
  }
  const mat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform vec3 uInnerColor;
      uniform vec3 uOuterColor;
      varying vec2 vUv;
      void main() {
        if (uProgress < 0.0 || uProgress > 1.0) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float dist = length(p);
        float radius = mix(0.08, 1.05, uProgress);
        float ring = exp(-pow((dist - radius) * 14.0, 2.0));
        float innerGlow = exp(-pow((dist - radius * 0.72) * 8.0, 2.0)) * 0.35;
        float fade = (1.0 - smoothstep(0.55, 1.0, uProgress)) * smoothstep(0.0, 0.08, uProgress);
        vec3 col = mix(uInnerColor, uOuterColor, smoothstep(0.2, 0.9, uProgress));
        float alpha = (ring * 0.68 + innerGlow) * fade;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  })
  const geo = new T.PlaneGeometry(13.2, 8.6)
  const mesh = new T.Mesh(geo, mat)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(-0.2, 0.024, -0.35)
  mesh.visible = false
  parent.add(mesh)

  let startedAt = -999
  let lastClock = 0
  const duration = 2.2

  return {
    trigger() {
      startedAt = lastClock
    },
    update(elapsed: number, simVista: CameraPreset | null, reducedMotion: boolean) {
      lastClock = elapsed
      let progress = -1
      if (elapsed - startedAt >= 0 && elapsed - startedAt <= duration) {
        progress = (elapsed - startedAt) / duration
      } else if (simVista === 'efecto-aterrizaje') {
        progress = reducedMotion ? 0.48 : ((elapsed * 0.46) % 1)
      }
      if (progress >= 0 && progress <= 1) {
        mesh.visible = true
        uniforms.uProgress.value = progress
      } else {
        mesh.visible = false
        uniforms.uProgress.value = -1
      }
    },
    dispose() {
      geo.dispose()
      mat.dispose()
    },
  }
}

const DEFAULT_MUTATIONS: LabMutationItem[] = [
  ...Array.from({ length: 11 }, (_, i) => ({
    id: i + 1,
    group: 'pipeline' as LabMutationGroup,
    label: `pipeline ${i + 1}`,
    status: 'detectada',
  })),
  ...Array.from({ length: 8 }, (_, i) => ({
    id: i + 12,
    group: 'board' as LabMutationGroup,
    label: `board ${i + 1}`,
    status: 'detectada',
  })),
  ...Array.from({ length: 7 }, (_, i) => ({
    id: i + 20,
    group: 'router' as LabMutationGroup,
    label: `router ${i + 1}`,
    status: 'detectada',
  })),
]

function createMutationChamber(parent: T.Group, anchor: T.Vector3, glowMap: T.Texture, shared: SharedLabMaterials) {
  const group = new T.Group()
  group.name = 'caos-mutation-chamber'
  group.position.copy(anchor)
  parent.add(group)

  const geometries: T.BufferGeometry[] = []
  const materials: T.Material[] = []
  const trackGeo = <G extends T.BufferGeometry>(g: G): G => {
    geometries.push(g)
    return g
  }
  const trackMat = <M extends T.Material>(m: M): M => {
    materials.push(m)
    return m
  }

  // Sleek vertical optical glass cylinder (radius 0.65m, height 2.28m) centered at (0, 1.24, 0)
  const outerGlass = new T.Mesh(
    trackGeo(new T.CylinderGeometry(0.65, 0.65, 2.28, 32, 1, true)),
    trackMat(
      new T.MeshStandardMaterial({
        color: '#9CC8E4',
        roughness: 0.08,
        metalness: 0.25,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    ),
  )
  outerGlass.position.set(0, 1.24, 0)
  group.add(outerGlass)

  // Upper & lower optical emitter caps + volumetric emitter cones (merged into 1 mesh)
  const emitterConesGeo = trackGeo(
    mergeBakedGeometries([
      { geometry: new T.CylinderGeometry(0.46, 0.14, 0.38, 24, 1, true), position: [0, 0.29, 0], disposeSource: true },
      { geometry: new T.CylinderGeometry(0.14, 0.46, 0.38, 24, 1, true), position: [0, 2.19, 0], disposeSource: true },
    ]),
  )
  const emitterConesMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#5CE1E6',
      transparent: true,
      opacity: 0.16,
      blending: T.AdditiveBlending,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  )
  group.add(new T.Mesh(emitterConesGeo, emitterConesMat))

  // Inner optical core column & base aperture glow
  const coreSpineMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#5CE1E6',
      transparent: true,
      opacity: 0.48,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  const coreSpine = new T.Mesh(trackGeo(new T.CylinderGeometry(0.042, 0.042, 2.24, 16)), coreSpineMat)
  coreSpine.position.set(0, 1.24, 0)
  group.add(coreSpine)

  // 3D Double-Helix Code-Genome Strand connecting the 26 mutation nodes (1 merged TubeGeometry!)
  const helixStrandGeos: T.BufferGeometry[] = []
  for (const phaseShift of [0, Math.PI]) {
    const pts: T.Vector3[] = []
    for (let s = 0; s <= 32; s++) {
      const f = s / 32
      const a = f * Math.PI * 4.5 + phaseShift
      const r = 0.29
      pts.push(new T.Vector3(r * Math.cos(a), 0.32 + f * 1.66, r * Math.sin(a)))
    }
    const curve = new T.CatmullRomCurve3(pts)
    helixStrandGeos.push(new T.TubeGeometry(curve, 44, 0.0065, 6, false))
  }
  const mergedHelixGeo = trackGeo(mergeGeometries(helixStrandGeos, false))
  helixStrandGeos.forEach(g => g.dispose())
  const helixMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#5CE1E6',
      transparent: true,
      opacity: 0.46,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  const helixMesh = new T.Mesh(mergedHelixGeo, helixMat)
  helixMesh.userData.dynamic = true
  group.add(helixMesh)

  const baseAperture = new T.Mesh(
    trackGeo(new T.RingGeometry(0.12, 0.54, 32)),
    trackMat(
      new T.MeshBasicMaterial({
        color: '#5CE1E6',
        transparent: true,
        opacity: 0.34,
        blending: T.AdditiveBlending,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    ),
  )
  baseAperture.rotation.x = -Math.PI / 2
  baseAperture.position.set(0, 0.115, 0)
  group.add(baseAperture)

  // 5 horizontal luminous containment rings wrapping the glass cylinder (1 InstancedMesh)
  const ringGeo = trackGeo(new T.TorusGeometry(0.665, 0.014, 10, 36))
  const ringInstMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.85,
    }),
  )
  const ringHeights = [0.18, 0.68, 1.24, 1.80, 2.30]
  const ringInst = new T.InstancedMesh(ringGeo, ringInstMat, ringHeights.length)
  const instDummy = new T.Object3D()
  const instCol = new T.Color()
  for (const [idx, ry] of ringHeights.entries()) {
    instDummy.position.set(0, ry, 0)
    instDummy.rotation.set(Math.PI / 2, 0, 0)
    instDummy.scale.set(1, 1, 1)
    instDummy.updateMatrix()
    ringInst.setMatrixAt(idx, instDummy.matrix)
    ringInst.setColorAt(idx, instCol.set(idx % 2 === 0 ? '#EBD3BB' : '#5CE1E6'))
  }
  ringInst.instanceMatrix.needsUpdate = true
  if (ringInst.instanceColor) ringInst.instanceColor.needsUpdate = true
  ringInst.computeBoundingSphere()
  group.add(ringInst)

  // 6 fine vertical optical suspension filaments inside the cylinder (1 InstancedMesh)
  const filamentMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#78A8C8',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  )
  const filamentGeo = trackGeo(new T.CylinderGeometry(0.004, 0.004, 2.18, 6))
  const filInst = new T.InstancedMesh(filamentGeo, filamentMat, 6)
  instDummy.rotation.set(0, 0, 0)
  instDummy.scale.set(1, 1, 1)
  for (let f = 0; f < 6; f++) {
    const a = (f * Math.PI) / 3
    instDummy.position.set(0.38 * Math.cos(a), 1.24, 0.38 * Math.sin(a))
    instDummy.updateMatrix()
    filInst.setMatrixAt(f, instDummy.matrix)
  }
  filInst.instanceMatrix.needsUpdate = true
  filInst.computeBoundingSphere()
  group.add(filInst)

  // Front-SE mounted real count display ("26/26 · 499 pruebas") angled at 45°
  const panelCanvas = document.createElement('canvas')
  panelCanvas.width = 768
  panelCanvas.height = 256
  const pCtx = panelCanvas.getContext('2d')!
  const panelTex = new T.CanvasTexture(panelCanvas)
  panelTex.colorSpace = T.SRGBColorSpace
  panelTex.anisotropy = 4

  const panelYaw = 0.78
  const pSin = Math.sin(panelYaw)
  const pCos = Math.cos(panelYaw)
  const bezelBox = addBox(group, [1.24, 0.44, 0.04], [0.71 * pSin, 2.02, 0.71 * pCos], shared.borderMat)
  bezelBox.rotation.y = panelYaw
  bezelBox.castShadow = false
  const trimBox = addBox(group, [1.26, 0.014, 0.046], [0.71 * pSin, 2.245, 0.71 * pCos], shared.silverHighlight)
  trimBox.rotation.y = panelYaw
  trimBox.castShadow = false
  const panelScreen = new T.Mesh(
    trackGeo(new T.PlaneGeometry(1.18, 0.39)),
    trackMat(new T.MeshBasicMaterial({ map: panelTex })),
  )
  panelScreen.rotation.y = panelYaw
  panelScreen.position.set(0.736 * pSin, 2.02, 0.736 * pCos)
  group.add(panelScreen)

  // 1 InstancedMesh for all 26 real mutation nodes suspended INSIDE the glass cylinder in a 3D helical constellation
  const nodeGeo = trackGeo(new T.OctahedronGeometry(0.052, 1))
  const nodeMat = trackMat(new T.MeshBasicMaterial({ color: '#ffffff' }))
  const nodeCoords: Array<{ x: number; y: number; z: number; index: number }> = []
  const totalNodes = 26
  for (let i = 0; i < totalNodes; i++) {
    const tier = i < 11 ? 0 : i < 19 ? 1 : 2
    const angle = i * 0.78 + tier * 0.45
    const radius = 0.24 + (i % 3) * 0.085
    const y = 0.34 + (i / (totalNodes - 1)) * 1.62
    nodeCoords.push({
      x: radius * Math.cos(angle),
      y,
      z: radius * Math.sin(angle),
      index: i,
    })
  }
  const nodeInst = new T.InstancedMesh(nodeGeo, nodeMat, nodeCoords.length)
  group.add(nodeInst)

  // Dual counter-sweeping laser scanner rings + target lock reticle around inspected node
  const hunterMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#EBD3BB',
      transparent: true,
      opacity: 0.82,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  const hunterRing = new T.Mesh(trackGeo(new T.TorusGeometry(0.56, 0.014, 8, 32)), hunterMat)
  hunterRing.rotation.x = Math.PI / 2
  hunterRing.position.set(0, 1.15, 0)
  hunterRing.userData.dynamic = true
  group.add(hunterRing)

  const hunterDisc = new T.Mesh(
    trackGeo(new T.CircleGeometry(0.55, 28)),
    trackMat(
      new T.MeshBasicMaterial({
        color: '#5CE1E6',
        transparent: true,
        opacity: 0.16,
        blending: T.AdditiveBlending,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    ),
  )
  hunterDisc.rotation.x = -Math.PI / 2
  hunterRing.add(hunterDisc)

  // Target-lock holographic ring framing the currently locked mutation node
  const lockRing = new T.Mesh(
    trackGeo(new T.TorusGeometry(0.095, 0.007, 6, 20)),
    trackMat(
      new T.MeshBasicMaterial({
        color: '#5CE1E6',
        transparent: true,
        opacity: 0.88,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  )
  lockRing.userData.dynamic = true
  group.add(lockRing)

  const hunterGlowMat = trackMat(
    new T.SpriteMaterial({
      map: glowMap,
      color: '#EBD3BB',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  const hunterGlow = new T.Sprite(hunterGlowMat)
  hunterGlow.scale.set(0.42, 0.42, 1)
  group.add(hunterGlow)

  // Invisible hit cylinder for 3D click & hover inspection of the Mutation Chamber
  const hitMesh = new T.Mesh(
    trackGeo(new T.CylinderGeometry(0.76, 0.76, 2.38, 12)),
    trackMat(new T.MeshBasicMaterial({ visible: false })),
  )
  hitMesh.position.set(0, 1.24, 0)
  hitMesh.name = 'caos-mutation-hit'
  group.add(hitMesh)

  let lastSignature = ''
  let currentLab: OfficeLab | null = null

  function drawPanel(lab: OfficeLab | null) {
    const caught = lab?.mutation.caught ?? '—'
    const total = lab?.mutation.total ?? '—'
    const pytestCount = lab?.tests.pytest_count ?? '—'
    const pipeN = lab?.mutation.groups.pipeline ?? '—'
    const boardN = lab?.mutation.groups.board ?? '—'
    const routerN = lab?.mutation.groups.router ?? '—'

    pCtx.fillStyle = '#08090C'
    pCtx.fillRect(0, 0, panelCanvas.width, panelCanvas.height)
    pCtx.strokeStyle = '#383B44'
    pCtx.lineWidth = 4
    pCtx.strokeRect(6, 6, panelCanvas.width - 12, panelCanvas.height - 12)

    pCtx.fillStyle = '#EBD3BB'
    pCtx.fillRect(24, 22, 136, 4)

    pCtx.fillStyle = '#B8BDC6'
    pCtx.font = '600 20px "JetBrains Mono", monospace'
    pCtx.fillText('MUTATION CHAMBER', 24, 56)

    pCtx.fillStyle = '#EBD3BB'
    pCtx.font = '700 88px "JetBrains Mono", monospace'
    pCtx.fillText(`${caught}/${total}`, 24, 152)

    pCtx.fillStyle = '#EDEAE5'
    pCtx.font = '600 42px "JetBrains Mono", monospace'
    pCtx.fillText(`${pytestCount} tests`, 340, 144)

    pCtx.fillStyle = '#5CE1E6'
    pCtx.font = '600 19px "JetBrains Mono", monospace'
    pCtx.fillText(`PIPELINE ${pipeN} · BOARD ${boardN} · ROUTER ${routerN} · CAUGHT`, 24, 222)

    panelTex.needsUpdate = true
  }

  drawPanel(null)
  let disposed = false
  if (typeof document !== 'undefined' && document.fonts) {
    void document.fonts.load('700 42px "JetBrains Mono"', '26/26 pruebas').then(() => {
      if (!disposed) drawPanel(currentLab)
    })
  }

  const dummy = new T.Object3D()
  const tmpColor = new T.Color()

  return {
    hitMesh,
    update(elapsed: number, lab: OfficeLab | null, reducedMotion: boolean) {
      currentLab = lab
      const caught = lab?.mutation.caught ?? '—'
      const total = lab?.mutation.total ?? '—'
      const pytestCount = lab?.tests.pytest_count ?? '—'
      const sig = `${caught}/${total}/${pytestCount}`
      if (sig !== lastSignature) {
        lastSignature = sig
        drawPanel(lab)
      }

      const items = lab?.mutation.items.length ? lab.mutation.items : DEFAULT_MUTATIONS
      const phase = reducedMotion ? 0.55 : 0.5 + 0.5 * Math.sin(elapsed * 1.15)
      const scanY = 0.34 + phase * 1.62
      hunterRing.position.y = scanY
      const orbit = reducedMotion ? 0 : elapsed * 0.22
      helixMesh.rotation.y = orbit

      let closestNode = nodeCoords[0]
      let closestDist = Infinity
      let closestRx = 0
      let closestRz = 0
      const cosO = Math.cos(orbit)
      const sinO = Math.sin(orbit)
      for (let i = 0; i < nodeCoords.length; i++) {
        const node = nodeCoords[i]
        const rx = node.x * cosO - node.z * sinO
        const rz = node.x * sinO + node.z * cosO
        const d = Math.abs(node.y - scanY)
        if (d < closestDist) {
          closestDist = d
          closestNode = node
          closestRx = rx
          closestRz = rz
        }
        const item = items[node.index]
        const detected = !item || item.status === 'detectada'
        const lock = Math.max(0, 1 - d / 0.22)
        if (detected) {
          tmpColor.set(lock > 0.42 ? '#F6E2CA' : i < 11 ? '#5CE1E6' : i < 19 ? '#A9CBE0' : '#EBD3BB')
        } else {
          tmpColor.set('#383C46')
        }
        nodeInst.setColorAt(i, tmpColor)
        dummy.position.set(rx, node.y, rz)
        dummy.rotation.set(0, reducedMotion ? 0.35 : elapsed * 0.9 + i * 0.31, 0)
        const s = 1 + lock * 0.32
        dummy.scale.set(s, s, s)
        dummy.updateMatrix()
        nodeInst.setMatrixAt(i, dummy.matrix)
      }
      nodeInst.instanceMatrix.needsUpdate = true
      if (nodeInst.instanceColor) nodeInst.instanceColor.needsUpdate = true

      if (closestNode) {
        hunterGlow.position.set(closestRx, closestNode.y, closestRz)
        hunterGlowMat.opacity = reducedMotion ? 0.26 : 0.34 + 0.18 * Math.sin(elapsed * 5.2)
        lockRing.position.set(closestRx, closestNode.y, closestRz)
        lockRing.rotation.set(elapsed * 1.4, elapsed * 1.9, 0)
      }
    },
    dispose() {
      disposed = true
      panelTex.dispose()
      ringInst.dispose()
      filInst.dispose()
      nodeInst.dispose()
      geometries.forEach(g => g.dispose())
      materials.forEach(m => m.dispose())
    },
  }
}

/**
 * Science & Technology Oscilloscope, FFT Spectrum, Thermal Radar & Laser Interferometer Workbench.
 */
interface ScopeInput {
  poses: Record<Queue, Pose>
  events: readonly ActivityEvent[]
}

function createOscilloscopeBench(parent: T.Group, anchor: T.Vector3, shared: SharedLabMaterials) {
  const group = new T.Group()
  group.name = 'caos-oscilloscope-bench'
  group.position.copy(anchor)
  parent.add(group)

  // Brushed-silver steel lab workbench frame
  addBox(group, [1.56, 0.044, 0.68], [0, 0.64, 0], shared.obsidianMat).castShadow = false
  addBox(group, [1.58, 0.010, 0.70], [0, 0.666, 0], shared.silverHighlight).castShadow = false
  addBox(group, [1.46, 0.032, 0.58], [0, 0.24, 0], shared.silverValley).castShadow = false
  for (const x of [-0.70, 0.70]) {
    for (const z of [-0.28, 0.28]) {
      addBox(group, [0.044, 0.64, 0.044], [x, 0.32, z], shared.silverBody).castShadow = false
    }
  }

  // Dual scientific instrument chassis + precision rotary dials
  addBox(group, [0.62, 0.34, 0.32], [-0.36, 0.84, -0.04], shared.obsidianMat).castShadow = false
  addBox(group, [0.64, 0.012, 0.34], [-0.36, 1.015, -0.04], shared.silverHighlight).castShadow = false
  addBox(group, [0.52, 0.28, 0.30], [0.26, 0.81, -0.04], shared.obsidianMat).castShadow = false
  addBox(group, [0.54, 0.012, 0.32], [0.26, 0.955, -0.04], shared.silverHighlight).castShadow = false
  for (const dx of [-0.62, -0.10, 0.04, 0.48]) {
    addBox(group, [0.022, 0.022, 0.024], [dx, 0.72, 0.125], shared.silverHighlight).castShadow = false
  }

  // 3D Articulated Laser Interferometer & Optical Probe Arm on right side of workbench (x = 0.62)
  addBox(group, [0.18, 0.022, 0.18], [0.62, 0.674, 0.10], shared.silverBody).castShadow = false
  addBox(group, [0.032, 0.42, 0.032], [0.62, 0.88, -0.02], shared.silverBody).castShadow = false
  addBox(group, [0.026, 0.026, 0.22], [0.62, 1.08, 0.07], shared.silverHighlight).castShadow = false
  addBox(group, [0.036, 0.065, 0.036], [0.62, 1.04, 0.15], shared.obsidianMat).castShadow = false

  // Vertical laser interferometer beam + levitating spinning crystalline sample
  const scanBeamMat = new T.MeshBasicMaterial({
    color: '#5CE1E6',
    transparent: true,
    opacity: 0.78,
    blending: T.AdditiveBlending,
    depthWrite: false,
  })
  const laserBeam = addBox(group, [0.009, 0.32, 0.009], [0.62, 0.84, 0.15], scanBeamMat)
  laserBeam.castShadow = false

  const sampleCrystalGeo = new T.OctahedronGeometry(0.046, 0)
  const sampleCrystalMat = new T.MeshBasicMaterial({ color: '#EBD3BB', wireframe: true })
  const sampleCrystal = new T.Mesh(sampleCrystalGeo, sampleCrystalMat)
  sampleCrystal.position.set(0.62, 0.77, 0.15)
  sampleCrystal.userData.dynamic = true
  group.add(sampleCrystal)

  // Telemetry dome over the four screens (1 draw call)
  const domeGeo = mergeColoredParts([0.84, 0.90].map((rad, k): ColoredGeometryPart => ({
    geometry: new T.TorusGeometry(rad, k ? 0.007 : 0.014, 6, 48, Math.PI), position: [0, 0.94, -0.10], color: k ? '#6EE7B7' : '#C9D2DC', disposeSource: true,
  })))
  const domeMat = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
  const domeMesh = new T.Mesh(domeGeo, domeMat)
  domeMesh.userData.dynamic = true
  group.add(domeMesh)

  // 4-Quadrant Scientific Atlas Canvas (512x288 -> 1 draw call for 4 distinct instruments!)
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 288
  const ctx = canvas.getContext('2d')!
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace

  const makeQuadPlane = (w: number, h: number, u0: number, v0: number, u1: number, v1: number) => {
    const g = new T.PlaneGeometry(w, h)
    const uv = g.attributes.uv as T.BufferAttribute
    uv.setXY(0, u0, v1)
    uv.setXY(1, u1, v1)
    uv.setXY(2, u0, v0)
    uv.setXY(3, u1, v0)
    uv.needsUpdate = true
    return g
  }

  const scopeMat = new T.MeshBasicMaterial({ map: tex })
  const mergedScreenGeo = mergeBakedGeometries([
    // Screen 1 (Lower-Left Chassis): TL Quadrant (0..0.5, 0.5..1.0) -> Phase & Lissajous Oscilloscope
    { geometry: makeQuadPlane(0.48, 0.25, 0.0, 0.5, 0.5, 1.0), position: [-0.36, 0.85, 0.125], disposeSource: true },
    // Screen 2 (Lower-Right Chassis): TR Quadrant (0.5..1.0, 0.5..1.0) -> FFT Spectrum Analyzer
    { geometry: makeQuadPlane(0.40, 0.20, 0.5, 0.5, 1.0, 1.0), position: [0.26, 0.82, 0.115], disposeSource: true },
    // Screen 3 (Upper-Left Monitor): BL Quadrant (0.0..0.5, 0.0..0.5) -> Polar Cryo & Tokens Radar
    { geometry: makeQuadPlane(0.42, 0.20, 0.0, 0.0, 0.5, 0.5), position: [-0.44, 1.42, -0.082], disposeSource: true },
    // Screen 4 (Upper-Right Monitor): BR Quadrant (0.5..1.0, 0.0..0.5) -> 4-Channel SSE Logic Analyzer
    { geometry: makeQuadPlane(0.42, 0.20, 0.5, 0.0, 1.0, 0.5), position: [0.44, 1.42, -0.082], disposeSource: true },
  ])
  group.add(new T.Mesh(mergedScreenGeo, scopeMat))

  // Invisible hit volume for 3D click & hover inspection of the Oscilloscope Bench
  const hitGeo = new T.BoxGeometry(1.64, 1.15, 0.78)
  const hitMat = new T.MeshBasicMaterial({ visible: false })
  const hitMesh = new T.Mesh(hitGeo, hitMat)
  hitMesh.position.set(0, 0.92, 0)
  hitMesh.name = 'caos-oscilloscope-hit'
  group.add(hitMesh)

  let lastDraw = -999

  function drawScope(elapsed: number, input: ScopeInput, reducedMotion: boolean) {
    const qw = 256
    const qh = 144
    ctx.fillStyle = '#070A0F'
    ctx.fillRect(0, 0, 512, 288)
    ctx.textAlign = 'left'
    for (const [ox, oy] of [[0, 0], [qw, 0], [0, qh], [qw, qh]]) {
      ctx.strokeStyle = '#283240'
      ctx.lineWidth = 2
      ctx.strokeRect(ox + 4, oy + 4, qw - 8, qh - 8)
    }
    const title = (text: string, x: number, y: number) => {
      ctx.fillStyle = '#EBD3BB'
      ctx.font = '600 12px "JetBrains Mono", monospace'
      ctx.fillText(text, x + 12, y + 22)
    }

    // 1. Who is working right now
    title('AGENTS WORKING', 0, 0)
    queues.forEach((q, i) => {
      const on = isWorking(input.poses[q])
      const pulse = reducedMotion || !on ? 1 : 0.72 + 0.28 * Math.sin(elapsed * 4 + i)
      const bar = on ? 72 * pulse : 8
      ctx.fillStyle = on ? cast[q].accent : '#2A303C'
      ctx.fillRect(16 + i * 33, 116 - bar, 22, bar)
      ctx.fillStyle = '#B8C4D0'
      ctx.font = '600 10px "JetBrains Mono", monospace'
      ctx.fillText(cast[q].name.slice(0, 4), 14 + i * 33, 131)
    })

    // 2. Events by kind
    title('EVENTS BY TYPE', qw, 0)
    const kinds = Object.keys(EVENT_LABEL) as ActivityEvent['kind'][]
    const counts = kinds.map(k => input.events.filter(e => e.kind === k).length)
    const top = Math.max(1, ...counts)
    kinds.forEach((k, i) => {
      const y = 38 + i * 20
      ctx.fillStyle = '#B8C4D0'
      ctx.font = '600 11px "JetBrains Mono", monospace'
      ctx.fillText(EVENT_LABEL[k], qw + 12, y + 10)
      ctx.fillStyle = '#5CE1E6'
      ctx.fillRect(qw + 92, y, (counts[i] / top) * 112, 11)
      ctx.fillStyle = '#EDEAE5'
      ctx.fillText(String(counts[i]), qw + 212, y + 10)
    })

    // 3. Events per day
    title('EVENTS · 7 DAYS', 0, qh)
    const perDay = eventsPerDay(input.events, Date.now() / 1000)
    const dayTop = Math.max(1, ...perDay)
    perDay.forEach((n, i) => {
      const h = Math.max(2, (n / dayTop) * 66)
      ctx.fillStyle = n ? '#6EE7B7' : '#2A303C'
      ctx.fillRect(18 + i * 32, qh + 116 - h, 20, h)
      ctx.fillStyle = '#B8C4D0'
      ctx.font = '600 11px "JetBrains Mono", monospace'
      ctx.fillText(String(n), 20 + i * 32, qh + 131)
    })

    // 4. Logic analyzer: the last events, one tick each, on their own channel
    title('BUS · LAST 28', qw, qh)
    const recent = [...input.events].sort((a, b) => a.ts - b.ts).slice(-28)
    CHANNELS.forEach((ch, c) => {
      const y = qh + 50 + c * 23
      ctx.fillStyle = '#9EA4B0'
      ctx.font = '600 10px "JetBrains Mono", monospace'
      ctx.fillText(ch, qw + 12, y)
      ctx.fillStyle = '#28303C'
      ctx.fillRect(qw + 54, y - 1, 190, 1)
      recent.forEach((ev, i) => {
        if (channelOf(ev) !== ch) return
        ctx.fillStyle = CHANNEL_COLOR[ch]
        ctx.fillRect(qw + 56 + i * 6.7, y - 12, 4, 12)
      })
    })
    tex.needsUpdate = true
  }

  return {
    hitMesh,
    update(elapsed: number, input: ScopeInput, intervalSec: number, reducedMotion: boolean) {
      if (!reducedMotion) {
        sampleCrystal.rotation.y = elapsed * 1.4
        sampleCrystal.rotation.x = Math.sin(elapsed * 1.1) * 0.35
        sampleCrystal.position.y = 0.77 + Math.sin(elapsed * 2.6) * 0.012
      }
      if (lastDraw < 0 || (!reducedMotion && elapsed - lastDraw >= intervalSec)) {
        lastDraw = elapsed
        drawScope(elapsed, input, reducedMotion)
      }
    },
    dispose() {
      domeGeo.dispose()
      domeMat.dispose()
      tex.dispose()
      mergedScreenGeo.dispose()
      scopeMat.dispose()
      scanBeamMat.dispose()
      sampleCrystalGeo.dispose()
      sampleCrystalMat.dispose()
      hitGeo.dispose()
      hitMat.dispose()
    },
  }
}

/**
 * Interactive 3D Object #1: Director's Delivery Tray with Optical Data Slates & Floating Holo-Badge.
 */
function createDeliveryTray(parent: T.Group, anchor: T.Vector3, shared: SharedLabMaterials) {
  const group = new T.Group()
  group.name = 'caos-delivery-tray'
  group.position.copy(anchor)
  parent.add(group)

  const mSlate = new T.MeshBasicMaterial({ color: '#ffffff' })
  const mChampEdge = new T.MeshBasicMaterial({ color: '#EBD3BB' })

  // Tray body (obsidian & brushed-silver docking cradle)
  addBox(group, [0.34, 0.016, 0.28], [0, 0.008, 0], shared.obsidianMat).castShadow = false
  addBox(group, [0.36, 0.046, 0.014], [0, 0.026, -0.14], shared.silverBody).castShadow = false
  addBox(group, [0.014, 0.046, 0.28], [-0.175, 0.026, 0], shared.silverBody).castShadow = false
  addBox(group, [0.014, 0.046, 0.28], [0.175, 0.026, 0], shared.silverBody).castShadow = false
  addBox(group, [0.36, 0.010, 0.016], [0, 0.052, -0.14], shared.silverHighlight).castShadow = false

  // Status glow rim along front edge (glows champagne when deliveries await!)
  const rimGlow = addBox(group, [0.28, 0.008, 0.012], [0, 0.016, 0.135], mChampEdge)
  rimGlow.castShadow = false
  rimGlow.userData.dynamic = true

  // Stack of up to 8 Optical Crystal Data Slates (1 InstancedMesh with alternating cyan/champagne edge tint!)
  const maxSheets = 8
  const sheetGeo = new T.BoxGeometry(0.24, 0.006, 0.20)
  const sheetsInst = new T.InstancedMesh(sheetGeo, mSlate, maxSheets)
  sheetsInst.userData.dynamic = true
  sheetsInst.frustumCulled = false
  const sheetDummy = new T.Object3D()
  const slateCol = new T.Color()
  for (let i = 0; i < maxSheets; i++) {
    sheetDummy.position.set(((i % 3) - 1) * 0.008, 0.022 + i * 0.009, ((i % 2) - 0.5) * 0.008)
    sheetDummy.rotation.set(0, ((i % 5) - 2) * 0.035, 0)
    sheetDummy.updateMatrix()
    sheetsInst.setMatrixAt(i, sheetDummy.matrix)
    sheetsInst.setColorAt(i, slateCol.set(i % 2 === 0 ? '#5CE1E6' : '#EBD3BB'))
  }
  sheetsInst.instanceMatrix.needsUpdate = true
  if (sheetsInst.instanceColor) sheetsInst.instanceColor.needsUpdate = true
  sheetsInst.computeBoundingSphere()
  sheetsInst.count = 0
  sheetsInst.visible = false
  group.add(sheetsInst)

  // Floating 3D Holographic Counter Badge above the Delivery Tray
  const badgeCanvas = document.createElement('canvas')
  badgeCanvas.width = 256
  badgeCanvas.height = 80
  const bCtx = badgeCanvas.getContext('2d')!
  const badgeTex = new T.CanvasTexture(badgeCanvas)
  badgeTex.colorSpace = T.SRGBColorSpace
  const badgeMat = new T.SpriteMaterial({ map: badgeTex, transparent: true, depthWrite: false })
  const badgeSprite = new T.Sprite(badgeMat)
  badgeSprite.scale.set(0.38, 0.12, 1)
  badgeSprite.position.set(0, 0.22, 0)
  badgeSprite.visible = false
  group.add(badgeSprite)

  let lastCount = -1
  function drawBadge(count: number) {
    bCtx.clearRect(0, 0, 256, 80)
    bCtx.fillStyle = 'rgba(10, 14, 22, 0.90)'
    bCtx.fillRect(4, 4, 248, 72)
    bCtx.strokeStyle = '#EBD3BB'
    bCtx.lineWidth = 3
    bCtx.strokeRect(4, 4, 248, 72)
    bCtx.fillStyle = '#5CE1E6'
    bCtx.fillRect(4, 4, 248, 5)
    bCtx.fillStyle = '#EBD3BB'
    bCtx.font = '700 22px "JetBrains Mono", monospace'
    bCtx.fillText(`${count} TO DECIDE`, 18, 36)
    bCtx.fillStyle = '#DCD8D2'
    bCtx.font = '600 14px "JetBrains Mono", monospace'
    bCtx.fillText('CLICK TO REVIEW', 18, 60)
    badgeTex.needsUpdate = true
  }

  // Generous invisible hit volume for effortless clicking
  const hitGeo = new T.BoxGeometry(0.54, 0.38, 0.46)
  const hitMat = new T.MeshBasicMaterial({ visible: false })
  const hitMesh = new T.Mesh(hitGeo, hitMat)
  hitMesh.position.set(0, 0.16, 0)
  hitMesh.name = 'caos-delivery-tray-hit'
  group.add(hitMesh)

  return {
    hitMesh,
    update(deliveryCount: number, elapsed: number, reducedMotion: boolean) {
      const shown = Math.min(maxSheets, Math.max(0, deliveryCount))
      sheetsInst.visible = shown > 0
      sheetsInst.count = shown
      rimGlow.visible = shown > 0
      badgeSprite.visible = shown > 0
      if (shown !== lastCount && shown > 0) {
        lastCount = shown
        drawBadge(deliveryCount)
      }
      if (shown > 0) {
        const pulse = reducedMotion ? 1.0 : 0.72 + 0.28 * Math.sin(elapsed * 3.0)
        mChampEdge.color.set('#EBD3BB').multiplyScalar(pulse)
        badgeSprite.position.y = 0.22 + (reducedMotion ? 0 : Math.sin(elapsed * 2.6) * 0.012)
      }
    },
    dispose() {
      sheetGeo.dispose()
      sheetsInst.dispose()
      badgeTex.dispose()
      badgeMat.dispose()
      hitGeo.dispose()
      hitMat.dispose()
      mSlate.dispose()
      mChampEdge.dispose()
    },
  }
}

/**
 * Interactive 3D Object #2: Frameless Smoked-Glass Holo-Board with Topological Node Graph (Zone 1).
 */
function createPlanWhiteboard(parent: T.Group, anchor: T.Vector3, shared: SharedLabMaterials) {
  const group = new T.Group()
  group.name = 'caos-plan-whiteboard'
  group.position.copy(anchor)
  group.rotation.y = -0.68
  parent.add(group)

  // Sleek freestanding architectural holo-frame with glowing vertical optical side-rails
  const railGlowMat = new T.MeshBasicMaterial({ color: '#5CE1E6' })
  for (const x of [-0.63, 0.63]) {
    addBox(group, [0.032, 1.82, 0.036], [x, 0.91, 0], shared.silverBody).castShadow = false
    addBox(group, [0.010, 1.02, 0.042], [x * 0.985, 1.26, 0.004], railGlowMat).castShadow = false
    addBox(group, [0.048, 0.036, 0.38], [x, 0.018, 0], shared.obsidianMat).castShadow = false
  }
  addBox(group, [1.32, 0.038, 0.058], [0, 0.74, 0.01], shared.silverHighlight).castShadow = false
  addBox(group, [1.32, 0.034, 0.048], [0, 1.78, 0], shared.silverHighlight).castShadow = false

  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 384
  const ctx = canvas.getContext('2d')!
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4

  const boardGeo = new T.PlaneGeometry(1.22, 0.98)
  const boardMat = new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.95 })
  const hitMesh = new T.Mesh(boardGeo, boardMat)
  hitMesh.position.set(0, 1.26, 0.012)
  hitMesh.name = 'caos-plan-whiteboard-hit'
  group.add(hitMesh)

  let lastSig = ''

  function drawBoard(runs: OfficeOrchestration[], draftPlan: OrchestrationPlan | null) {
    const w = canvas.width
    const h = canvas.height
    ctx.fillStyle = 'rgba(10, 14, 22, 0.92)'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#5CE1E6'
    ctx.lineWidth = 3
    ctx.strokeRect(6, 6, w - 12, h - 12)

    // Fine holographic coordinate grid
    ctx.strokeStyle = 'rgba(92, 225, 230, 0.08)'
    ctx.lineWidth = 1
    for (let x = 32; x < w; x += 32) {
      ctx.beginPath()
      ctx.moveTo(x, 12)
      ctx.lineTo(x, h - 12)
      ctx.stroke()
    }
    for (let y = 32; y < h; y += 32) {
      ctx.beginPath()
      ctx.moveTo(12, y)
      ctx.lineTo(w - 12, y)
      ctx.stroke()
    }

    ctx.fillStyle = '#5CE1E6'
    ctx.fillRect(22, 20, 112, 3)
    ctx.fillStyle = '#EBD3BB'
    ctx.font = '700 18px "JetBrains Mono", monospace'
    ctx.fillText('PLAN BOARD', 22, 48)

    const active = runs[0]
    const items = active
      ? active.subtasks.slice(0, 5).map(s => ({
          who: cast[s.agent as Queue]?.name ?? s.agent,
          accent: cast[s.agent as Queue]?.accent ?? '#5CE1E6',
          title: s.title,
          state: s.state,
        }))
      : draftPlan
        ? draftPlan.subtasks.slice(0, 5).map(s => ({
            who: cast[s.agent as Queue]?.name ?? s.agent,
            accent: cast[s.agent as Queue]?.accent ?? '#EBD3BB',
            title: s.title,
            state: 'draft',
          }))
        : []

    const headerTitle = active
      ? `ORCHESTRATION · ${(cast[active.orchestrator as Queue]?.name ?? active.orchestrator).toUpperCase()} (${active.phase === 'synthesizing' ? 'SYNTHESIS' : 'DELEGATING'})`
      : draftPlan
        ? `DRAFT · ${(draftPlan.goal || 'UNTITLED PLAN').toUpperCase().slice(0, 34)}`
        : 'CLICK TO WRITE A PLAN'
    ctx.fillStyle = '#EDEAE5'
    ctx.font = '600 15px "JetBrains Mono", monospace'
    ctx.fillText(headerTitle, 22, 78, w - 44)

    // Left root node (ORQUESTADOR) connected by Bezier arcs to subtask nodes on the right
    const rootX = 64
    const rootY = 210
    items.forEach((sub, idx) => {
      const ny = 122 + idx * 46
      const nx = 164
      ctx.strokeStyle = sub.state === 'delivered' ? '#6EE7B7' : '#EBD3BB'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(rootX + 18, rootY)
      ctx.bezierCurveTo(rootX + 54, rootY, nx - 44, ny, nx - 10, ny)
      ctx.stroke()

      // Node card
      ctx.fillStyle = 'rgba(18, 24, 36, 0.92)'
      ctx.fillRect(nx, ny - 16, 322, 34)
      ctx.strokeStyle = sub.accent
      ctx.lineWidth = 2
      ctx.strokeRect(nx, ny - 16, 322, 34)
      ctx.fillStyle = sub.accent
      ctx.fillRect(nx, ny - 16, 6, 34)

      ctx.fillStyle = '#EDEAE5'
      ctx.font = '700 13.5px "JetBrains Mono", monospace'
      ctx.fillText(`${sub.who.toUpperCase()} · ${sub.title.slice(0, 26)}`, nx + 14, ny + 5, 298)
    })

    // Root Orchestrator Hub Circle
    const lead = active?.orchestrator ?? draftPlan?.orchestrator
    ctx.fillStyle = '#141B28'
    ctx.beginPath()
    ctx.arc(rootX, rootY, 24, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#5CE1E6'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.fillStyle = '#EBD3BB'
    ctx.font = '700 12px "JetBrains Mono", monospace'
    ctx.fillText(lead ? (cast[lead as Queue]?.name ?? lead).slice(0, 5) : '—', rootX - 18, rootY + 4, 38)

    // Bottom segmented synthesis progress bar
    ctx.fillStyle = '#8FA4BC'
    ctx.font = '600 12px "JetBrains Mono", monospace'
    const total = active?.subtasks.length ?? 0
    const delivered = active?.subtasks.filter(t => t.state === 'delivered').length ?? 0
    ctx.fillText(total ? `PLAN PROGRESS · ${delivered}/${total}` : 'NO PLAN RUNNING', 22, 344)
    for (let seg = 0; seg < 16; seg++) {
      ctx.fillStyle = total && seg < Math.round((delivered / total) * 16) ? '#5CE1E6' : '#222A38'
      ctx.fillRect(22 + seg * 29, 354, 23, 8)
    }

    tex.needsUpdate = true
  }

  drawBoard([], null)

  return {
    hitMesh,
    update(runs: OfficeOrchestration[], draftPlan: OrchestrationPlan | null) {
      const sig = JSON.stringify({
        runs: runs.map(r => [r.id, r.phase, r.subtasks.map(s => [s.id, s.state, s.title])]),
        draft: draftPlan ? [draftPlan.goal, draftPlan.subtasks.map(s => [s.id, s.title, s.agent])] : null,
      })
      if (sig !== lastSig) {
        lastSig = sig
        drawBoard(runs, draftPlan)
      }
    },
    dispose() {
      tex.dispose()
      boardGeo.dispose()
      boardMat.dispose()
      railGlowMat.dispose()
    },
  }
}

/**
 * Zone #1: Trace Archive with Crystalline Memory Cartridges, Robotic Laser Scanner & 3D Pedestal Holo.
 */
function createTraceArchive(parent: T.Group, anchor: T.Vector3, shared: SharedLabMaterials) {
  const group = new T.Group()
  group.name = 'caos-trace-archive'
  group.position.copy(anchor)
  parent.add(group)

  // Holographic trace carousel: each lit cartridge is one recorded trace
  const axisZ = -0.46
  const radius = 0.62
  const height = 2.02
  addBox(group, [1.50, 0.10, 1.50], [0, 0.05, axisZ], shared.obsidianMat).castShadow = false
  const capGeo = new T.CylinderGeometry(radius + 0.10, radius + 0.15, 0.085, 36)
  const caps = new T.InstancedMesh(capGeo, shared.silverBody, 2)
  caps.userData.dynamic = true
  const dummy = new T.Object3D()
  ;[0.14, height + 0.16].forEach((y, i) => {
    dummy.position.set(0, y, axisZ)
    dummy.rotation.set(i ? Math.PI : 0, 0, 0)
    dummy.updateMatrix()
    caps.setMatrixAt(i, dummy.matrix)
  })
  dummy.rotation.set(0, 0, 0)
  group.add(caps)

  const glassGeo = new T.CylinderGeometry(radius + 0.06, radius + 0.06, height - 0.02, 40, 1, true)
  const mGlass = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false,
    vertexShader: `
      varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      varying vec3 vN; varying vec3 vV;
      void main() { float rim = pow(1. - abs(dot(normalize(vN), normalize(vV))), 2.6); gl_FragColor = vec4(.66, .55, .98, .025 + .62 * rim); }`,
  })
  const glassMesh = new T.Mesh(glassGeo, mGlass)
  glassMesh.position.set(0, height / 2 + 0.15, axisZ)
  glassMesh.renderOrder = 3
  group.add(glassMesh)

  const carousel = new T.Group()
  carousel.userData.dynamic = true
  carousel.position.set(0, 0, axisZ)
  group.add(carousel)
  const RINGS = 4
  const PER_RING = 20
  const count = RINGS * PER_RING
  const binderGeo = new T.BoxGeometry(0.026, 0.27, 0.11)
  const binderMat = new T.MeshBasicMaterial({ color: '#ffffff', toneMapped: false })
  const binders = new T.InstancedMesh(binderGeo, binderMat, count)
  binders.userData.dynamic = true
  const col = new T.Color()
  for (let i = 0; i < count; i++) {
    const ring = Math.floor(i / PER_RING)
    const a = ((i % PER_RING) + ring * 0.5) / PER_RING * Math.PI * 2
    dummy.position.set(Math.sin(a) * (radius - 0.10), 0.46 + ring * 0.48, Math.cos(a) * (radius - 0.10))
    dummy.rotation.set(0, a, 0)
    dummy.updateMatrix()
    binders.setMatrixAt(i, dummy.matrix)
    binders.setColorAt(i, col.set('#191626'))
  }
  binders.instanceMatrix.needsUpdate = true
  carousel.add(binders)
  // Core spindle + the four decks, 1 draw call
  const deckGeo = mergeColoredParts([
    { geometry: new T.CylinderGeometry(0.035, 0.035, height, 12), position: [0, height / 2 + 0.15, 0], color: '#C9B8FF', disposeSource: true },
    ...Array.from({ length: RINGS }, (_, ring): ColoredGeometryPart => ({
      geometry: new T.TorusGeometry(radius - 0.10, 0.009, 6, 60), position: [0, 0.29 + ring * 0.48, 0], rotation: [Math.PI / 2, 0, 0], color: '#8E78E0', disposeSource: true,
    })),
  ])
  const deckMat = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
  const deckMesh = new T.Mesh(deckGeo, deckMat)
  deckMesh.userData.dynamic = true
  carousel.add(deckMesh)

  // Radial laser arm reading one cartridge column, plus the ring that travels with it
  const scannerMat = new T.MeshBasicMaterial({
    color: '#C9B8FF', transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false,
  })
  const scannerGeo = mergeGeometries([
    new T.TorusGeometry(radius + 0.075, 0.011, 6, 64).rotateX(Math.PI / 2),
    new T.BoxGeometry(0.012, 0.012, radius).translate(0, 0, radius / 2),
  ].map(g => (g.index ? g.toNonIndexed() : g)), false)
  const scannerBar = new T.Mesh(scannerGeo, scannerMat)
  scannerBar.position.set(0, 1.15, axisZ)
  scannerBar.userData.dynamic = true
  group.add(scannerBar)

  // Illuminated trace index reading pedestal where Nova stands + 3D Floating Trace Timeline Ring
  addBox(group, [0.58, 0.96, 0.34], [0.05, 0.48, 0.24], shared.obsidianMat).castShadow = false
  addBox(group, [0.60, 0.016, 0.36], [0.05, 0.97, 0.24], shared.silverHighlight).castShadow = false

  const pedHoloGroup = new T.Group()
  pedHoloGroup.position.set(0.05, 1.24, 0.24)
  pedHoloGroup.userData.dynamic = true
  group.add(pedHoloGroup)
  const pedRingGeo = new T.TorusGeometry(0.14, 0.007, 6, 24)
  const pedRingMat = new T.MeshBasicMaterial({ color: '#C084FC', transparent: true, opacity: 0.85 })
  const pedRing = new T.Mesh(pedRingGeo, pedRingMat)
  pedRing.rotation.x = Math.PI / 3
  pedHoloGroup.add(pedRing)
  const pedCoreGeo = new T.OctahedronGeometry(0.055, 0)
  const pedCoreMat = new T.MeshBasicMaterial({ color: '#5CE1E6', wireframe: true })
  const pedCore = new T.Mesh(pedCoreGeo, pedCoreMat)
  pedHoloGroup.add(pedCore)

  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 144
  const ctx = canvas.getContext('2d')!
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  const screenGeo = new T.PlaneGeometry(0.48, 0.26)
  const screenMat = new T.MeshBasicMaterial({ map: tex })
  const screen = new T.Mesh(screenGeo, screenMat)
  screen.position.set(0.05, 1.01, 0.24)
  screen.rotation.x = -Math.PI / 3.2
  group.add(screen)

  // Invisible hit volume for 3D click & hover inspection of the Trace Archive
  const hitGeo = new T.BoxGeometry(1.60, 2.40, 1.60)
  const hitMat = new T.MeshBasicMaterial({ visible: false })
  const hitMesh = new T.Mesh(hitGeo, hitMat)
  hitMesh.position.set(0, 1.20, -0.36)
  hitMesh.name = 'caos-archive-hit'
  group.add(hitMesh)

  let lastSig = ''
  function drawPedestal(traceCount: number | null, novaPresent: boolean) {
    ctx.fillStyle = '#090910'
    ctx.fillRect(0, 0, 256, 144)
    ctx.strokeStyle = novaPresent ? '#A855F7' : '#5CE1E6'
    ctx.lineWidth = 3
    ctx.strokeRect(6, 6, 244, 132)
    ctx.fillStyle = '#D8B4FE'
    ctx.font = '600 15px "JetBrains Mono", monospace'
    ctx.fillText('TRACE ARCHIVE', 18, 34)
    ctx.fillStyle = '#EDEAE5'
    ctx.font = '700 32px "JetBrains Mono", monospace'
    ctx.fillText(traceCount === null ? '—' : `${traceCount} regs`, 18, 82)
    ctx.fillStyle = novaPresent ? '#D8B4FE' : '#5CE1E6'
    ctx.font = '500 14px "JetBrains Mono", monospace'
    ctx.fillText(novaPresent ? 'NOVA READING' : 'IDLE', 18, 118)
    tex.needsUpdate = true
  }
  drawPedestal(null, false)

  return {
    hitMesh,
    update(traceCount: number | null, novaPresent: boolean, elapsed = 0, reducedMotion = false) {
      const sig = `${traceCount}|${novaPresent ? 1 : 0}`
      if (sig !== lastSig) {
        lastSig = sig
        drawPedestal(traceCount, novaPresent)
        for (let i = 0; i < count; i++) {
          binders.setColorAt(i, col.set(i < (traceCount ?? 0) ? ['#6D4FC4', '#5E51C9', '#8348BE', '#3F8FA6'][Math.floor(i / PER_RING)] : '#191626'))
        }
        if (binders.instanceColor) binders.instanceColor.needsUpdate = true
      }
      if (!reducedMotion) {
        const scanPhase = 0.5 + 0.5 * Math.sin(elapsed * 0.95)
        scannerBar.position.y = 0.40 + scanPhase * 1.62
        carousel.rotation.y = elapsed * (novaPresent ? 0.34 : 0.10)
        scannerBar.rotation.y = -elapsed * 0.5
        pedHoloGroup.rotation.y = elapsed * 1.1
        pedCore.rotation.x = elapsed * 0.8
      }
    },
    dispose() {
      binderGeo.dispose()
      binderMat.dispose()
      binders.dispose()
      caps.dispose()
      capGeo.dispose()
      glassGeo.dispose()
      deckGeo.dispose()
      deckMat.dispose()
      scannerGeo.dispose()
      scannerMat.dispose()
      pedRingGeo.dispose()
      pedRingMat.dispose()
      pedCoreGeo.dispose()
      pedCoreMat.dispose()
      hitGeo.dispose()
      hitMat.dispose()
      tex.dispose()
      screenGeo.dispose()
      screenMat.dispose()
      mGlass.dispose()
    },
  }
}

/**
 * Zone #2: Local Room — Ollama servers (`qwen`, `llama`, `echo`) with 3D Levitating Model Cores,
 * Overhead Telemetry Bridge, Cryo Fluid Sight Glasses, and distributed laboratory status lights.
 */
function createLocalRoom(parent: T.Group, anchor: T.Vector3, shared: SharedLabMaterials) {
  const group = new T.Group()
  group.name = 'caos-local-room'
  group.position.copy(anchor)
  parent.add(group)

  // Overhead Brushed-Silver & Optical Telemetry Bridge spanning across the 3 Ollama towers
  addBox(group, [1.82, 0.036, 0.08], [0, 1.66, 0.06], shared.silverBody).castShadow = false
  addBox(group, [1.84, 0.012, 0.09], [0, 1.682, 0.06], shared.silverHighlight).castShadow = false
  for (const bx of [-0.88, 0.88]) {
    addBox(group, [0.036, 1.66, 0.042], [bx, 0.83, 0.06], shared.silverValley).castShadow = false
  }

  // Optical columns and containment rings that tie each tower to its floating core (1 draw call)
  const opticParts: ColoredGeometryPart[] = []
  ;[-0.74, 0, 0.74].forEach((x, k) => {
    const color = ['#5CE1E6', '#A78BFA', '#EBD3BB'][k]
    opticParts.push({ geometry: new T.CylinderGeometry(0.014, 0.014, 0.40, 8), position: [x, 1.38, 0.08], color, disposeSource: true })
    for (const [y, size] of [[1.28, 0.15], [1.44, 0.185], [1.60, 0.15]] as const) {
      opticParts.push({ geometry: new T.TorusGeometry(size, 0.007, 5, 32), position: [x, y, 0.08], rotation: [Math.PI / 2, 0, 0], color, disposeSource: true })
    }
  })
  const opticGeo = mergeColoredParts(opticParts)
  const opticMat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.72, depthWrite: false, toneMapped: false })
  const opticMesh = new T.Mesh(opticGeo, opticMat)
  opticMesh.userData.dynamic = true
  group.add(opticMesh)

  // Compact front-mounted header plaque "SALA LOCAL · OLLAMA" on the low perimeter rail
  const headerCanvas = document.createElement('canvas')
  headerCanvas.width = 512
  headerCanvas.height = 96
  const hctx = headerCanvas.getContext('2d')!
  const headerTex = new T.CanvasTexture(headerCanvas)
  headerTex.colorSpace = T.SRGBColorSpace
  const drawHeader = (online: boolean, needsYou: boolean, simLabel: boolean, namesLabel: string) => {
    hctx.fillStyle = '#090C12'
    hctx.fillRect(0, 0, 512, 96)
    hctx.strokeStyle = needsYou ? '#FFB000' : '#4A5568'
    hctx.lineWidth = 4
    hctx.strokeRect(4, 4, 504, 88)
    hctx.fillStyle = '#EBD3BB'
    hctx.font = '700 28px "JetBrains Mono", monospace'
    hctx.fillText('LOCAL ROOM · OLLAMA', 24, 42)
    hctx.font = '600 20px "JetBrains Mono", monospace'
    if (needsYou) {
      hctx.fillStyle = '#FFB000'
      hctx.fillText(`${namesLabel}  ●  NEEDS YOU${simLabel ? ' · SIM' : ''}`, 24, 76, 464)
    } else if (simLabel) {
      hctx.fillStyle = '#5CE1E6'
      hctx.fillText(`${namesLabel}  ●  SIMULATED`, 24, 76, 464)
    } else if (online) {
      hctx.fillStyle = '#5CE1E6'
      hctx.fillText(`${namesLabel}  ●  ONLINE`, 24, 76, 464)
    } else {
      hctx.fillStyle = '#9CA4B0'
      hctx.fillText(`${namesLabel}  ○  STANDBY`, 24, 76, 464)
    }
    headerTex.needsUpdate = true
  }
  drawHeader(false, false, false, 'QWEN · LLAMA')

  const headerGeo = new T.PlaneGeometry(1.24, 0.22)
  const headerMat = new T.MeshBasicMaterial({ map: headerTex })
  const headerMesh = new T.Mesh(headerGeo, headerMat)
  headerMesh.position.set(0, 0.22, 0.505)
  group.add(headerMesh)

  // Three physical server towers aligned with the baked CC0 computer-system towers
  const defaultNames = ['qwen', 'llama', 'libre'] as const
  const rackX = [-0.74, 0.0, 0.74]
  const rackAccents = ['#5CE1E6', '#A78BFA', '#EBD3BB']
  const defaultModels = ['QWEN 2.5 CODER', 'LLAMA 3.2 LOCAL', 'NO MODEL']
  const labelGeo = new T.PlaneGeometry(0.44, 0.19)
  const labelMats: T.MeshBasicMaterial[] = []
  const rackBoxGeo = new T.BoxGeometry(1, 1, 1)
  const rackBoxMat = new T.MeshBasicMaterial({ color: '#ffffff' })
  const rackInst = new T.InstancedMesh(rackBoxGeo, rackBoxMat, defaultNames.length * 8)
  rackInst.userData.dynamic = true
  rackInst.frustumCulled = false

  // 3D Levitating Holographic Model Cores floating above each Ollama tower (1 InstancedMesh!)
  const coreHoloGeo = new T.OctahedronGeometry(0.11, 1)
  const coreHoloMat = new T.MeshBasicMaterial({
    color: '#ffffff',
    wireframe: true,
    transparent: true,
    opacity: 0.86,
  })
  const coreHoloInst = new T.InstancedMesh(coreHoloGeo, coreHoloMat, defaultNames.length)
  coreHoloInst.userData.dynamic = true
  coreHoloInst.frustumCulled = false
  group.add(coreHoloInst)

  const rackCanvases: Array<{
    defaultName: string
    baseIdx: number
    labelTex: T.CanvasTexture
    lctx: CanvasRenderingContext2D
    accent: string
    defaultModel: string
    lastSig: string
  }> = []

  const dummy = new T.Object3D()
  const tmpCol = new T.Color()

  defaultNames.forEach((defaultName, idx) => {
    const x = rackX[idx]
    const lc = document.createElement('canvas')
    lc.width = 256
    lc.height = 112
    const lctx = lc.getContext('2d')!
    const labelTex = new T.CanvasTexture(lc)
    labelTex.colorSpace = T.SRGBColorSpace
    const labelMat = new T.MeshBasicMaterial({ map: labelTex })
    labelMats.push(labelMat)
    const labelMesh = new T.Mesh(labelGeo, labelMat)
    labelMesh.position.set(x, 0.82, 0.232)
    group.add(labelMesh)

    // Initialize floating 3D holographic core above tower
    dummy.position.set(x, 1.44, 0.08)
    dummy.rotation.set(0, idx * 0.8, 0)
    dummy.scale.set(1, 1, 1)
    dummy.updateMatrix()
    coreHoloInst.setMatrixAt(idx, dummy.matrix)
    coreHoloInst.setColorAt(idx, tmpCol.set(rackAccents[idx]))

    const baseIdx = idx * 8
    // 6 horizontal load bar LEDs per server tower
    for (let b = 0; b < 6; b++) {
      dummy.position.set(x + 0.03, 0.22 + b * 0.082, 0.232)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(0.34, 0.026, 0.014)
      dummy.updateMatrix()
      rackInst.setMatrixAt(baseIdx + b, dummy.matrix)
      rackInst.setColorAt(baseIdx + b, tmpCol.set('#242A36'))
    }
    // Vertical liquid-cooling sight glass on the left edge of each server tower
    dummy.position.set(x - 0.18, 0.43, 0.232)
    dummy.scale.set(0.024, 0.46, 0.016)
    dummy.updateMatrix()
    rackInst.setMatrixAt(baseIdx + 6, dummy.matrix)
    rackInst.setColorAt(baseIdx + 6, tmpCol.set('#2B4C5E'))

    // Top wireless telemetry beacon LED
    dummy.position.set(x, 1.21, 0.11)
    dummy.scale.set(0.16, 0.024, 0.022)
    dummy.updateMatrix()
    rackInst.setMatrixAt(baseIdx + 7, dummy.matrix)
    rackInst.setColorAt(baseIdx + 7, tmpCol.set('#4A5568'))

    rackCanvases.push({
      defaultName,
      baseIdx,
      labelTex,
      lctx,
      accent: rackAccents[idx],
      defaultModel: defaultModels[idx],
      lastSig: '',
    })
  })
  rackInst.instanceMatrix.needsUpdate = true
  if (rackInst.instanceColor) rackInst.instanceColor.needsUpdate = true
  rackInst.computeBoundingSphere()
  group.add(rackInst)
  coreHoloInst.instanceMatrix.needsUpdate = true
  if (coreHoloInst.instanceColor) coreHoloInst.instanceColor.needsUpdate = true

  // Invisible hit volume for 3D click & hover inspection of Sala Local · Ollama
  const hitGeo = new T.BoxGeometry(2.05, 1.78, 1.15)
  const hitMat = new T.MeshBasicMaterial({ visible: false })
  const hitMesh = new T.Mesh(hitGeo, hitMat)
  hitMesh.position.set(0, 0.89, 0.08)
  hitMesh.name = 'caos-local-room-hit'
  group.add(hitMesh)

  // Distributed Lab Status Lights & Data-Core Micro-Screens (1 InstancedMesh for 28 status LEDs across the room!)
  const ledGeo = new T.BoxGeometry(0.08, 0.016, 0.022)
  const ledMat = new T.MeshBasicMaterial({ color: '#ffffff' })
  const statusPoints: Array<[number, number, number, string]> = [
    [8.05 - 0.32, 0.85, -2.10 + 0.32, '#EBD3BB'],
    [8.05 + 0.32, 0.85, -2.10 + 0.32, '#5CE1E6'],
    [8.05 - 0.32, 0.85, -2.10 - 0.32, '#5CE1E6'],
    [8.05 + 0.32, 0.85, -2.10 - 0.32, '#EBD3BB'],
    [8.05, 1.25, -2.10 + 0.25, '#EBD3BB'],
    [8.05, 1.25, -2.10 - 0.25, '#5CE1E6'],
    [6.15 + 0.58, deskTop + 0.095, -2.10 - 0.38, '#5CE1E6'],
    [6.15 + 0.58, deskTop + 0.095, -2.10 + 0.38, '#A78BFA'],
    [8.03 + 0.58, deskTop + 0.095, -2.10 - 0.38, '#6EE7B7'],
    [8.03 + 0.58, deskTop + 0.095, -2.10 + 0.38, '#EBD3BB'],
    [9.91 + 0.58, deskTop + 0.095, -2.10 - 0.38, '#F472B6'],
    [9.91 + 0.58, deskTop + 0.095, -2.10 + 0.38, '#A3E635'],
    [-0.95, 2.75, -6.35, '#5CE1E6'],
    [-0.95, 2.75, -4.75, '#5CE1E6'],
    [-0.95, 2.75, -3.15, '#EBD3BB'],
    [-0.95, 2.75, -1.55, '#5CE1E6'],
    [-0.95, 2.75, -0.05, '#6EE7B7'],
    [-0.95, 2.75, 1.45, '#EBD3BB'],
    [0.55, 0.014, -0.45, '#5CE1E6'],
    [0.55, 0.014, -2.05, '#EBD3BB'],
    [0.55, 0.014, -3.65, '#5CE1E6'],
    [2.35, 0.014, -0.43, '#EBD3BB'],
  ]
  const statusLeds = new T.InstancedMesh(ledGeo, ledMat, statusPoints.length)
  statusPoints.forEach(([px, py, pz, hex], i) => {
    dummy.position.set(px, py, pz)
    dummy.rotation.set(0, 0, 0)
    dummy.scale.set(1, 1, 1)
    dummy.updateMatrix()
    statusLeds.setMatrixAt(i, dummy.matrix)
    statusLeds.setColorAt(i, tmpCol.set(hex))
  })
  statusLeds.instanceMatrix.needsUpdate = true
  if (statusLeds.instanceColor) statusLeds.instanceColor.needsUpdate = true
  group.add(statusLeds)

  let lastHeaderSig = ''

  function drawTowerScreen(
    rack: (typeof rackCanvases)[number],
    displayName: string,
    working: number,
    pending: number,
    online: boolean,
    needsYou: boolean,
    model: string | null | undefined,
  ) {
    const { lctx, labelTex, accent, defaultModel } = rack
    lctx.fillStyle = '#090C12'
    lctx.fillRect(0, 0, 256, 112)
    lctx.strokeStyle = needsYou ? '#FFB000' : '#3B4250'
    lctx.lineWidth = 3
    lctx.strokeRect(3, 3, 250, 106)
    lctx.fillStyle = needsYou ? '#FFB000' : accent
    lctx.fillRect(10, 10, 6, 92)
    lctx.fillStyle = '#EDEAE5'
    lctx.font = '700 24px "JetBrains Mono", monospace'
    lctx.fillText(displayName.toUpperCase(), 26, 36, 112)
    lctx.fillStyle = needsYou ? '#FFB000' : online ? '#6EE7B7' : '#8C94A0'
    lctx.font = '600 14px "JetBrains Mono", monospace'
    lctx.fillText(needsYou ? '! NEEDS YOU' : online ? '● ONLINE' : '○ STANDBY', 142, 34, 104)
    lctx.fillStyle = '#EBD3BB'
    lctx.font = '500 14px "JetBrains Mono", monospace'
    lctx.fillText((model || defaultModel).toUpperCase().slice(0, 22), 26, 62, 216)
    lctx.fillStyle = needsYou ? '#FFE066' : '#9FB8C8'
    lctx.font = '500 15px "JetBrains Mono", monospace'
    lctx.fillText(
      needsYou ? `RUNNING ${working} · REVIEW` : `RUNNING ${working} · QUEUED ${pending}`,
      26,
      90,
      216,
    )
    labelTex.needsUpdate = true
  }

  return {
    hitMesh,
    update(servers: LocalServerState[], elapsed: number, reducedMotion: boolean, simVista: CameraPreset | null) {
      const simActive = simVista !== null && simVista !== 'live'
      const simLocal = simActive || servers.some(s => Boolean(s.simulated))
      const anyOnline = servers.some(s => s.online) || simActive
      const anyNeeds = servers.some(s => Boolean(s.needsYou))
      const namesLabel = servers.slice(0, 3).map(s => s.name.toUpperCase()).join(' · ') || 'QWEN · LLAMA'
      const headerSig = `${anyOnline ? 1 : 0}|${anyNeeds ? 1 : 0}|${simLocal ? 1 : 0}|${namesLabel}`
      if (headerSig !== lastHeaderSig) {
        lastHeaderSig = headerSig
        drawHeader(anyOnline, anyNeeds, simLocal, namesLabel)
      }
      rackCanvases.forEach((rack, rIdx) => {
        const st = servers[rIdx]
        const displayName = st?.name ?? rack.defaultName
        const needsYou = Boolean(st?.needsYou)
        const working = simActive && !st?.simulated ? (rIdx === 0 ? 2 : 1) : st?.working ?? 0
        const pending = simActive && !st?.simulated ? (rIdx === 2 ? 2 : 1) : st?.pending ?? 0
        const online = simActive ? true : st?.online ?? false
        const sig = `${displayName}|${working}|${pending}|${online ? 1 : 0}|${needsYou ? 1 : 0}|${st?.statusLabel ?? ''}|${st?.model ?? ''}`
        if (sig !== rack.lastSig) {
          rack.lastSig = sig
          drawTowerScreen(rack, displayName, working, pending, online, needsYou, st?.model)
        }
        const loadLevel = needsYou
          ? Math.max(4, Math.min(6, 3 + working))
          : working > 0
            ? Math.min(6, 3 + working)
            : pending > 0
              ? 3
              : online
                ? 2
                : 0
        const activeHex = needsYou ? '#FFB000' : rack.accent

        // Update 3D floating holographic model core above each Ollama tower
        const spinSpeed = working > 0 ? 1.8 : online ? 0.85 : 0.25
        dummy.position.set(
          rackX[rIdx],
          1.44 + (reducedMotion ? 0 : Math.sin(elapsed * 2.4 + rIdx) * 0.025),
          0.08,
        )
        dummy.rotation.set(
          reducedMotion ? 0.2 : elapsed * spinSpeed * 0.6 + rIdx,
          reducedMotion ? rIdx * 0.8 : elapsed * spinSpeed + rIdx,
          0,
        )
        const coreScale = online || needsYou ? (working > 0 ? 1.15 : 0.95) : 0.55
        dummy.scale.set(coreScale, coreScale, coreScale)
        dummy.updateMatrix()
        coreHoloInst.setMatrixAt(rIdx, dummy.matrix)
        coreHoloInst.setColorAt(rIdx, tmpCol.set(needsYou ? '#FFB000' : online ? rack.accent : '#384152'))

        if (needsYou) {
          const beaconPulse = reducedMotion ? 0.92 : 0.62 + 0.38 * Math.sin(elapsed * 6.0 + rIdx)
          rackInst.setColorAt(rack.baseIdx + 7, tmpCol.set('#FFB000').multiplyScalar(beaconPulse))
        } else {
          rackInst.setColorAt(rack.baseIdx + 7, tmpCol.set(working > 0 ? rack.accent : online ? '#6EE7B7' : '#3E4552'))
        }
        const cryoPulse = reducedMotion ? 0.9 : 0.72 + 0.28 * Math.sin(elapsed * 3.4 + rIdx * 1.2)
        rackInst.setColorAt(
          rack.baseIdx + 6,
          tmpCol.set(needsYou ? '#FFB000' : online ? rack.accent : '#223340').multiplyScalar(online ? cryoPulse : 1),
        )

        for (let bIdx = 0; bIdx < 6; bIdx++) {
          if (bIdx < loadLevel) {
            const pulse = reducedMotion
              ? 0.92
              : needsYou
                ? 0.66 + 0.34 * Math.sin(elapsed * 6.0 + rIdx * 1.1 + bIdx * 0.5)
                : working > 0
                  ? 0.68 + 0.32 * Math.sin(elapsed * 5.0 + rIdx * 1.4 + bIdx * 0.7)
                  : 0.72 + 0.16 * Math.sin(elapsed * 1.8 + rIdx)
            tmpCol.set(activeHex).multiplyScalar(pulse)
            rackInst.setColorAt(rack.baseIdx + bIdx, tmpCol)
          } else {
            rackInst.setColorAt(rack.baseIdx + bIdx, tmpCol.set('#181D26'))
          }
        }
      })
      if (rackInst.instanceColor) rackInst.instanceColor.needsUpdate = true
      coreHoloInst.instanceMatrix.needsUpdate = true
      if (coreHoloInst.instanceColor) coreHoloInst.instanceColor.needsUpdate = true
    },
    dispose() {
      opticGeo.dispose()
      opticMat.dispose()
      headerTex.dispose()
      headerGeo.dispose()
      headerMat.dispose()
      labelGeo.dispose()
      labelMats.forEach(m => m.dispose())
      rackBoxGeo.dispose()
      rackBoxMat.dispose()
      rackInst.dispose()
      coreHoloGeo.dispose()
      coreHoloMat.dispose()
      coreHoloInst.dispose()
      hitGeo.dispose()
      hitMat.dispose()
      ledGeo.dispose()
      ledMat.dispose()
      statusLeds.dispose()
      for (const r of rackCanvases) r.labelTex.dispose()
    },
  }
}

/**
 * Subtle rising coffee steam wisps on the Balcony coffee table.
 */
function createBalconySteam(parent: T.Group, tablePos: T.Vector3, glowMap: T.Texture) {
  const sprites: Array<{ sp: T.Sprite; mat: T.SpriteMaterial; baseX: number; baseZ: number; phase: number }> = []
  const mugCoords: Array<[number, number]> = [
    [tablePos.x + 0.12, tablePos.z + 0.06],
    [tablePos.x + 0.02, tablePos.z + 0.18],
  ]
  for (let m = 0; m < mugCoords.length; m++) {
    for (let i = 0; i < 2; i++) {
      const mat = new T.SpriteMaterial({
        map: glowMap,
        color: '#E6ECEF',
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      })
      const sp = new T.Sprite(mat)
      sp.scale.set(0.11, 0.16, 1)
      parent.add(sp)
      sprites.push({ sp, mat, baseX: mugCoords[m][0], baseZ: mugCoords[m][1], phase: m * 0.5 + i * 0.5 })
    }
  }
  return {
    update(elapsed: number, reducedMotion: boolean) {
      for (const item of sprites) {
        const t = reducedMotion ? 0.45 : (elapsed * 0.38 + item.phase) % 1
        item.sp.position.set(
          item.baseX + Math.sin(t * Math.PI * 2 + item.phase) * 0.018,
          tablePos.y + 0.11 + t * 0.22,
          item.baseZ,
        )
        const s = 0.08 + t * 0.12
        item.sp.scale.set(s, s * 1.4, 1)
        item.mat.opacity = Math.sin(t * Math.PI) * 0.20
      }
    },
    dispose() {
      for (const s of sprites) s.mat.dispose()
    },
  }
}

interface ScreenCanvasEntry {
  queue: Queue
  display: Display
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  texture: T.CanvasTexture
  lastDraw: number
  lastPose: Pose | ''
}

function createLivingDisplays(displays: Record<Queue, Display>) {
  // High-density 384x224 workstation screens (fine detail visible on zoom!) + staggered updates
  const entries: ScreenCanvasEntry[] = queues.map(queue => {
    const display = displays[queue]
    const canvas = document.createElement('canvas')
    canvas.width = 384
    canvas.height = 224
    const ctx = canvas.getContext('2d')!
    const texture = new T.CanvasTexture(canvas)
    texture.colorSpace = T.SRGBColorSpace
    texture.anisotropy = 4
    if (display.panelMaterial) {
      display.panelMaterial.map = texture
      display.panelMaterial.emissiveMap = texture
      display.panelMaterial.color.set('#ffffff')
      display.panelMaterial.needsUpdate = true
    }
    return { queue, display, canvas, ctx, texture, lastDraw: -999, lastPose: '' }
  })

  const codeBlocks: Array<[string, string, string]> = [
    ['01', 'def verify_gate(run_id: int) -> GateResult:', '#5CE1E6'],
    ['02', '  mut = mutation.check_all(total=26)', '#DCD8D2'],
    ['03', '  assert mut.caught == 26, "gate_strict"', '#EBD3BB'],
    ['04', '  ci95 = router.wilson_lower(ok, total)', '#A78BFA'],
    ['05', '  if ci95 >= 0.94 and diff.is_clean():', '#5CE1E6'],
    ['06', '    board.transition(run_id, "to_review")', '#6EE7B7'],
    ['07', '    sse.publish("/api/events", seq=seq+1)', '#DCD8D2'],
    ['08', '  return GateResult(ok=True, tests=494)', '#EBD3BB'],
    ['09', '$ pytest -q -> 494 passed in 11.4s', '#6EE7B7'],
    ['10', '$ vitest run -> 94 passed (0 errors)', '#5CE1E6'],
    ['11', '$ git status -> worktree verified clean', '#DCD8D2'],
    ['12', 'trace.commit(agent=queue, status="ok")', '#EBD3BB'],
  ]

  function drawScreen(
    entry: ScreenCanvasEntry,
    pose: Pose,
    elapsed: number,
    reducedMotion: boolean,
    posesByQueue: Record<Queue, Pose>,
  ) {
    const { ctx, canvas, queue, texture } = entry
    const w = canvas.width
    const h = canvas.height
    const active = pose !== 'absent' && pose !== 'sleep'
    const attention = pose === 'attention'
    const accent = cast[queue].accent

    ctx.fillStyle = attention ? '#140E03' : active ? '#080A0E' : '#050608'
    ctx.fillRect(0, 0, w, h)

    if (!active) {
      ctx.strokeStyle = '#22242C'
      ctx.lineWidth = 2
      ctx.strokeRect(5, 5, w - 10, h - 10)
      ctx.fillStyle = '#484B54'
      ctx.font = '400 54px "UnifrakturMaguntia", serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('C', w / 2, h / 2 + 2)
      texture.needsUpdate = true
      return
    }

    // Subtle C monogram watermark
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '400 88px "UnifrakturMaguntia", serif'
    ctx.fillStyle = attention ? 'rgba(255, 176, 0, 0.16)' : 'rgba(220, 216, 210, 0.08)'
    ctx.fillText('C', w * 0.84, h * 0.62)
    ctx.restore()

    // Top bar: C monogram + station identity + live status pill
    ctx.fillStyle = '#10131A'
    ctx.fillRect(0, 0, w, 34)
    ctx.fillStyle = attention ? '#FFB000' : '#E2DFDA'
    ctx.font = '400 24px "UnifrakturMaguntia", serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('C', 10, 26)

    ctx.fillStyle = attention ? '#FFE066' : '#EDEAE5'
    ctx.font = '700 12px "JetBrains Mono", monospace'
    ctx.fillText(
      attention
        ? `${cast[queue].name.toUpperCase()} · NEEDS YOU`
        : `${cast[queue].name.toUpperCase()} · ${queue.toUpperCase()} · ${pose === 'research' ? 'TRACES' : 'TERMINAL'}`,
      34,
      22,
    )

    ctx.fillStyle = attention ? '#FFB000' : accent
    ctx.fillRect(0, 33, w, 2)

    // Left Pane (0..222): Advancing Terminal & Code Lines
    ctx.strokeStyle = '#242832'
    ctx.lineWidth = 1
    ctx.strokeRect(8, 42, 212, h - 50)
    const offsetIdx = queues.indexOf(queue)
    const stepShift = reducedMotion ? 0 : Math.floor(elapsed * 2.2)
    ctx.font = '500 10.5px "JetBrains Mono", monospace'
    for (let row = 0; row < 10; row++) {
      const [ln, code, col] = codeBlocks[(row + offsetIdx + stepShift) % codeBlocks.length]
      const y = 58 + row * 16
      ctx.fillStyle = '#586070'
      ctx.fillText(ln, 13, y)
      ctx.fillStyle = attention && row === 4 ? '#FFB000' : row % 3 === 0 ? accent : col
      ctx.fillText(code.slice(0, 27), 32, y)
    }

    // Top-Right Pane (226..376, 42..126): Real-time Telemetry Waveform & Load Bars
    ctx.strokeStyle = '#242832'
    ctx.strokeRect(226, 42, 150, 84)
    ctx.fillStyle = '#9EA4B0'
    ctx.font = '600 9.5px "JetBrains Mono", monospace'
    ctx.fillText('TELEMETRY · STATE', 233, 55)
    ctx.strokeStyle = attention ? '#FFB000' : '#5CE1E6'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    const phaseT = reducedMotion ? 0.8 : elapsed * 3.0 + offsetIdx
    for (let px = 0; px <= 134; px += 5) {
      const py = 82 + Math.sin(px * 0.11 + phaseT) * 11 + Math.cos(px * 0.23 - phaseT) * 5
      if (px === 0) ctx.moveTo(233 + px, py)
      else ctx.lineTo(233 + px, py)
    }
    ctx.stroke()
    // Mini load bars per active agent
    queues.slice(0, 6).forEach((q, qi) => {
      const qActive = posesByQueue[q] === 'working' || posesByQueue[q] === 'research'
      const bx = 234 + qi * 22
      const bh = qActive ? 16 : 6
      ctx.fillStyle = posesByQueue[q] === 'attention' ? '#FFB000' : qActive ? cast[q].accent : '#2A2E38'
      ctx.fillRect(bx, 118 - bh, 14, bh)
    })

    // Bottom-Right Pane (226..376, 132..h-8): Models & Traces Delegation Mini-Graph
    ctx.strokeStyle = '#242832'
    ctx.strokeRect(226, 132, 150, h - 140)
    ctx.fillStyle = '#EBD3BB'
    ctx.font = '600 9.5px "JetBrains Mono", monospace'
    ctx.fillText('DELEGATION · TRACES', 233, 145)
    const nodes: Array<[number, number, string, string]> = [
      [252, 168, 'YOU', '#EDEAE5'],
      [301, 162, 'KIRA', '#5CE1E6'],
      [350, 168, 'LÍA', '#6EE7B7'],
      [274, 198, 'NOVA', '#A78BFA'],
      [332, 198, 'LOCAL', '#EBD3BB'],
    ]
    ctx.strokeStyle = 'rgba(235, 211, 187, 0.45)'
    ctx.lineWidth = 1.2
    for (const [a, b] of [
      [0, 1],
      [1, 2],
      [1, 3],
      [3, 4],
    ]) {
      ctx.beginPath()
      ctx.moveTo(nodes[a][0], nodes[a][1])
      ctx.lineTo(nodes[b][0], nodes[b][1])
      ctx.stroke()
    }
    for (const [nx, ny, lbl, ncol] of nodes) {
      ctx.fillStyle = ncol
      ctx.beginPath()
      ctx.arc(nx, ny, 4, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#C8CCD4'
      ctx.font = '600 8px "JetBrains Mono", monospace'
      ctx.fillText(lbl, nx - 10, ny + 12)
    }

    texture.needsUpdate = true
  }

  let disposed = false
  if (typeof document !== 'undefined' && document.fonts) {
    void Promise.all([
      document.fonts.load('400 24px "UnifrakturMaguntia"', 'C'),
      document.fonts.load('500 12px "JetBrains Mono"', '0123456789'),
    ]).then(() => {
      if (disposed) return
      for (const entry of entries) entry.lastDraw = -999
    })
  }

  const baseColor = new T.Color()
  return {
    update(
      elapsed: number,
      posesByQueue: Record<Queue, Pose>,
      phase: DayPhase,
      reducedMotion: boolean,
      intervalSec: number,
    ) {
      const day = phase === 'día'
      let uploadsThisFrame = 0
      for (const [idx, entry] of entries.entries()) {
        const pose = posesByQueue[entry.queue]
        const poseChanged = entry.lastPose !== pose
        const dueScroll =
          !reducedMotion &&
          (pose === 'working' || pose === 'research') &&
          elapsed - entry.lastDraw >= intervalSec + idx * 0.03
        if (poseChanged || (dueScroll && uploadsThisFrame < 2)) {
          entry.lastPose = pose
          entry.lastDraw = elapsed
          drawScreen(entry, pose, elapsed, reducedMotion, posesByQueue)
          uploadsThisFrame++
        }
        if (entry.display.setLedColor || entry.display.ledMaterial) {
          const active = pose !== 'absent' && pose !== 'sleep'
          const attention = pose === 'attention'
          if (attention) {
            const pulse = reducedMotion ? 0.9 : 0.58 + 0.42 * Math.sin(elapsed * 6.0 + idx)
            baseColor.set('#FFB000').multiplyScalar(pulse)
          } else if (active) {
            const pulse = reducedMotion ? 0.78 : 0.65 + 0.32 * Math.sin(elapsed * 2.4 + idx * 0.9)
            baseColor.set(cast[entry.queue].accent).multiplyScalar((day ? 0.72 : 1.0) * pulse)
          } else {
            baseColor.set('#2C303A')
          }
          if (entry.display.setLedColor) entry.display.setLedColor(baseColor)
          else if (entry.display.ledMaterial) entry.display.ledMaterial.color.copy(baseColor)
        }
      }
    },
    dispose() {
      disposed = true
      for (const entry of entries) entry.texture.dispose()
    },
  }
}

/**
 * Checkpoint 1b Signature Pieces & Luminous Floor Channels:
 * (1) Luminous floor channels linking Console, Racks, Local Room, Compute Core, Analysis Table, Mutation & Curved Data Wall.
 * (2) Compute Core / Supercomputer Tower at (-2.35, 0, -4.15) with live cryogenic core & tensor load bars.
 * (3) Holographic Analysis Table with Scanner at (-3.15, 0, -2.05) projecting 3D holographic data when researching.
 * (4) Curved Data-Visualisation Wall Room at (4.85, 0, -2.25) with 3 panoramic screens:
 *     - Advancing terminal/code lines
 *     - Models & traces delegation network ("who delegates to whom")
 *     - Real-time telemetry charts reacting to real harness state
 */
function createCheckpoint1bInstallations(parent: T.Group, shared: SharedLabMaterials) {
  const group = new T.Group()
  group.name = 'caos-checkpoint1b-installations'
  parent.add(group)

  const geometries: T.BufferGeometry[] = []
  const materials: T.Material[] = []
  const trackGeo = <G extends T.BufferGeometry>(g: G): G => {
    geometries.push(g)
    return g
  }
  const trackMat = <M extends T.Material>(m: M): M => {
    materials.push(m)
    return m
  }

  // 1. Luminous Floor Channels linking all zones across the polished dark floor + Synchronized Cryo Photon Pulses
  const channelGeo = trackGeo(new T.BoxGeometry(1, 1, 1))
  const channelMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.74,
    }),
  )
  const channelRuns: Array<[[number, number, number], [number, number, number], boolean]> = [
    // Corridor A: Console -> Analysis Table -> Compute Core -> North Racks
    [[0.036, 0.004, 3.65], [-2.75, 0.011, -2.55], true],
    // Corridor B: Compute Core (-2.35, -4.35) <-> GPU Racks (-5.96, -4.45)
    [[3.35, 0.004, 0.036], [-4.15, 0.011, -4.45], false],
    // Corridor C: West Technical Spine (Racks -> West Benches -> Local Room -> Mutation Chamber)
    [[0.038, 0.004, 8.10], [-7.75, 0.011, -0.25], false],
    // Corridor D: Local Room <-> Central Console South Spine
    [[4.05, 0.004, 0.034], [-5.60, 0.011, 1.35], true],
    // Corridor E: Central Console <-> Zone 1 Orchestration, Tactical Meeting Table & Curved Video Wall
    [[2.85, 0.004, 0.036], [3.70, 0.011, -1.25], true],
    [[0.036, 0.004, 2.90], [5.35, 0.011, -0.55], false],
    // Corridor F: Zone 1 Orchestration -> East Balcony Sliding Glass Door
    [[3.15, 0.004, 0.034], [7.45, 0.011, -1.18], true],
  ]
  const channelInst = new T.InstancedMesh(channelGeo, channelMat, channelRuns.length)
  channelInst.frustumCulled = false
  channelInst.userData.dynamic = true
  const chDummy = new T.Object3D()
  const chCol = new T.Color()
  channelRuns.forEach(([size, pos, isChamp], i) => {
    chDummy.position.set(...pos)
    chDummy.scale.set(...size)
    chDummy.updateMatrix()
    channelInst.setMatrixAt(i, chDummy.matrix)
    channelInst.setColorAt(i, chCol.set(isChamp ? '#EBD3BB' : '#5CE1E6'))
  })
  channelInst.instanceMatrix.needsUpdate = true
  if (channelInst.instanceColor) channelInst.instanceColor.needsUpdate = true
  group.add(channelInst)

  // Synchronized Cryo/Photon Pulses traveling along all 7 floor channels (1 InstancedMesh of 14 pulses!)
  const pulseCount = channelRuns.length * 2
  const channelPulseMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.95,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  const channelPulseInst = new T.InstancedMesh(channelGeo, channelPulseMat, pulseCount)
  channelPulseInst.frustumCulled = false
  channelPulseInst.userData.dynamic = true
  for (let i = 0; i < pulseCount; i++) {
    const [, pos, isChamp] = channelRuns[Math.floor(i / 2)]
    chDummy.position.set(pos[0], 0.016, pos[2])
    chDummy.scale.set(0.08, 0.008, 0.08)
    chDummy.updateMatrix()
    channelPulseInst.setMatrixAt(i, chDummy.matrix)
    channelPulseInst.setColorAt(i, chCol.set(isChamp ? '#FFF4E4' : '#8CF4FF'))
  }
  channelPulseInst.instanceMatrix.needsUpdate = true
  if (channelPulseInst.instanceColor) channelPulseInst.instanceColor.needsUpdate = true
  group.add(channelPulseInst)

  // Zone 1 · Tactical Meeting 3D Orchestration Hologram at (4.55, 0.77, 0.88)
  const tacGroup = new T.Group()
  tacGroup.position.set(4.55, 0.772, 0.88)
  tacGroup.userData.dynamic = true
  group.add(tacGroup)

  const meetRing = new T.Mesh(
    trackGeo(new T.RingGeometry(0.28, 0.35, 36)),
    trackMat(
      new T.MeshBasicMaterial({
        color: '#EBD3BB',
        transparent: true,
        opacity: 0.78,
        side: T.DoubleSide,
      }),
    ),
  )
  meetRing.rotation.x = -Math.PI / 2
  tacGroup.add(meetRing)

  const tacInnerRing = new T.Mesh(
    trackGeo(new T.RingGeometry(0.14, 0.17, 28)),
    trackMat(
      new T.MeshBasicMaterial({
        color: '#5CE1E6',
        transparent: true,
        opacity: 0.72,
        side: T.DoubleSide,
      }),
    ),
  )
  tacInnerRing.rotation.x = -Math.PI / 2
  tacInnerRing.position.y = 0.004
  tacGroup.add(tacInnerRing)

  const tacCone = new T.Mesh(
    trackGeo(new T.CylinderGeometry(0.32, 0.15, 0.42, 24, 1, true)),
    trackMat(
      new T.MeshBasicMaterial({
        color: '#EBD3BB',
        transparent: true,
        opacity: 0.15,
        blending: T.AdditiveBlending,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    ),
  )
  tacCone.position.y = 0.21
  tacGroup.add(tacCone)

  const tacPrism = new T.Mesh(
    trackGeo(new T.OctahedronGeometry(0.11, 0)),
    trackMat(
      new T.MeshBasicMaterial({
        color: '#5CE1E6',
        wireframe: true,
        transparent: true,
        opacity: 0.88,
      }),
    ),
  )
  tacPrism.position.y = 0.28
  tacGroup.add(tacPrism)

  const tacOrbit = new T.Mesh(
    trackGeo(new T.TorusGeometry(0.22, 0.006, 6, 28)),
    trackMat(
      new T.MeshBasicMaterial({
        color: '#EBD3BB',
        transparent: true,
        opacity: 0.82,
      }),
    ),
  )
  tacOrbit.position.y = 0.28
  tacOrbit.rotation.x = Math.PI / 2.4
  tacGroup.add(tacOrbit)

  // 2. Compute Core / Supercomputer Cryo-Tensor Reactor Tower at (-2.35, 0, -4.35)
  const scX = -2.35
  const scZ = -4.35
  const cryoCoreMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#5CE1E6',
      transparent: true,
      opacity: 0.52,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  const cryoCore = new T.Mesh(trackGeo(new T.CylinderGeometry(0.24, 0.24, 2.38, 24)), cryoCoreMat)
  cryoCore.position.set(scX, 1.35, scZ)
  group.add(cryoCore)

  // Helical Photon Plasma Column inside the Supercomputer Reactor (1 merged TubeGeometry!)
  const scHelixGeos: T.BufferGeometry[] = []
  for (const shift of [0, Math.PI]) {
    const pts: T.Vector3[] = []
    for (let s = 0; s <= 28; s++) {
      const f = s / 28
      const a = f * Math.PI * 5 + shift
      pts.push(new T.Vector3(0.14 * Math.cos(a), 0.24 + f * 2.20, 0.14 * Math.sin(a)))
    }
    scHelixGeos.push(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 36, 0.010, 6, false))
  }
  const scMergedHelixGeo = trackGeo(mergeGeometries(scHelixGeos, false))
  scHelixGeos.forEach(g => g.dispose())
  const scHelixMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#EBD3BB',
      transparent: true,
      opacity: 0.78,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  const scHelixMesh = new T.Mesh(scMergedHelixGeo, scHelixMat)
  scHelixMesh.position.set(scX, 0, scZ)
  scHelixMesh.userData.dynamic = true
  group.add(scHelixMesh)

  // 5 Counter-Rotating Optical Containment Rings around the Cryo Core (1 InstancedMesh!)
  const scRingGeo = trackGeo(new T.TorusGeometry(0.32, 0.012, 8, 28))
  const scRingMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.86,
    }),
  )
  const scRingsInst = new T.InstancedMesh(scRingGeo, scRingMat, 5)
  scRingsInst.userData.dynamic = true
  const scDummy = new T.Object3D()
  for (let r = 0; r < 5; r++) {
    scDummy.position.set(scX, 0.52 + r * 0.42, scZ)
    scDummy.rotation.set(Math.PI / 2, 0, 0)
    scDummy.scale.set(1, 1, 1)
    scDummy.updateMatrix()
    scRingsInst.setMatrixAt(r, scDummy.matrix)
    scRingsInst.setColorAt(r, chCol.set(r % 2 === 0 ? '#5CE1E6' : '#EBD3BB'))
  }
  scRingsInst.instanceMatrix.needsUpdate = true
  if (scRingsInst.instanceColor) scRingsInst.instanceColor.needsUpdate = true
  group.add(scRingsInst)

  // Plasma coil around the tower + three collectors that tie the north racks to its crown (1 draw call each)
  const coilParts: T.BufferGeometry[] = []
  for (const shift of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
    const pts: T.Vector3[] = []
    for (let k = 0; k <= 40; k++) {
      const f = k / 40
      const a = f * Math.PI * 3.2 + shift
      const rad = 0.80 - 0.10 * Math.sin(f * Math.PI)
      pts.push(new T.Vector3(rad * Math.cos(a), 0.42 + f * 2.06, rad * Math.sin(a)))
    }
    coilParts.push(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 90, 0.016, 6, false))
  }
  const plasmaMat = trackMat(new T.ShaderMaterial({
    uniforms: { clock: { value: 0 } },
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `
      uniform float clock; varying vec2 vUv;
      void main() {
        float flow = pow(max(0., cos((vUv.x * 3. - clock * .22) * 6.2832)), 8.);
        gl_FragColor = vec4(mix(vec3(.10, .62, .74), vec3(.80, .98, 1.), flow), .34 + .62 * flow);
      }`,
  }))
  const coilMesh = new T.Mesh(trackGeo(mergeGeometries(coilParts, false)), plasmaMat)
  coilParts.forEach(g => g.dispose())
  coilMesh.position.set(scX, 0, scZ)
  coilMesh.userData.dynamic = true
  group.add(coilMesh)
  const collectorParts = [-7.2, -5.96, -4.72].map((x, k) => new T.TubeGeometry(new T.CubicBezierCurve3(
    new T.Vector3(x, 2.72, -5.0),
    new T.Vector3(x + 0.35, 3.40 - k * 0.12, -4.95),
    new T.Vector3(scX - 1.3, 3.42 - k * 0.12, scZ - 0.15),
    new T.Vector3(scX - 0.12 + k * 0.06, 2.78, scZ - 0.10),
  ), 54, 0.026, 8, false))
  const collectorMesh = new T.Mesh(trackGeo(mergeGeometries(collectorParts, false)), plasmaMat)
  collectorParts.forEach(g => g.dispose())
  collectorMesh.userData.dynamic = true
  group.add(collectorMesh)

  // 24 instanced tensor-compute LEDs around the 4 radial monoliths of the Supercomputer Tower
  const scLedGeo = trackGeo(new T.BoxGeometry(0.16, 0.022, 0.024))
  const scLedMat = trackMat(new T.MeshBasicMaterial({ color: '#ffffff' }))
  const scLeds = new T.InstancedMesh(scLedGeo, scLedMat, 24)
  let scIdx = 0
  for (const deg of [45, 135, 225, 315]) {
    const a = (deg * Math.PI) / 180
    for (let k = 0; k < 6; k++) {
      scDummy.position.set(scX + 0.72 * Math.cos(a), 0.48 + k * 0.34, scZ + 0.72 * Math.sin(a))
      scDummy.rotation.set(0, -a + Math.PI / 2, 0)
      scDummy.scale.set(1, 1, 1)
      scDummy.updateMatrix()
      scLeds.setMatrixAt(scIdx++, scDummy.matrix)
    }
  }
  scLeds.instanceMatrix.needsUpdate = true
  group.add(scLeds)

  // High-Density Front Telemetry Plaque on the Compute Core Tower (512x144)
  const scCanvas = document.createElement('canvas')
  scCanvas.width = 512
  scCanvas.height = 144
  const scCtx = scCanvas.getContext('2d')!
  const scTex = new T.CanvasTexture(scCanvas)
  scTex.colorSpace = T.SRGBColorSpace
  const scPlaque = new T.Mesh(
    trackGeo(new T.PlaneGeometry(0.88, 0.25)),
    trackMat(new T.MeshBasicMaterial({ map: scTex })),
  )
  scPlaque.position.set(scX, 1.28, scZ + 1.02)
  group.add(scPlaque)

  // Invisible hit volume for 3D click & hover inspection of the Supercomputer
  const scHitMesh = new T.Mesh(
    trackGeo(new T.BoxGeometry(1.65, 2.60, 1.65)),
    trackMat(new T.MeshBasicMaterial({ visible: false })),
  )
  scHitMesh.position.set(scX, 1.30, scZ)
  scHitMesh.name = 'caos-supercomputer-hit'
  group.add(scHitMesh)

  function drawSupercomputerPlaque(runningCount: number | null, pendingCount: number | null) {
    scCtx.fillStyle = '#080A10'
    scCtx.fillRect(0, 0, 512, 144)
    scCtx.strokeStyle = '#5CE1E6'
    scCtx.lineWidth = 3
    scCtx.strokeRect(4, 4, 504, 136)
    scCtx.fillStyle = '#EBD3BB'
    scCtx.fillRect(14, 14, 6, 116)
    scCtx.fillStyle = '#EDEAE5'
    scCtx.font = '700 22px "JetBrains Mono", monospace'
    scCtx.fillText('REACTOR · RUN QUEUE', 32, 40)
    scCtx.fillStyle = '#5CE1E6'
    scCtx.font = '700 46px "JetBrains Mono", monospace'
    scCtx.fillText(`${runningCount ?? '—'}`, 32, 96)
    scCtx.fillText(`${pendingCount ?? '—'}`, 260, 96)
    scCtx.fillStyle = '#B8C4D0'
    scCtx.font = '600 17px "JetBrains Mono", monospace'
    scCtx.fillText('RUNNING', 32, 124)
    scCtx.fillText('QUEUED', 260, 124)
    scTex.needsUpdate = true
  }
  drawSupercomputerPlaque(null, null)

  // 3. Multi-Layer 3D Holographic Analysis Table with Constellation & Laser Scan Plane at (-3.55, 0, -2.15)
  const atX = -3.55
  const atZ = -2.15
  const holoGroup = new T.Group()
  holoGroup.userData.dynamic = true
  holoGroup.position.set(atX, 0.88, atZ)
  holoGroup.scale.setScalar(1.35)
  group.add(holoGroup)

  const holoConeMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#5CE1E6',
      transparent: true,
      opacity: 0.17,
      blending: T.AdditiveBlending,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  )
  const holoCone = new T.Mesh(trackGeo(new T.CylinderGeometry(0.44, 0.22, 0.58, 24, 1, true)), holoConeMat)
  holoCone.position.y = 0.29
  holoGroup.add(holoCone)

  const holoCoreMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#EBD3BB',
      wireframe: true,
      transparent: true,
      opacity: 0.88,
    }),
  )
  const holoCore = new T.Mesh(trackGeo(new T.IcosahedronGeometry(0.16, 1)), holoCoreMat)
  holoCore.position.y = 0.36
  holoGroup.add(holoCore)

  // 12 Orbiting Satellite Nodes + 3D Synaptic Graph Lines inside the Holographic Analysis Projection
  const satCoords: Array<[number, number, number]> = []
  const satCount = 12
  for (let i = 0; i < satCount; i++) {
    const a = (i / satCount) * Math.PI * 2
    const r = i % 2 === 0 ? 0.28 : 0.21
    const y = 0.24 + ((i * 3) % 5) * 0.065
    satCoords.push([r * Math.cos(a), y, r * Math.sin(a)])
  }
  const satGeo = trackGeo(new T.OctahedronGeometry(0.024, 0))
  const satMat = trackMat(new T.MeshBasicMaterial({ color: '#ffffff' }))
  const satInst = new T.InstancedMesh(satGeo, satMat, satCount)
  const satDummy = new T.Object3D()
  const graphVerts: number[] = []
  satCoords.forEach(([sx, sy, sz], i) => {
    satDummy.position.set(sx, sy, sz)
    satDummy.updateMatrix()
    satInst.setMatrixAt(i, satDummy.matrix)
    satInst.setColorAt(i, chCol.set(i % 3 === 0 ? '#EBD3BB' : i % 2 === 0 ? '#5CE1E6' : '#A78BFA'))
    // Radial link to center core (0, 0.36, 0) + link to next satellite
    graphVerts.push(0, 0.36, 0, sx, sy, sz)
    const [nx, ny, nz] = satCoords[(i + 1) % satCount]
    graphVerts.push(sx, sy, sz, nx, ny, nz)
  })
  satInst.instanceMatrix.needsUpdate = true
  if (satInst.instanceColor) satInst.instanceColor.needsUpdate = true
  holoGroup.add(satInst)

  const graphGeo = trackGeo(new T.BufferGeometry())
  graphGeo.setAttribute('position', new T.Float32BufferAttribute(graphVerts, 3))
  const graphMat = trackMat(
    new T.LineBasicMaterial({
      color: '#38D4E0',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    }),
  )
  const holoGraph = new T.LineSegments(graphGeo, graphMat)
  holoGroup.add(holoGraph)

  // Vertical Laser Scanning Plane sweeping across the 3D constellation
  const scanPlane = new T.Mesh(
    trackGeo(new T.PlaneGeometry(0.64, 0.46)),
    trackMat(
      new T.MeshBasicMaterial({
        color: '#5CE1E6',
        transparent: true,
        opacity: 0.18,
        blending: T.AdditiveBlending,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    ),
  )
  scanPlane.position.y = 0.36
  holoGroup.add(scanPlane)

  // Vertical projection beam up to the ceiling
  const beamMat = trackMat(new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, forceSinglePass: true, toneMapped: false,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec2 vUv; void main() { gl_FragColor = vec4(.36, .88, .95, .16 * pow(1. - vUv.y, 1.4)); }`,
  }))
  const beam = new T.Mesh(trackGeo(new T.CylinderGeometry(0.20, 0.34, 2.45, 28, 1, true)), beamMat)
  beam.position.y = 1.36
  holoGroup.add(beam)

  const holoRingMat = trackMat(
    new T.MeshBasicMaterial({
      color: '#5CE1E6',
      transparent: true,
      opacity: 0.84,
    }),
  )
  const holoRing1 = new T.Mesh(trackGeo(new T.TorusGeometry(0.30, 0.008, 8, 36)), holoRingMat)
  holoRing1.position.y = 0.36
  holoRing1.rotation.x = Math.PI / 2.6
  holoGroup.add(holoRing1)

  const holoRing2 = new T.Mesh(trackGeo(new T.TorusGeometry(0.37, 0.007, 8, 36)), holoRingMat)
  holoRing2.position.y = 0.36
  holoRing2.rotation.y = Math.PI / 3
  holoGroup.add(holoRing2)

  // Glowing graduated scanner base reticle on the analysis table surface
  const holoBaseReticle = new T.Mesh(
    trackGeo(new T.RingGeometry(0.375, 0.40, 48)),
    holoRingMat,
  )
  holoBaseReticle.rotation.x = -Math.PI / 2
  holoBaseReticle.position.y = 0.015
  holoGroup.add(holoBaseReticle)

  // Angled telemetry badge on the front edge of the Holographic Analysis Table
  const atCanvas = document.createElement('canvas')
  atCanvas.width = 320
  atCanvas.height = 96
  const atCtx = atCanvas.getContext('2d')!
  const atTex = new T.CanvasTexture(atCanvas)
  atTex.colorSpace = T.SRGBColorSpace
  const atScreen = new T.Mesh(
    trackGeo(new T.PlaneGeometry(0.54, 0.16)),
    trackMat(new T.MeshBasicMaterial({ map: atTex })),
  )
  atScreen.position.set(atX, 0.89, atZ + 0.52)
  atScreen.rotation.x = -Math.PI / 3.4
  group.add(atScreen)

  // Invisible hit volume for 3D click & hover inspection of the Holographic Analysis Table
  const atHitMesh = new T.Mesh(
    trackGeo(new T.BoxGeometry(1.22, 1.54, 1.22)),
    trackMat(new T.MeshBasicMaterial({ visible: false })),
  )
  atHitMesh.position.set(atX, 0.82, atZ)
  atHitMesh.name = 'caos-analysis-table-hit'
  group.add(atHitMesh)

  function drawAnalysisScreen(researchers: string[], traceCount: number | null, projecting: boolean) {
    atCtx.fillStyle = '#08090C'
    atCtx.fillRect(0, 0, 320, 96)
    atCtx.strokeStyle = projecting ? '#5CE1E6' : '#383C46'
    atCtx.lineWidth = 3
    atCtx.strokeRect(3, 3, 314, 90)
    atCtx.fillStyle = '#EBD3BB'
    atCtx.font = '700 17px "JetBrains Mono", monospace'
    atCtx.fillText('A/B TABLE · TWO AGENTS', 14, 28)
    atCtx.fillStyle = projecting ? '#5CE1E6' : '#9EA4B0'
    atCtx.font = '600 15px "JetBrains Mono", monospace'
    atCtx.fillText(
      projecting
        ? (researchers.length ? `INVESTIGA: ${researchers.join(', ').toUpperCase()}` : 'SIMULATED PROJECTION')
        : 'NO ACTIVE RESEARCH',
      14,
      54,
    )
    atCtx.fillStyle = '#DCD8D2'
    atCtx.font = '500 14px "JetBrains Mono", monospace'
    atCtx.fillText(traceCount === null ? 'NO READING' : `${traceCount} TRACES ON RECORD`, 14, 80)
    atTex.needsUpdate = true
  }
  drawAnalysisScreen([], null, false)

  // 4. Curved Data-Visualisation Wall Room (Video Wall Curvo) at (5.35, 0, -2.55) + Architectural Canopy & Operator Podium
  const dwCenter = new T.Vector3(5.35, 1.48, -2.10)
  const dwRadius = 2.16
  // Curved architectural canopy & vertical mullions + tactical operator console podium
  addBox(group, [3.86, 0.045, 0.24], [dwCenter.x, 2.24, dwCenter.z - dwRadius + 0.24], shared.silverBody).castShadow = false
  addBox(group, [3.88, 0.014, 0.26], [dwCenter.x, 2.268, dwCenter.z - dwRadius + 0.24], shared.silverHighlight).castShadow = false
  for (const deg of [-18, 18]) {
    const rad = (deg * Math.PI) / 180
    const mx = dwCenter.x + dwRadius * Math.sin(rad)
    const mz = dwCenter.z - dwRadius * Math.cos(rad)
    const mullion = addBox(group, [0.042, 1.56, 0.048], [mx, dwCenter.y, mz], shared.silverBody)
    mullion.rotation.y = -rad
    mullion.castShadow = false
  }
  // Tactical Operator Console Podium in front of the Curved Video Wall
  addBox(group, [1.14, 0.78, 0.42], [dwCenter.x, 0.39, dwCenter.z - 1.05], shared.obsidianMat).castShadow = false
  addBox(group, [1.18, 0.016, 0.46], [dwCenter.x, 0.788, dwCenter.z - 1.05], shared.silverHighlight).castShadow = false

  const wallPanels = ([-36, 0, 36] as const).map(deg => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 320
    const ctx = canvas.getContext('2d')!
    const tex = new T.CanvasTexture(canvas)
    tex.colorSpace = T.SRGBColorSpace
    tex.anisotropy = 4
    const rad = (deg * Math.PI) / 180
    const mesh = new T.Mesh(
      trackGeo(new T.PlaneGeometry(1.26, 1.42)),
      trackMat(new T.MeshBasicMaterial({ map: tex })),
    )
    mesh.position.set(dwCenter.x + dwRadius * Math.sin(rad), dwCenter.y, dwCenter.z - dwRadius * Math.cos(rad))
    mesh.rotation.y = -rad
    group.add(mesh)
    return { deg, canvas, ctx, tex }
  })

  // Invisible hit volume for 3D click & hover inspection of the Curved Video Wall
  const cwHitMesh = new T.Mesh(
    trackGeo(new T.BoxGeometry(3.95, 1.85, 1.35)),
    trackMat(new T.MeshBasicMaterial({ visible: false })),
  )
  cwHitMesh.position.set(dwCenter.x, dwCenter.y, dwCenter.z - dwRadius + 0.35)
  cwHitMesh.name = 'caos-curved-wall-hit'
  group.add(cwHitMesh)

  function drawCurvedWall(
    elapsed: number,
    input: LabInstallationsUpdate,
  ) {
    // Panel 0 (Left -36°): Advancing Terminal & Code Verification Stream
    {
      const { ctx, tex } = wallPanels[0]
      ctx.fillStyle = '#07080B'
      ctx.fillRect(0, 0, 512, 320)
      ctx.strokeStyle = '#383B44'
      ctx.lineWidth = 3
      ctx.strokeRect(4, 4, 504, 312)
      ctx.fillStyle = '#5CE1E6'
      ctx.fillRect(18, 18, 96, 3)
      ctx.fillStyle = '#EDEAE5'
      ctx.font = '700 18px "JetBrains Mono", monospace'
      ctx.fillText('ACTIVITY · LATEST EVENTS', 18, 44)
      ctx.fillStyle = '#282C36'
      ctx.fillRect(18, 56, 476, 2)
      const events = [...input.events].sort((a, b) => b.ts - a.ts).slice(0, 6)
      if (!events.length) {
        ctx.fillStyle = '#9EA4B0'
        ctx.font = '600 20px "JetBrains Mono", monospace'
        ctx.fillText('No events', 20, 100)
      }
      events.forEach((ev, i) => {
        const y = 86 + i * 39
        ctx.fillStyle = CHANNEL_COLOR[channelOf(ev)]
        ctx.fillRect(18, y - 16, 5, 30)
        ctx.font = '700 17px "JetBrains Mono", monospace'
        ctx.fillText(`${agentName(ev.agent)} · ${EVENT_LABEL[ev.kind]} · #${ev.task_id}`, 34, y - 2, 456)
        ctx.fillStyle = '#B8C4D0'
        ctx.font = '500 14px "JetBrains Mono", monospace'
        ctx.fillText(ev.text.slice(0, 54), 34, y + 15, 456)
      })
      tex.needsUpdate = true
    }

    // Panel 1 (Center 0°): Models & Traces Delegation Network ("who delegates to whom")
    {
      const { ctx, tex } = wallPanels[1]
      ctx.fillStyle = '#07080B'
      ctx.fillRect(0, 0, 512, 320)
      ctx.strokeStyle = '#484C56'
      ctx.lineWidth = 3
      ctx.strokeRect(4, 4, 504, 312)
      ctx.fillStyle = '#EBD3BB'
      ctx.fillRect(18, 18, 118, 3)
      ctx.fillStyle = '#EDEAE5'
      ctx.font = '700 18px "JetBrains Mono", monospace'
      ctx.fillText('NETWORK · WHO DELEGATES TO WHOM', 18, 44)
      ctx.fillStyle = '#282C36'
      ctx.fillRect(18, 56, 476, 2)

      const localAnyNeeds = input.localServers.some(s => Boolean(s.needsYou))
      const place: Record<Queue | 'local', [number, number]> = {
        person: [70, 180], claude: [196, 110], opencode: [196, 246], pickle: [330, 92],
        haiku: [440, 140], agy: [330, 200], codex: [440, 236], local: [318, 282],
      }
      const netNodes = [
        ...queues.map(q => ({
          id: q as string, label: cast[q].name, x: place[q][0], y: place[q][1],
          color: input.poses[q] === 'attention' ? '#FFB000' : isWorking(input.poses[q]) ? cast[q].accent : '#4A505C',
        })),
        { id: 'local', label: 'Local', x: place.local[0], y: place.local[1], color: localAnyNeeds ? '#FFB000' : '#EBD3BB' },
      ]
      const links = delegations(input.runs)
      links.forEach((link, eIdx) => {
        const a = netNodes.find(n => n.id === link.from)
        const b = netNodes.find(n => n.id === link.to) ?? netNodes[netNodes.length - 1]
        if (!a) return
        ctx.strokeStyle = link.state === 'running' ? '#EBD3BB' : 'rgba(235, 211, 187, 0.4)'
        ctx.lineWidth = 2.4
        const cx = (a.x + b.x) / 2
        const cy = (a.y + b.y) / 2 - 18
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.quadraticCurveTo(cx, cy, b.x, b.y)
        ctx.stroke()
        if (link.state !== 'running') return
        const t = input.reducedMotion ? 0.55 : (elapsed * 0.55 + eIdx * 0.17) % 1
        ctx.fillStyle = '#FFFFFF'
        ctx.beginPath()
        ctx.arc((1 - t) ** 2 * a.x + 2 * (1 - t) * t * cx + t * t * b.x, (1 - t) ** 2 * a.y + 2 * (1 - t) * t * cy + t * t * b.y, 5, 0, Math.PI * 2)
        ctx.fill()
      })
      if (!links.length) {
        ctx.fillStyle = '#9EA4B0'
        ctx.font = '600 15px "JetBrains Mono", monospace'
        ctx.fillText('Nobody is delegating now', 20, 82)
      }
      for (const n of netNodes) {
        ctx.fillStyle = '#12151C'
        ctx.beginPath()
        ctx.arc(n.x, n.y, 13, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = n.color
        ctx.lineWidth = 2.5
        ctx.stroke()
        ctx.fillStyle = '#EDEAE5'
        ctx.font = '700 16px "JetBrains Mono", monospace'
        ctx.fillText(n.label, n.x - 22, n.y + 32)
      }
      tex.needsUpdate = true
    }

    // Panel 2 (Right +36°): Real-Time Telemetry Charts Reacting to Real State
    {
      const { ctx, tex } = wallPanels[2]
      ctx.fillStyle = '#07080B'
      ctx.fillRect(0, 0, 512, 320)
      ctx.strokeStyle = '#383B44'
      ctx.lineWidth = 3
      ctx.strokeRect(4, 4, 504, 312)
      ctx.fillStyle = '#5CE1E6'
      ctx.fillRect(18, 18, 96, 3)
      ctx.fillStyle = '#EDEAE5'
      ctx.font = '700 18px "JetBrains Mono", monospace'
      ctx.fillText('EVENTS PER DAY · 7 DAYS', 18, 44)
      ctx.fillStyle = '#282C36'
      ctx.fillRect(18, 56, 476, 2)

      const perDay = eventsPerDay(input.events, Date.now() / 1000)
      const dayTop = Math.max(1, ...perDay)
      perDay.forEach((n, i) => {
        const h = Math.max(3, (n / dayTop) * 84)
        ctx.fillStyle = n ? '#5CE1E6' : '#2A2E38'
        ctx.fillRect(24 + i * 66, 170 - h, 42, h)
        ctx.fillStyle = '#EDEAE5'
        ctx.font = '700 15px "JetBrains Mono", monospace'
        ctx.fillText(String(n), 36 + i * 66, 188)
      })
      // Per-station real load & activity bar chart
      ctx.fillStyle = '#B8BDC6'
      ctx.font = '600 13px "JetBrains Mono", monospace'
      ctx.fillText('STATE BY DESK', 20, 212)
      queues.forEach((q, qi) => {
        const pose = input.poses[q]
        const active = pose === 'working' || pose === 'research'
        const bx = 24 + qi * 66
        const bh = pose === 'attention' ? 68 : active ? 56 : 22
        ctx.fillStyle = pose === 'attention' ? '#FFB000' : active ? cast[q].accent : '#2A2E38'
        ctx.fillRect(bx, 284 - bh, 42, bh)
        ctx.fillStyle = '#DCD8D2'
        ctx.font = '600 11px "JetBrains Mono", monospace'
        ctx.fillText(cast[q].name.slice(0, 5).toUpperCase(), bx + 2, 302)
      })
      tex.needsUpdate = true
    }
  }

  let lastScSig = ''
  let lastAtSig = ''
  let lastWallDraw = -999
  const tmpColor = new T.Color()

  return {
    supercomputerHitMesh: scHitMesh,
    analysisTableHitMesh: atHitMesh,
    curvedWallHitMesh: cwHitMesh,
    update(input: LabInstallationsUpdate) {
      const runningCount = input.tv.running
      const pendingCount = input.tv.pending
      const scSig = `${runningCount}|${pendingCount}`
      if (scSig !== lastScSig) {
        lastScSig = scSig
        drawSupercomputerPlaque(runningCount, pendingCount)
      }
      if (!input.reducedMotion) {
        // Animate synchronized cryo/photon pulses along all 7 floor channels
        for (let i = 0; i < pulseCount; i++) {
          const runIdx = Math.floor(i / 2)
          const [size, pos] = channelRuns[runIdx]
          const alongZ = size[2] > size[0]
          const span = (alongZ ? size[2] : size[0]) * 0.46
          const f = ((input.elapsed * 0.42 + (i % 2) * 0.5 + runIdx * 0.17) % 1) * 2 - 1
          chDummy.position.set(
            alongZ ? pos[0] : pos[0] + f * span,
            0.016,
            alongZ ? pos[2] + f * span : pos[2],
          )
          chDummy.scale.set(alongZ ? 0.045 : 0.24, 0.008, alongZ ? 0.24 : 0.045)
          chDummy.updateMatrix()
          channelPulseInst.setMatrixAt(i, chDummy.matrix)
        }
        channelPulseInst.instanceMatrix.needsUpdate = true

        // Animate Supercomputer internal helix and counter-rotating rings
        scHelixMesh.rotation.y = input.elapsed * 0.95
        coilMesh.rotation.y = input.elapsed * 0.18
        plasmaMat.uniforms.clock.value = input.elapsed
        for (let r = 0; r < 5; r++) {
          scDummy.position.set(scX, 0.52 + r * 0.42, scZ)
          scDummy.rotation.set(Math.PI / 2, 0, input.elapsed * (r % 2 === 0 ? 0.9 : -0.75) + r)
          scDummy.scale.set(1, 1, 1)
          scDummy.updateMatrix()
          scRingsInst.setMatrixAt(r, scDummy.matrix)
        }
        scRingsInst.instanceMatrix.needsUpdate = true

        // Animate Zone 1 Tactical Meeting Hologram
        tacPrism.rotation.y = input.elapsed * 1.15
        tacPrism.rotation.x = Math.sin(input.elapsed * 0.8) * 0.35
        tacOrbit.rotation.z = -input.elapsed * 0.9
      }

      for (let i = 0; i < 24; i++) {
        const hot = i % 6 < Math.min(6, 1 + (runningCount ?? 0))
        const pulse = input.reducedMotion ? 0.9 : 0.65 + 0.35 * Math.sin(input.elapsed * 4.5 + i * 0.5)
        tmpColor.set(hot ? (i % 2 === 0 ? '#5CE1E6' : '#EBD3BB') : '#1E222A').multiplyScalar(hot ? pulse : 1)
        scLeds.setColorAt(i, tmpColor)
      }
      if (scLeds.instanceColor) scLeds.instanceColor.needsUpdate = true

      // Holographic Analysis Table projection activates whenever somebody is researching (or in simVista)
      const researchers = queues
        .filter(q => input.poses[q] === 'research')
        .map(q => cast[q].name)
      const projecting = researchers.length > 0 || input.novaInArchive || input.simVista !== null
      holoGroup.scale.setScalar(projecting ? 1.35 : 0.92)
      beam.visible = scanPlane.visible = projecting
      holoConeMat.opacity = projecting ? 0.17 : 0.06
      holoCoreMat.opacity = projecting ? 0.88 : 0.34
      if (projecting && !input.reducedMotion) {
        holoCore.rotation.y = input.elapsed * 0.85
        holoCore.rotation.x = input.elapsed * 0.45
        holoGraph.rotation.y = -input.elapsed * 0.32
        satInst.rotation.y = -input.elapsed * 0.32
        holoRing1.rotation.z = input.elapsed * 1.1
        holoRing2.rotation.x = input.elapsed * 0.9
        scanPlane.position.z = Math.sin(input.elapsed * 1.7) * 0.24
      }
      const atSig = `${projecting ? 1 : 0}|${researchers.join(',')}|${input.traceCount}`
      if (atSig !== lastAtSig) {
        lastAtSig = atSig
        drawAnalysisScreen(researchers, input.traceCount, projecting)
      }

      if (lastWallDraw < 0 || (!input.reducedMotion && input.elapsed - lastWallDraw >= input.quality.tvUpdateSec)) {
        lastWallDraw = input.elapsed
        drawCurvedWall(input.elapsed, input)
      }
    },
    dispose() {
      scTex.dispose()
      atTex.dispose()
      scLeds.dispose()
      scRingsInst.dispose()
      satInst.dispose()
      channelInst.dispose()
      channelPulseInst.dispose()
      for (const p of wallPanels) p.tex.dispose()
      geometries.forEach(g => g.dispose())
      materials.forEach(m => m.dispose())
    },
  }
}

export interface WallTVInput {
  review: number | null
  pending: number | null
  running: number | null
  lastEvent: number | null
  events: ActivityEvent[]
  lab: OfficeLab | null
}

function createWallTV(props: T.Group, anchor: RoomRig['tvAnchor'], minimal: boolean, shared: SharedLabMaterials) {
  const tvMat = new T.MeshStandardMaterial({ color: '#13151B', metalness: 0.64, roughness: 0.34 })
  const bezel = addBox(
    props,
    [anchor.size[0] + 0.16, anchor.size[1] + 0.14, 0.145],
    [anchor.position.x, anchor.position.y, anchor.position.z - 0.082],
    tvMat,
  )
  bezel.castShadow = false
  const topTrimMesh = addBox(
    props,
    [anchor.size[0] + 0.18, 0.018, 0.156],
    [anchor.position.x, anchor.position.y + anchor.size[1] / 2 + 0.072, anchor.position.z - 0.082],
    shared.silverHighlight,
  )
  topTrimMesh.castShadow = false
  const botTrimMesh = addBox(
    props,
    [anchor.size[0] + 0.18, 0.014, 0.156],
    [anchor.position.x, anchor.position.y - anchor.size[1] / 2 - 0.072, anchor.position.z - 0.082],
    shared.silverBody,
  )
  botTrimMesh.castShadow = false
  // Architectural ceiling suspension struts anchoring the Wall TV to the north structural beam
  for (const dx of [-1.12, 1.12]) {
    addBox(
      props,
      [0.055, 0.68, 0.075],
      [anchor.position.x + dx, anchor.position.y + anchor.size[1] / 2 + 0.38, anchor.position.z - 0.082],
      shared.silverBody,
    ).castShadow = false
  }

  // Optimized 768x402 texture (44% smaller GPU upload per tick while staying razor-sharp!)
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 402
  const ctx = canvas.getContext('2d')!
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4

  const screenMat = new T.MeshBasicMaterial({ map: texture })
  const screenGeo = new T.PlaneGeometry(anchor.size[0], anchor.size[1])
  const screenMesh = new T.Mesh(screenGeo, screenMat)
  screenMesh.position.copy(anchor.position)
  props.add(screenMesh)

  let lastDraw = -999
  let lastSig = ''
  let lastEvents: ActivityEvent[] | null = null
  let lastState: WallTVInput = { review: null, pending: null, running: null, lastEvent: null, events: [], lab: null }

  function formatTicker(events: ActivityEvent[]): string {
    if (!events.length) return 'CAOS · NO RECENT EVENTS ON THE BOARD'
    return events
      .slice(0, 8)
      .map(ev => {
        const who = cast[ev.agent as Queue]?.name ?? ev.agent
        const time = BOGOTA_TIME.format(ev.ts * 1000)
        const text = (ev.text || ev.note || ev.kind).replace(/\s+/g, ' ').trim().slice(0, 44)
        return `[${time}] ${who.toUpperCase()} · #${ev.task_id} ${text}`
      })
      .join('   ◆   ')
  }

  function draw(state: WallTVInput, elapsed: number, reducedMotion: boolean, detail: boolean) {
    const w = canvas.width
    const h = canvas.height
    const clock = bogotaClock()

    ctx.fillStyle = '#080A0F'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#2C303A'
    ctx.lineWidth = 3
    ctx.strokeRect(6, 6, w - 12, h - 12)

    ctx.fillStyle = '#E2DFDA'
    ctx.font = '400 40px "UnifrakturMaguntia", serif'
    ctx.fillText('C', 32, 54)

    ctx.fillStyle = '#9EA4AE'
    ctx.font = '500 18px "JetBrains Mono", monospace'
    ctx.fillText('CAOS / LAB', 74, 49)

    ctx.textAlign = 'right'
    ctx.fillStyle = '#EBD3BB'
    ctx.fillText(`${clock.label} COT`, w - 32, 49)
    ctx.textAlign = 'left'

    ctx.fillStyle = '#2C303A'
    ctx.fillRect(32, 70, w - 64, 2)

    if (minimal && !detail) {
      const value = state.review ?? state.running ?? state.pending
      const stateLabel = state.review === null
        ? (state.running !== null ? 'RUNNING' : state.pending !== null ? 'QUEUED' : 'NO READING')
        : state.review === 0 ? 'ALL CLEAR · 0 TO DECIDE' : 'TO DECIDE · CLICK TO REVIEW'
      // Left hero counter + right telemetry summary bars so the main TV looks rich even from overview
      ctx.fillStyle = state.review ? '#ebd3bb' : '#e5eef7'
      ctx.font = '700 148px "JetBrains Mono", monospace'
      ctx.fillText(value === null ? '—' : String(value), 36, 222, 320)
      ctx.font = '700 22px "JetBrains Mono", monospace'
      ctx.fillStyle = '#ebd3bb'
      ctx.fillText(stateLabel, 38, 264, 420)

      // Right mini telemetry table (COLA / EN CURSO / MUTACIONES)
      ctx.fillStyle = '#12161F'
      ctx.fillRect(420, 94, 316, 178)
      ctx.strokeStyle = '#323846'
      ctx.lineWidth = 2
      ctx.strokeRect(420, 94, 316, 178)
      const sideRows: ReadonlyArray<readonly [string, string, string]> = [
        ['QUEUED', state.pending === null ? '—' : String(state.pending), '#DCD8D2'],
        ['RUNNING', state.running === null ? '—' : String(state.running), '#5CE1E6'],
        ['MUTATION', state.lab ? `${state.lab.mutation.caught}/${state.lab.mutation.total}` : '—', '#6EE7B7'],
      ]
      sideRows.forEach(([lbl, val, col], rIdx) => {
        const ry = 138 + rIdx * 52
        ctx.fillStyle = '#9EA4AE'
        ctx.font = '600 16px "JetBrains Mono", monospace'
        ctx.fillText(lbl, 438, ry)
        ctx.textAlign = 'right'
        ctx.fillStyle = col
        ctx.font = '700 24px "JetBrains Mono", monospace'
        ctx.fillText(val, 716, ry + 2)
        ctx.textAlign = 'left'
      })

      // Bottom live event ticker bar
      ctx.fillStyle = '#11141B'
      ctx.fillRect(18, 306, w - 36, 68)
      ctx.strokeStyle = '#2C303A'
      ctx.lineWidth = 2
      ctx.strokeRect(18, 306, w - 36, 68)
      ctx.save()
      ctx.beginPath()
      ctx.rect(28, 310, w - 56, 60)
      ctx.clip()
      const tickerText = formatTicker(state.events)
      ctx.font = '500 18px "JetBrains Mono", monospace'
      const textWidth = ctx.measureText(tickerText).width
      const gap = 108
      const cycle = Math.max(1, textWidth + gap)
      const offset = reducedMotion ? 0 : (elapsed * 52) % cycle
      ctx.fillStyle = '#EDEAE5'
      ctx.fillText(tickerText, 34 - offset, 348)
      if (!reducedMotion && textWidth > w - 90) {
        ctx.fillText(tickerText, 34 - offset + cycle, 348)
      }
      ctx.restore()
      texture.needsUpdate = true
      return
    }

    const columns = [
      ['DECIDE', state.review, state.review !== null && state.review > 0 ? '#EBD3BB' : '#EDEAE5'],
      ['QUEUE', state.pending, '#EDEAE5'],
      ['RUNNING', state.running, '#EDEAE5'],
    ] as const
    columns.forEach(([label, value, color], idx) => {
      const x = 36 + idx * 238
      ctx.font = '700 98px "JetBrains Mono", monospace'
      ctx.fillStyle = color
      ctx.fillText(value === null ? '—' : String(value), x, 206, 195)
      ctx.fillStyle = '#9EA4AE'
      ctx.font = '500 18px "JetBrains Mono", monospace'
      ctx.fillText(label, x, 246)
    })

    ctx.fillStyle = '#6C7380'
    ctx.font = '400 16px "JetBrains Mono", monospace'
    ctx.fillText(
      `LAST CHANGE ${state.lastEvent === null ? '—' : BOGOTA_TIME.format(state.lastEvent * 1000)}`,
      36,
      292,
    )

    ctx.fillStyle = '#11141B'
    ctx.fillRect(18, 318, w - 36, 64)
    ctx.strokeStyle = '#2C303A'
    ctx.lineWidth = 2
    ctx.strokeRect(18, 318, w - 36, 64)

    ctx.save()
    ctx.beginPath()
    ctx.rect(28, 322, w - 56, 56)
    ctx.clip()

    const tickerText = formatTicker(state.events)
    ctx.font = '500 18px "JetBrains Mono", monospace'
    const textWidth = ctx.measureText(tickerText).width
    const gap = 108
    const cycle = Math.max(1, textWidth + gap)
    const offset = reducedMotion ? 0 : (elapsed * 52) % cycle
    ctx.fillStyle = '#EDEAE5'
    ctx.fillText(tickerText, 34 - offset, 356)
    if (!reducedMotion && textWidth > w - 90) {
      ctx.fillText(tickerText, 34 - offset + cycle, 356)
    }
    ctx.restore()

    texture.needsUpdate = true
  }

  let disposed = false
  if (typeof document !== 'undefined' && document.fonts) {
    void Promise.all([
      document.fonts.load('400 40px "UnifrakturMaguntia"', 'C'),
      document.fonts.load('700 32px "JetBrains Mono"', '0123456789'),
    ]).then(() => {
      if (!disposed) lastDraw = -999
    })
  }

  return {
    screenMesh,
    update(elapsed: number, state: WallTVInput, reducedMotion: boolean, intervalSec: number, detail: boolean) {
      lastState = state
      const showDetail = detail || !minimal
      // The same events with other words (public view) must redraw too
      const reworded = state.events !== lastEvents
      lastEvents = state.events
      const sig = `${state.lab?.mutation.caught ?? '—'}|${state.review}|${state.pending}|${state.running}|${state.lastEvent}|${showDetail}`
      const needsTick = showDetail && !reducedMotion && elapsed - lastDraw >= intervalSec
      if (sig !== lastSig || reworded || needsTick || lastDraw < 0) {
        lastSig = sig
        lastDraw = elapsed
        draw(lastState, elapsed, reducedMotion, showDetail)
      }
    },
    dispose() {
      disposed = true
      tvMat.dispose()
      screenGeo.dispose()
      screenMat.dispose()
      texture.dispose()
    },
  }
}

export interface LabInstallationsUpdate {
  elapsed: number
  phase: DayPhase
  reducedMotion: boolean
  quality: QualityProfile
  tasks: Task[]
  runningIds: ReadonlySet<number>
  events: ActivityEvent[]
  lab: OfficeLab | null
  poses: Record<Queue, Pose>
  tv: WallTVInput
  screenDetail: boolean
  runs: OfficeOrchestration[]
  draftPlan: OrchestrationPlan | null
  deliveryCount: number
  localServers: LocalServerState[]
  novaInArchive: boolean
  traceCount: number | null
  simVista: CameraPreset | null
}

export interface LabInstallationsRig {
  tvScreenMesh: T.Mesh
  trayHitMesh: T.Mesh
  whiteboardHitMesh: T.Mesh
  mutationHitMesh: T.Mesh
  oscilloscopeHitMesh: T.Mesh
  archiveHitMesh: T.Mesh
  localRoomHitMesh: T.Mesh
  supercomputerHitMesh: T.Mesh
  analysisTableHitMesh: T.Mesh
  curvedWallHitMesh: T.Mesh
  attachDisplays(displays: Record<Queue, Display>): void
  triggerTaskCreated(queue: string): void
  triggerChangeLanded(): void
  update(input: LabInstallationsUpdate): void
  dispose(): void
}

export function createLabInstallations(
  props: T.Group,
  room: RoomRig,
  initialDisplays: Record<Queue, Display> | null,
  glowMap: T.Texture,
  summaryScreens: boolean,
): LabInstallationsRig {
  const sharedMats = createSharedLabMaterials()
  const pipeline = createTaskPipeline(props, room.trayAnchor, room.localRoomAnchor, glowMap, sharedMats)
  const landingPulse = createLandingPulse(props)
  const mutation = createMutationChamber(props, room.mutationBayAnchor, glowMap, sharedMats)
  const oscilloscope = createOscilloscopeBench(props, room.oscilloscopeAnchor, sharedMats)
  const tray = createDeliveryTray(props, room.trayAnchor, sharedMats)
  const whiteboard = createPlanWhiteboard(props, room.whiteboardAnchor, sharedMats)
  const archive = createTraceArchive(props, room.traceArchiveAnchor, sharedMats)
  const localRoom = createLocalRoom(props, room.localRoomAnchor, sharedMats)
  const checkpoint1b = createCheckpoint1bInstallations(props, sharedMats)
  const steam = createBalconySteam(props, room.balconyTablePos, glowMap)
  const tv = createWallTV(props, room.tvAnchor, summaryScreens, sharedMats)
  let plannedRuns: LabInstallationsUpdate['runs'] | undefined
  let plannedDraft: LabInstallationsUpdate['draftPlan'] | undefined
  let livingDisplays = initialDisplays ? createLivingDisplays(initialDisplays) : null

  return {
    tvScreenMesh: tv.screenMesh,
    trayHitMesh: tray.hitMesh,
    whiteboardHitMesh: whiteboard.hitMesh,
    mutationHitMesh: mutation.hitMesh,
    oscilloscopeHitMesh: oscilloscope.hitMesh,
    archiveHitMesh: archive.hitMesh,
    localRoomHitMesh: localRoom.hitMesh,
    supercomputerHitMesh: checkpoint1b.supercomputerHitMesh,
    analysisTableHitMesh: checkpoint1b.analysisTableHitMesh,
    curvedWallHitMesh: checkpoint1b.curvedWallHitMesh,
    attachDisplays(displays: Record<Queue, Display>) {
      livingDisplays?.dispose()
      livingDisplays = createLivingDisplays(displays)
    },
    triggerTaskCreated(queue: string) {
      pipeline.triggerDispatch(queue)
    },
    triggerChangeLanded() {
      landingPulse.trigger()
    },
    update(input: LabInstallationsUpdate) {
      pipeline.update(
        input.elapsed,
        input.tasks,
        input.runningIds,
        input.events,
        input.simVista,
        input.reducedMotion,
      )
      landingPulse.update(input.elapsed, input.simVista, input.reducedMotion)
      mutation.update(input.elapsed, input.lab, input.reducedMotion)
      oscilloscope.update(input.elapsed, input, input.quality.oscilloscopeUpdateSec, input.reducedMotion)
      tray.update(input.deliveryCount, input.elapsed, input.reducedMotion)
      if (plannedRuns !== input.runs || plannedDraft !== input.draftPlan) {
        plannedRuns = input.runs
        plannedDraft = input.draftPlan
        whiteboard.update(input.runs, input.draftPlan)
      }
      archive.update(input.traceCount, input.novaInArchive, input.elapsed, input.reducedMotion)
      localRoom.update(input.localServers, input.elapsed, input.reducedMotion, input.simVista)
      checkpoint1b.update(input)
      steam.update(input.elapsed, input.reducedMotion)
      tv.update(input.elapsed, input.tv, input.reducedMotion, input.quality.tvUpdateSec, input.screenDetail)
      livingDisplays?.update(
        input.elapsed,
        input.poses,
        input.phase,
        input.reducedMotion,
        input.quality.screenUpdateSec,
      )
    },
    dispose() {
      pipeline.dispose()
      landingPulse.dispose()
      mutation.dispose()
      oscilloscope.dispose()
      tray.dispose()
      whiteboard.dispose()
      archive.dispose()
      localRoom.dispose()
      checkpoint1b.dispose()
      steam.dispose()
      tv.dispose()
      livingDisplays?.dispose()
      sharedMats.silverBody.dispose()
      sharedMats.silverHighlight.dispose()
      sharedMats.silverValley.dispose()
      sharedMats.obsidianMat.dispose()
      sharedMats.borderMat.dispose()
    },
  }
}
