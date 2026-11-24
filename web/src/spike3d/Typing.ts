import * as T from 'three'
import { cast, type Queue } from './Cast'

const world = new T.Quaternion(), delta = new T.Quaternion(), basis = new T.Quaternion()
const origin = new T.Vector3(), current = new T.Vector3(), desired = new T.Vector3()
const shoulder = new T.Vector3(), elbow = new T.Vector3(), wrist = new T.Vector3()
const target = new T.Vector3(), reach = new T.Vector3(), pole = new T.Vector3(), bend = new T.Vector3()

export const deskTop = .674

export function keyboardAt(queue: Queue): [number, number, number] {
  const { desk: [x, z], side } = cast[queue]
  return [x, deskTop + .034, z + side * (queue === 'person' ? .32 : .655)]
}

function aim(bone: T.Object3D, joint: T.Object3D, toward: T.Vector3) {
  if (!bone.parent) return
  bone.getWorldPosition(origin)
  joint.getWorldPosition(current).sub(origin).normalize()
  desired.copy(toward).sub(origin).normalize()
  if (!current.lengthSq() || !desired.lengthSq()) return
  delta.setFromUnitVectors(current, desired)
  bone.getWorldQuaternion(world)
  bone.parent.getWorldQuaternion(basis).invert()
  bone.quaternion.copy(basis.multiply(delta).multiply(world))
  bone.updateWorldMatrix(false, true)
}

export function reachWithHand(model: T.Group, handSide: string, point: T.Vector3, palmDirection: T.Vector3, elbowSide: number) {
  const upper = model.getObjectByName('upperarm_' + handSide)
  const lower = model.getObjectByName('lowerarm_' + handSide)
  const hand = model.getObjectByName('hand_' + handSide)
  const middle = model.getObjectByName('middle_01_' + handSide)
  if (!upper || !lower || !hand || !middle) return
  upper.getWorldPosition(shoulder)
  lower.getWorldPosition(elbow)
  hand.getWorldPosition(wrist)
  const first = shoulder.distanceTo(elbow)
  const second = elbow.distanceTo(wrist)
  reach.copy(point).sub(shoulder)
  const length = T.MathUtils.clamp(reach.length(), Math.abs(first - second) + .003, first + second - .003)
  reach.normalize()
  pole.set(elbowSide * .55, -1, .28)
  pole.addScaledVector(reach, -pole.dot(reach)).normalize()
  const axial = (first * first - second * second + length * length) / (2 * length)
  bend.copy(shoulder).addScaledVector(reach, axial).addScaledVector(pole, Math.sqrt(Math.max(0, first ** 2 - axial ** 2)))
  target.copy(shoulder).addScaledVector(reach, length)
  aim(upper, lower, bend)
  aim(lower, hand, target)
  hand.getWorldPosition(wrist)
  aim(hand, middle, wrist.add(palmDirection))
}

const keyPoint = new T.Vector3(), typingPalm = new T.Vector3()
export function typeAtDesk(model: T.Group, queue: Queue, time: number, moving: boolean) {
  const [x, y, z] = keyboardAt(queue)
  const side = cast[queue].side
  model.updateWorldMatrix(true, true)
  const fingerCurl = [
    ['index', 0.34, 0.48, 0.32],
    ['middle', 0.38, 0.52, 0.34],
    ['ring', 0.42, 0.56, 0.36],
    ['pinky', 0.46, 0.58, 0.38],
  ] as const

  for (const [index, handSide] of ['l', 'r'].entries()) {
    const lateral = (index === 0 ? 1 : -1) * -side
    const tap = moving ? .015 * (1 + Math.sin(time / 91 + index * 1.75 + x)) : .006
    keyPoint.set(x + lateral * .088, y + .005 + tap, z + side * .034)
    reachWithHand(model, handSide, keyPoint, typingPalm.set(0, -.036, -side * .18), lateral)
    for (const [finger, a1, a2, a3] of fingerCurl) {
      const tapOffset = moving ? Math.sin(time / 74 + index * 2.1 + a1 * 9) * 0.12 : 0
      const j1 = model.getObjectByName(`${finger}_01_${handSide}`)
      const j2 = model.getObjectByName(`${finger}_02_${handSide}`)
      const j3 = model.getObjectByName(`${finger}_03_${handSide}`)
      if (j1) {
        if (j1.userData.restQuat instanceof T.Quaternion) j1.quaternion.copy(j1.userData.restQuat)
        j1.rotateX(-(a1 + tapOffset))
      }
      if (j2) {
        if (j2.userData.restQuat instanceof T.Quaternion) j2.quaternion.copy(j2.userData.restQuat)
        j2.rotateX(-(a2 + tapOffset))
      }
      if (j3) {
        if (j3.userData.restQuat instanceof T.Quaternion) j3.quaternion.copy(j3.userData.restQuat)
        j3.rotateX(-a3)
      }
    }
    const th1 = model.getObjectByName(`thumb_01_${handSide}`)
    if (th1) {
      if (th1.userData.restQuat instanceof T.Quaternion) th1.quaternion.copy(th1.userData.restQuat)
      th1.rotateZ((handSide === 'l' ? -1 : 1) * 0.14)
    }
  }
}
