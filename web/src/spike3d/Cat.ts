import * as T from 'three'
import { mergeBakedGeometries, mergeColoredParts, type BakedGeometryPart, type ColoredGeometryPart } from './Batch'

const destination = new T.Vector3()
const direction = new T.Vector3()
const cushion = new T.Vector3(5.24, 0.022, 2.92)
const stroll = [
  new T.Vector3(4.09, 0.022, 3.01),
  new T.Vector3(2.25, 0.022, 3.05),
  new T.Vector3(-1.53, 0.022, 3.05),
  new T.Vector3(-3.07, 0.022, 1.71),
  new T.Vector3(-1.72, 0.022, 1.37),
  new T.Vector3(2.24, 0.022, 1.37),
]

export function makeCat(parent: T.Group, onShadow?: (x: number, z: number) => void) {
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

  const root = new T.Group()
  root.userData.dynamic = true
  const body = new T.Group()
  root.add(body)
  parent.add(root)

  // Smooth CAOS-harmonized tuxedo/silver-cream coat (warm ivory-champagne + charcoal-slate + soft taupe)
  const coatLightHex = '#DDD4C7'
  const coatDarkHex = '#393940'
  const coatMidHex = '#6E6863'
  const earInnerHex = '#8F6A6D'
  const noseHex = '#9C6D6E'

  const catMat = trackMat(new T.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.70, metalness: 0.06 }))
  const bedMat = trackMat(new T.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.68, metalness: 0.16 }))
  const coatLight = trackMat(new T.MeshStandardMaterial({ color: coatLightHex, roughness: 0.72, metalness: 0.04 }))
  const coatDark = trackMat(new T.MeshStandardMaterial({ color: coatDarkHex, roughness: 0.68, metalness: 0.08 }))
  const coatMid = trackMat(new T.MeshStandardMaterial({ color: coatMidHex, roughness: 0.72, metalness: 0.06 }))
  const eyeGlowMat = trackMat(
    new T.MeshStandardMaterial({
      color: '#C7DCBE',
      emissive: '#89A87E',
      emissiveIntensity: 0.36,
      roughness: 0.18,
      metalness: 0.12,
    }),
  )
  const pupilMat = trackMat(new T.MeshBasicMaterial({ color: '#0B0D10' }))
  const whiskerMat = trackMat(new T.MeshBasicMaterial({ color: '#EAE4DC' }))

  const sphere = (
    where: T.Object3D,
    mat: T.Material,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    segW = 24,
    segH = 16,
  ) => {
    const mesh = new T.Mesh(trackGeo(new T.SphereGeometry(1, segW, segH)), mat)
    mesh.position.set(x, y, z)
    mesh.scale.set(rx, ry, rz)
    mesh.castShadow = true
    mesh.receiveShadow = true
    where.add(mesh)
    return mesh
  }

  // Sculpted cushion with silver piping at (5.24, 0.022, 2.92)
  const bedGeo = trackGeo(
    mergeColoredParts([
      {
        geometry: new T.SphereGeometry(1, 28, 14),
        position: [cushion.x, cushion.y - 0.002, cushion.z],
        scale: [0.32, 0.052, 0.25],
        color: '#1F2229',
        disposeSource: true,
      },
      {
        geometry: new T.TorusGeometry(0.28, 0.011, 10, 32),
        position: [cushion.x, cushion.y + 0.016, cushion.z],
        rotation: [Math.PI / 2, 0, 0],
        scale: [1.06, 0.82, 1],
        color: '#91908D',
        disposeSource: true,
      },
    ]),
  )
  const bedMesh = new T.Mesh(bedGeo, bedMat)
  bedMesh.receiveShadow = true
  parent.add(bedMesh)

  // Ribcage, sleek waist, fuller haunches, chest ruff, dorsal mantle markings + neck
  const bodyGeo = trackGeo(
    mergeColoredParts([
      { geometry: new T.SphereGeometry(1, 26, 18), position: [0, 0.162, 0.01], scale: [0.076, 0.074, 0.122], color: coatLightHex, disposeSource: true },
      { geometry: new T.SphereGeometry(1, 26, 18), position: [0, 0.168, -0.078], scale: [0.082, 0.079, 0.095], color: coatLightHex, disposeSource: true },
      { geometry: new T.SphereGeometry(1, 24, 16), position: [0, 0.194, -0.022], scale: [0.068, 0.056, 0.132], color: coatDarkHex, disposeSource: true },
      { geometry: new T.SphereGeometry(1, 22, 14), position: [0, 0.148, 0.096], scale: [0.060, 0.062, 0.068], color: coatLightHex, disposeSource: true },
      { geometry: new T.SphereGeometry(1, 18, 12), position: [0, 0.214, -0.075], scale: [0.054, 0.024, 0.045], color: coatMidHex, disposeSource: true },
      { geometry: new T.CylinderGeometry(0.040, 0.052, 0.075, 18), position: [0, 0.212, 0.104], rotation: [0.42, 0, 0], color: coatLightHex, disposeSource: true },
    ]),
  )
  const bodyMesh = new T.Mesh(bodyGeo, catMat)
  bodyMesh.castShadow = true
  bodyMesh.receiveShadow = true
  body.add(bodyMesh)

  // Sculpted head group
  const head = new T.Group()
  head.position.set(0, 0.244, 0.136)
  body.add(head)

  const tempHead = new T.Group()
  const headParts: ColoredGeometryPart[] = []
  const addHeadPart = (geometry: T.BufferGeometry, color: string, pos: [number, number, number], scl: [number, number, number], rot?: [number, number, number], parentGroup: T.Object3D = tempHead) => {
    const dummy = new T.Object3D()
    dummy.position.set(...pos)
    dummy.scale.set(...scl)
    if (rot) dummy.rotation.set(...rot)
    parentGroup.add(dummy)
    tempHead.updateMatrixWorld(true)
    headParts.push({ geometry, color, matrix: dummy.matrixWorld.clone(), disposeSource: true })
  }
  addHeadPart(new T.SphereGeometry(1, 26, 18), coatLightHex, [0, 0.004, 0], [0.072, 0.064, 0.068]) // cranium
  addHeadPart(new T.SphereGeometry(1, 22, 16), coatDarkHex, [0, 0.026, -0.006], [0.066, 0.042, 0.060]) // dark cap
  addHeadPart(new T.SphereGeometry(1, 20, 14), coatLightHex, [0, -0.018, 0.044], [0.042, 0.028, 0.036]) // muzzle bridge
  for (const sign of [-1, 1]) {
    addHeadPart(new T.SphereGeometry(1, 16, 12), coatLightHex, [sign * 0.018, -0.024, 0.055], [0.021, 0.017, 0.020]) // whisker pads
  }
  addHeadPart(new T.SphereGeometry(1, 14, 10), noseHex, [0, -0.013, 0.076], [0.010, 0.007, 0.007]) // nose pad

  // Contoured ears with inner ear detail (16-segment smooth cones, baked in head space)
  for (const sign of [-1, 1]) {
    const ear = new T.Group()
    ear.position.set(sign * 0.044, 0.058, 0.004)
    ear.rotation.z = -sign * 0.26
    ear.rotation.x = 0.14
    tempHead.add(ear)
    addHeadPart(new T.ConeGeometry(0.028, 0.068, 16), coatDarkHex, [0, 0, 0], [0.95, 1, 0.58], undefined, ear)
    addHeadPart(new T.ConeGeometry(0.017, 0.048, 12), earInnerHex, [0, -0.005, 0.009], [0.85, 1, 0.45], undefined, ear)
  }
  const headGeo = trackGeo(mergeColoredParts(headParts))
  const headMesh = new T.Mesh(headGeo, catMat)
  headMesh.castShadow = true
  headMesh.receiveShadow = true
  head.add(headMesh)

  // Whiskers (3 delicate filaments per side, merged into 1 crisp unlit mesh)
  const whiskerParts: BakedGeometryPart[] = []
  for (const sign of [-1, 1]) {
    for (const row of [-0.006, 0, 0.006]) {
      whiskerParts.push({
        geometry: new T.CylinderGeometry(0.0012, 0.0006, 0.065, 6),
        position: [sign * 0.046, -0.022 + row, 0.056],
        rotation: [0, sign * -0.22, sign * (Math.PI / 2 - row * 18)],
        disposeSource: true,
      })
    }
  }
  const whiskersMesh = new T.Mesh(trackGeo(mergeBakedGeometries(whiskerParts)), whiskerMat)
  head.add(whiskersMesh)

  // Luminous eyes with vertical pupils
  const eyeGroups: T.Group[] = []
  for (const sign of [-1, 1]) {
    const eg = new T.Group()
    eg.position.set(sign * 0.032, 0.009, 0.054)
    eg.rotation.y = sign * 0.24
    sphere(eg, eyeGlowMat, 0, 0, 0, 0.0125, 0.0115, 0.0065, 16, 12)
    sphere(eg, pupilMat, 0, 0, 0.0052, 0.0038, 0.0095, 0.003, 12, 10)
    head.add(eg)
    eyeGroups.push(eg)
  }

  // Articulated 4 legs (upper + merged shin/paw)
  interface ArticulatedLeg {
    hip: T.Group
    knee: T.Group
    isFront: boolean
    phase: number
  }
  const thighGeo = trackGeo(new T.SphereGeometry(1, 16, 12))
  const kneeGeo = trackGeo(
    mergeColoredParts([
      { geometry: new T.CylinderGeometry(0.016, 0.014, 0.064, 14), position: [0, -0.030, 0], color: coatLightHex, disposeSource: true },
      { geometry: new T.SphereGeometry(1, 14, 10), position: [0, -0.064, 0.012], scale: [0.021, 0.014, 0.026], color: coatLightHex, disposeSource: true },
    ]),
  )
  const legs: ArticulatedLeg[] = []
  for (const sign of [-1, 1]) {
    for (const isFront of [true, false]) {
      const hip = new T.Group()
      hip.position.set(sign * 0.052, 0.138, isFront ? 0.088 : -0.106)
      const thigh = new T.Mesh(thighGeo, isFront ? coatLight : coatMid)
      thigh.position.set(0, -0.028, 0)
      thigh.scale.set(0.024, 0.042, 0.026)
      thigh.castShadow = true
      thigh.receiveShadow = true
      hip.add(thigh)

      const knee = new T.Group()
      knee.position.set(0, -0.058, 0)
      hip.add(knee)

      const lowerLeg = new T.Mesh(kneeGeo, catMat)
      lowerLeg.castShadow = true
      lowerLeg.receiveShadow = true
      knee.add(lowerLeg)

      body.add(hip)
      legs.push({
        hip,
        knee,
        isFront,
        phase: (isFront ? 0 : Math.PI) + (sign > 0 ? 0 : Math.PI),
      })
    }
  }

  // Multi-joint articulated tail (5 tapered segments)
  const tailSegments: T.Group[] = []
  let tailParent: T.Object3D = body
  for (let i = 0; i < 5; i++) {
    const seg = new T.Group()
    if (i === 0) seg.position.set(0, 0.184, -0.155)
    else seg.position.set(0, 0.056, -0.014)
    const r0 = 0.017 - i * 0.0022
    const r1 = 0.014 - i * 0.0020
    const len = 0.062
    const cyl = new T.Mesh(
      trackGeo(new T.CylinderGeometry(r1, r0, len, 12)),
      i === 4 ? coatLight : coatDark,
    )
    cyl.position.set(0, len * 0.45, -0.006)
    cyl.rotation.x = -0.18
    cyl.castShadow = true
    seg.add(cyl)
    tailParent.add(seg)
    tailSegments.push(seg)
    tailParent = seg
  }

  root.position.copy(cushion)
  let point = 0
  let waitUntil = 0
  let lastMode = ''

  return {
    update(now: number, dt: number, needs: T.Vector3 | null, pending: number | null, motion: boolean) {
      const mode = needs ? 'acompaña' : pending === 0 ? 'duerme' : pending === null ? 'espera' : 'pasea'
      if (lastMode !== mode) waitUntil = 0
      lastMode = mode

      if (needs) destination.copy(needs)
      else if (mode !== 'pasea' || !motion) destination.copy(cushion)
      else destination.copy(stroll[point])

      direction.copy(destination).sub(root.position)
      const walking = motion && direction.lengthSq() > 0.012
      if (!motion) {
        root.position.copy(destination)
      } else if (walking) {
        root.position.addScaledVector(direction, Math.min(1, (dt * 0.92) / direction.length()))
        const desired = Math.atan2(direction.x, direction.z)
        const turn = T.MathUtils.euclideanModulo(desired - root.rotation.y + Math.PI, Math.PI * 2) - Math.PI
        root.rotation.y += turn * Math.min(1, dt * 7)
      } else if (mode === 'pasea' && now >= waitUntil) {
        if (!waitUntil) waitUntil = now + 1800
        else {
          point = (point + 1) % stroll.length
          waitUntil = 0
        }
      }

      const asleep = mode === 'duerme' && !walking
      const sitting = mode === 'acompaña' && !walking
      const breath = motion ? Math.sin(now / 360) : 0
      const gait = motion ? now / 120 : 0

      body.position.y = asleep ? -0.072 : sitting ? -0.022 : 0
      body.rotation.x = sitting ? -0.34 : 0
      body.rotation.z = asleep ? 0.22 : 0
      body.scale.set(
        asleep ? 1.05 + breath * 0.015 : 1,
        asleep ? 0.64 : 1 + (motion ? breath * 0.012 : 0),
        asleep ? 0.94 : 1,
      )

      head.rotation.x = asleep ? 0.56 : sitting ? -0.22 : motion ? Math.sin(now / 1100) * 0.05 : 0
      head.rotation.y = asleep ? 0.42 : motion && !walking ? Math.sin(now / 1450) * 0.14 : 0

      // Gentle blink every ~4.6 seconds
      const blinkCycle = motion ? (now % 4600) / 4600 : 0.5
      const blinkScale = asleep ? 0.12 : blinkCycle > 0.96 ? 0.15 : 1.0
      for (const eg of eyeGroups) {
        eg.scale.y = blinkScale
      }

      // Multi-joint sinusoidal tail sway
      for (let i = 0; i < tailSegments.length; i++) {
        const seg = tailSegments[i]
        if (asleep) {
          seg.rotation.y = -0.34
          seg.rotation.x = i === 0 ? -0.82 : 0.18
        } else {
          const sway = motion ? Math.sin(now / 340 - i * 0.62) * (0.14 + i * 0.04) : 0.05 + i * 0.02
          seg.rotation.y = sway
          seg.rotation.x = i === 0 ? (sitting ? -0.45 : -0.24) : -0.10
        }
      }

      // Articulated leg poses (walking stride, seated haunch tuck, or standing rest)
      for (const leg of legs) {
        leg.hip.visible = !asleep
        if (walking) {
          const swing = Math.sin(gait + leg.phase)
          leg.hip.rotation.x = swing * 0.52
          leg.knee.rotation.x = Math.max(-0.55, -Math.cos(gait + leg.phase) * 0.48)
        } else if (sitting) {
          if (leg.isFront) {
            leg.hip.rotation.x = 0.28
            leg.knee.rotation.x = -0.05
          } else {
            leg.hip.rotation.x = -0.78
            leg.knee.rotation.x = 1.05
          }
        } else {
          leg.hip.rotation.x = 0
          leg.knee.rotation.x = 0
        }
      }

      onShadow?.(root.position.x, root.position.z)
      return walking ? 'camina' : mode
    },
    dispose() {
      geometries.forEach(g => g.dispose())
      materials.forEach(m => m.dispose())
    },
  }
}
