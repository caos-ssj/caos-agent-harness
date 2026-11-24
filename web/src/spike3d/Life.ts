import * as T from 'three'
import { cast, queues, type Queue } from './Cast'
import { addBox } from './NightRoom'
import { reachWithHand } from './Typing'

export const duration = 3200
export type RoutineClock = { next: number; start: number; count: number }
export const newRoutineClock = (): RoutineClock => ({ next: 0, start: 0, count: 0 })

export function routinePhase(clock: RoutineClock, queue: Queue, eligible: boolean, now: number): number | null {
  if (!eligible) { clock.start = clock.next = 0; return null }
  const delay = () => 15_000 + ((queues.indexOf(queue) * 2903 + clock.count * 6553 + 1431) % 10_001)
  if (clock.next === 0) clock.next = now + delay()
  if (now >= clock.next && clock.start === 0) {
    clock.start = now
    clock.count++
    clock.next = now + delay()
  }
  if (clock.start === 0) return null
  const progress = (now - clock.start) / duration
  if (progress >= 1) { clock.start = 0; return null }
  return progress
}

export function routineInstrument(queue: Queue) {
  const prop = new T.Group()
  const accent = new T.MeshBasicMaterial({ color: cast[queue].accent })
  const steel = new T.MeshStandardMaterial({ color: '#B8C2CE', roughness: .28, metalness: .72 })
  if (queue === 'codex') {
    // Quantum logic probe with glowing toroidal sensor head
    addBox(prop, [.022, .195, .022], [0, .098, 0], steel)
    const jaw = new T.Mesh(new T.TorusGeometry(.046, .010, 7, 16, Math.PI * 1.65), accent)
    jaw.position.y = .212
    prop.add(jaw)
  } else if (queue === 'agy') {
    // Precision spatial-UI optical stylus with glowing laser tip
    addBox(prop, [.016, .162, .016], [0, .058, 0], steel)
    addBox(prop, [.012, .034, .012], [0, -.042, 0], accent)
  } else if (queue === 'haiku') {
    // Handheld pulse synthesizer pad with luminous frequency core
    addBox(prop, [.092, .026, .076], [0, -.044, 0], steel)
    addBox(prop, [.068, .014, .054], [0, -.026, 0], accent)
  } else if (queue === 'pickle') {
    // Quantum mutation lens scanner
    addBox(prop, [.096, .016, .068], [0, .018, 0], steel)
    addBox(prop, [.074, .008, .048], [0, .028, 0], accent)
  }
  prop.position.set(.013, .047, -.025)
  return prop
}

/**
 * Gently curl all fingers on one or both hands so palms never look like flat stiff paddles.
 * Verified on Quaternius rig: rotateX(-angle) curls fingers inward toward the palm.
 */
export function curlFingers(model: T.Group, amount = 1.0) {
  const bases = [
    ['index', 0.24, 0.34, 0.26],
    ['middle', 0.30, 0.40, 0.30],
    ['ring', 0.36, 0.48, 0.34],
    ['pinky', 0.42, 0.54, 0.38],
  ] as const
  const setFinger = (name: string, fn: (obj: T.Object3D) => void) => {
    const obj = model.getObjectByName(name)
    if (!obj) return
    if (obj.userData.restQuat instanceof T.Quaternion) obj.quaternion.copy(obj.userData.restQuat)
    fn(obj)
  }
  for (const side of ['l', 'r'] as const) {
    for (const [finger, a1, a2, a3] of bases) {
      setFinger(`${finger}_01_${side}`, o => o.rotateX(-a1 * amount))
      setFinger(`${finger}_02_${side}`, o => o.rotateX(-a2 * amount))
      setFinger(`${finger}_03_${side}`, o => o.rotateX(-a3 * amount))
    }
    setFinger(`thumb_01_${side}`, o => o.rotateZ((side === 'l' ? -1 : 1) * 0.16 * amount))
    setFinger(`thumb_02_${side}`, o => o.rotateX(-0.22 * amount))
  }
}

/**
 * Natural human standing posture: shoulder drop, 13-18 deg elbow flexion,
 * relaxed curled fingers, weight shifted onto one leg, and desynchronized micro-sway.
 */
export function easeIdle(model: T.Group, queue: Queue, now: number, motion = true) {
  const slot = queues.indexOf(queue)
  const time = (motion ? now / 1000 : 1.4) + slot * 1.73
  const weightSide = slot % 2 === 0 ? 1 : -1
  const shift = motion ? Math.sin(time * (.74 + slot * .023)) * 0.35 + weightSide * 0.65 : weightSide * 0.65
  const breath = motion ? Math.sin(time * (1.18 + slot * .071)) : 0.25

  // Weight shift on pelvis & unloaded leg knee softness
  model.getObjectByName('pelvis')?.rotateZ(shift * .048)
  model.getObjectByName('spine_01')?.rotateZ(-shift * .026)
  model.getObjectByName('spine_02')?.rotateZ(-shift * .042)
  model.getObjectByName('spine_03')?.rotateX(.034 + breath * .024)

  const softLeg = weightSide > 0 ? 'l' : 'r'
  const plantLeg = weightSide > 0 ? 'r' : 'l'
  model.getObjectByName(`thigh_${softLeg}`)?.rotateX(-0.085)
  model.getObjectByName(`calf_${softLeg}`)?.rotateX(0.145)
  model.getObjectByName(`foot_${softLeg}`)?.rotateX(-0.05)
  model.getObjectByName(`thigh_${plantLeg}`)?.rotateZ(-weightSide * 0.03)

  // Shoulder drop & 14-18 deg asymmetric elbow flexion (never stiff straight-down arms)
  model.getObjectByName('clavicle_l')?.rotateZ(0.055 + shift * 0.015)
  model.getObjectByName('clavicle_r')?.rotateZ(-0.055 + shift * 0.015)
  model.getObjectByName('upperarm_l')?.rotateZ(0.032 + shift * 0.025)
  model.getObjectByName('upperarm_r')?.rotateZ(-0.032 + shift * 0.025)
  model.getObjectByName('upperarm_l')?.rotateX(-0.04)
  model.getObjectByName('upperarm_r')?.rotateX(0.03)
  model.getObjectByName('lowerarm_l')?.rotateX(0.24 + breath * 0.04)
  model.getObjectByName('lowerarm_r')?.rotateX(0.29 - breath * 0.03)
  model.getObjectByName('hand_l')?.rotateZ(-0.08)
  model.getObjectByName('hand_r')?.rotateZ(0.08)

  curlFingers(model, 0.95)

  model.getObjectByName('neck_01')?.rotateY(motion ? Math.sin(time * 0.42) * 0.05 : 0.03 * weightSide)
  model.getObjectByName('Head')?.rotateY(motion ? Math.sin(time * .51 + 0.6) * .068 : 0.04 * weightSide)
  model.getObjectByName('Head')?.rotateZ(weightSide * 0.028)
}

/**
 * Relaxed balcony rail leaning posture.
 */
export function poseBalcony(model: T.Group, now: number, motion: boolean) {
  const sway = motion ? Math.sin(now / 1600) * 0.03 : 0
  model.getObjectByName('spine_02')?.rotateX(0.085)
  model.getObjectByName('spine_03')?.rotateX(0.065)
  model.getObjectByName('upperarm_l')?.rotateX(0.24)
  model.getObjectByName('upperarm_r')?.rotateX(0.24)
  model.getObjectByName('lowerarm_l')?.rotateX(0.58 + sway)
  model.getObjectByName('lowerarm_r')?.rotateX(0.54 - sway)
  curlFingers(model, 1.1)
}

/**
 * Alert attention posture (`te_necesita`) — upright turn toward director with raised gentle gesture.
 */
export function poseAttention(model: T.Group, now: number, motion: boolean) {
  const wave = motion ? Math.sin(now / 420) * 0.08 : 0
  model.getObjectByName('spine_03')?.rotateX(-0.03)
  model.getObjectByName('upperarm_r')?.rotateX(0.32)
  model.getObjectByName('upperarm_r')?.rotateZ(-0.14)
  model.getObjectByName('lowerarm_r')?.rotateX(0.64 + wave)
  model.getObjectByName('lowerarm_l')?.rotateX(0.34)
  curlFingers(model, 0.85)
}

/**
 * Calm station inspection posture (checking gauges, console screens, or holo-board during rounds).
 */
export function poseInspect(model: T.Group, now: number, motion: boolean, seed = 0) {
  const t = (motion ? now / 1000 : 1.0) + seed * 1.9
  const scan = motion ? Math.sin(t * 0.9) * 0.09 : 0.04
  const check = motion ? Math.sin(t * 1.6) * 0.06 : 0.02
  model.getObjectByName('spine_02')?.rotateX(0.055)
  model.getObjectByName('Head')?.rotateY(scan)
  model.getObjectByName('Head')?.rotateX(-0.08 + check * 0.4)
  model.getObjectByName('upperarm_l')?.rotateX(0.28)
  model.getObjectByName('lowerarm_l')?.rotateX(0.72)
  model.getObjectByName('upperarm_r')?.rotateX(0.22 + check)
  model.getObjectByName('lowerarm_r')?.rotateX(0.58 + check * 1.1)
  curlFingers(model, 0.9)
}

/**
 * Casual two-person conversation posture (nodding, asymmetric hand gestures).
 */
export function poseChat(model: T.Group, now: number, motion: boolean, seed = 0) {
  const t = (motion ? now / 1000 : 0.8) + seed * 2.3
  const gesture = motion ? Math.sin(t * 1.45) : 0.3
  const nod = motion ? Math.sin(t * 2.1) * 0.055 : 0.02
  model.getObjectByName('Head')?.rotateX(nod)
  model.getObjectByName('Head')?.rotateY(motion ? Math.sin(t * 0.65) * 0.07 : 0)
  model.getObjectByName('upperarm_r')?.rotateX(0.26 + Math.max(0, gesture) * 0.16)
  model.getObjectByName('lowerarm_r')?.rotateX(0.56 + Math.max(0, gesture) * 0.28)
  model.getObjectByName('upperarm_l')?.rotateX(0.18 + Math.max(0, -gesture) * 0.10)
  model.getObjectByName('lowerarm_l')?.rotateX(0.46 + Math.max(0, -gesture) * 0.18)
  curlFingers(model, 0.88)
}

const handPoint = new T.Vector3(), handStart = new T.Vector3(), palm = new T.Vector3(), head = new T.Vector3()

/**
 * Paired handoff / shared screen interaction pose between two researchers.
 */
export function performHandoff(
  root: T.Group,
  model: T.Group,
  role: 'giver' | 'receiver',
  now: number,
  motion: boolean,
) {
  const phase = motion ? 0.5 + 0.5 * Math.sin(now / 650) : 0.5
  const lean = 0.09 + phase * 0.04
  model.getObjectByName('spine_02')?.rotateX(lean)
  model.getObjectByName('Head')?.rotateX(-0.14)
  model.updateWorldMatrix(true, true)

  if (role === 'giver') {
    root.localToWorld(handPoint.set(-0.06, 0.96, 0.34 + phase * 0.08))
    palm.set(0, 0.14, 0.16).applyQuaternion(root.quaternion)
    reachWithHand(model, 'r', handPoint, palm, -1)
    root.localToWorld(handPoint.set(0.14, 0.88, 0.24))
    palm.set(0, 0.08, 0.16).applyQuaternion(root.quaternion)
    reachWithHand(model, 'l', handPoint, palm, 1)
  } else {
    root.localToWorld(handPoint.set(0.08, 0.94, 0.32 + (1 - phase) * 0.06))
    palm.set(0, 0.14, 0.16).applyQuaternion(root.quaternion)
    reachWithHand(model, 'l', handPoint, palm, 1)
    root.localToWorld(handPoint.set(-0.14, 0.91, 0.26))
    palm.set(0, 0.08, 0.16).applyQuaternion(root.quaternion)
    reachWithHand(model, 'r', handPoint, palm, -1)
  }
  curlFingers(model, 0.92)
}

export function performRoutine(root: T.Group, model: T.Group, queue: Queue, phase: number) {
  const enter = T.MathUtils.smoothstep(phase, 0, .2)
  const exit = 1 - T.MathUtils.smoothstep(phase, .79, 1)
  const blend = enter * exit
  const stroke = Math.sin(phase * Math.PI * 7)
  model.updateWorldMatrix(true, true)
  function point(hand: 'l' | 'r', x: number, y: number, z: number, vertical = false) {
    const start = model.getObjectByName('hand_' + hand)
    if (!start) return
    start.getWorldPosition(handStart)
    root.localToWorld(handPoint.set(x, y, z)).lerp(handStart, 1 - blend)
    palm.set(0, vertical ? .14 : -.09, .16).applyQuaternion(root.quaternion)
    reachWithHand(model, hand, handPoint, palm, hand === 'r' ? -1 : 1)
  }
  const face = model.getObjectByName('Head')
  const height = face ? root.worldToLocal(face.getWorldPosition(head)).y : 1
  const chest = height - .28
  if (queue === 'claude') {
    point('l', .12, chest - .08, .25)
    if (phase < .47) point('r', -.062, height + .034, .098, true)
    else point('r', -.085, chest - .04 + stroke * .018, .27)
  } else if (queue === 'opencode') {
    point('l', .13, chest - .10, .24)
    point('r', -.075 + stroke * .045, chest - .06, .28)
  } else if (queue === 'pickle') {
    point('l', .09, chest + .03, .24)
    point('r', -.015 + stroke * .041, chest + .09, .25, true)
  } else if (queue === 'agy') {
    point('l', .12, chest - .10, .23)
    point('r', -.056 + stroke * .032, chest - .065, .25)
    if (phase > .54) face?.rotateY(T.MathUtils.smoothstep(phase, .54, .78) * exit * -1.23)
  } else if (queue === 'haiku') {
    point('l', .12, chest - .12, .25)
    point('r', -.012, chest - .03 - Math.exp(-((phase - .58) ** 2) / .004) * .074, .27)
  } else if (queue === 'codex') {
    point('r', -.16, chest + .005, .25, true)
    model.getObjectByName('hand_r')?.rotateY(stroke * blend * .80)
  } else {
    point('l', .12, chest - .10, .22, true)
    point('r', -.045, chest - .015 + stroke * .025, .24)
    face?.rotateX(-.26 * blend)
  }
  curlFingers(model, 0.85)
  if (queue !== 'agy' && queue !== 'person') face?.rotateX(-.115 * blend)
}
