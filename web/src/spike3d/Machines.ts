import * as T from 'three'
import { mergeColoredParts, type ColoredGeometryPart } from './Batch'

/*
 * Shared language of the machines: a dark stepped base, a floating body with a light seam under it,
 * and one moving part that IS the reading. Light carries colour, the body never does.
 */
export interface MachineMaterials {
  silverBody: T.MeshStandardMaterial
  silverHighlight: T.MeshStandardMaterial
  silverValley: T.MeshStandardMaterial
  obsidianMat: T.MeshStandardMaterial
}

export const part = (geometry: T.BufferGeometry, position: [number, number, number], rotation?: [number, number, number]) =>
  ({ geometry, position, disposeSource: true, ...(rotation ? { rotation } : {}) })
export const lit = (geometry: T.BufferGeometry, color: string, position: [number, number, number], rotation?: [number, number, number]): ColoredGeometryPart =>
  ({ geometry, color, position, disposeSource: true, ...(rotation ? { rotation } : {}) })

export function tracker() {
  const things: { dispose(): void }[] = []
  return {
    keep<V extends { dispose(): void }>(thing: V): V { things.push(thing); return thing },
    dispose() { things.forEach(t => t.dispose()) },
  }
}

/** Smoked glass that keeps what is inside readable from any side. */
export const glassMaterial = () => new T.MeshStandardMaterial({
  color: '#8fb6cf', roughness: .08, metalness: .25, transparent: true, opacity: .20, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
})

export const lightMaterial = () => new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false })

/** A group with its own cleanup and the three ways every machine adds a mesh. */
export function machineKit(parent: T.Group, name: string, at: readonly [number, number, number], yaw = 0) {
  const own = tracker()
  const group = new T.Group()
  group.name = name
  group.position.set(...at)
  group.rotation.y = yaw
  parent.add(group)
  const add = <G extends T.BufferGeometry>(geometry: G, material: T.Material, shadow = false) => {
    const mesh = new T.Mesh(own.keep(geometry), material)
    mesh.castShadow = mesh.receiveShadow = shadow
    group.add(mesh)
    return mesh
  }
  return {
    own, group, add,
    /** Parts that glow: one merged mesh. */
    light(parts: ColoredGeometryPart[]) {
      const mesh = add(mergeColoredParts(parts), own.keep(lightMaterial()))
      mesh.userData.dynamic = true
      return mesh
    },
    instances<M extends T.Material>(geometry: T.BufferGeometry, material: M, count: number) {
      const mesh = own.keep(new T.InstancedMesh(own.keep(geometry), own.keep(material), count))
      mesh.userData.dynamic = true
      mesh.frustumCulled = false
      const color = new T.Color()
      for (let i = 0; i < count; i++) mesh.setColorAt(i, color.set('#ffffff'))
      group.add(mesh)
      return mesh
    },
    /** Invisible volume to click and hover. */
    hit(hitName: string, size: [number, number, number], center: [number, number, number]) {
      const mesh = new T.Mesh(own.keep(new T.BoxGeometry(...size)), own.keep(new T.MeshBasicMaterial({ visible: false })))
      mesh.position.set(...center)
      mesh.name = hitName
      group.add(mesh)
      return mesh
    },
    /** A dark reading plate. `draw` runs again only when `sig` changes. */
    plate(size: [number, number], at: [number, number, number], rotation: [number, number, number], px = 640) {
      const canvas = document.createElement('canvas')
      canvas.width = px
      canvas.height = Math.round(px * size[1] / size[0])
      const texture = own.keep(new T.CanvasTexture(canvas))
      texture.colorSpace = T.SRGBColorSpace
      texture.anisotropy = 8
      const mesh = add(new T.PlaneGeometry(...size), own.keep(new T.MeshBasicMaterial({ map: texture, toneMapped: false })))
      mesh.position.set(...at)
      mesh.rotation.set(...rotation, 'YXZ')
      const ctx = canvas.getContext('2d')!
      let last: string | null = null
      return (sig: string, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => {
        if (sig === last) return
        last = sig
        ctx.textAlign = 'left'
        ctx.fillStyle = '#080B11'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        draw(ctx, canvas.width, canvas.height)
        texture.needsUpdate = true
      }
    },
  }
}

export const mono = (weight: number, px: number) => `${weight} ${px}px "JetBrains Mono", monospace`
