import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/**
 * Collapses static opaque meshes sharing the exact same (geometry, material(s), shadow flags)
 * into InstancedMesh draw calls — including cloned multi-material OBJ furniture models!
 * Preserves exact world transforms and visual appearance while dramatically slashing draw calls.
 */
export function batchStaticMeshes(root: T.Object3D, skipRoots: ReadonlySet<T.Object3D>): T.InstancedMesh[] {
  root.updateWorldMatrix(true, true)
  const rootInverse = root.matrixWorld.clone().invert()

  const isSkipped = (obj: T.Object3D): boolean => {
    for (let cur: T.Object3D | null = obj; cur; cur = cur.parent) {
      if (skipRoots.has(cur) || cur.userData?.dynamic === true) return true
    }
    return false
  }

  const isBatchableMat = (mat: T.Material): boolean => {
    if (mat.transparent || mat instanceof T.ShaderMaterial) return false
    if ('map' in mat && (mat as T.MeshBasicMaterial).map instanceof T.CanvasTexture) return false
    if ('emissiveMap' in mat && (mat as T.MeshStandardMaterial).emissiveMap instanceof T.CanvasTexture) return false
    return true
  }

  interface Bucket {
    geometry: T.BufferGeometry
    material: T.Material | T.Material[]
    castShadow: boolean
    receiveShadow: boolean
    meshes: T.Mesh[]
  }

  const buckets = new Map<string, Bucket>()

  root.traverse(obj => {
    if (!(obj instanceof T.Mesh)) return
    if (obj instanceof T.InstancedMesh || obj instanceof T.SkinnedMesh) return
    if (!obj.visible || obj.name === 'caos-gothic-sign' || obj.name.endsWith('-hit')) return
    if (isSkipped(obj)) return

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    if (!mats.every(isBatchableMat)) return

    const matKey = mats.map(m => m.uuid).join(',')
    const key = `${obj.geometry.uuid}|${matKey}|${obj.castShadow ? 1 : 0}|${obj.receiveShadow ? 1 : 0}`
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = {
        geometry: obj.geometry,
        material: obj.material,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        meshes: [],
      }
      buckets.set(key, bucket)
    }
    bucket.meshes.push(obj)
  })

  const created: T.InstancedMesh[] = []
  const localMatrix = new T.Matrix4()

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue
    const inst = new T.InstancedMesh(bucket.geometry, bucket.material, bucket.meshes.length)
    inst.castShadow = bucket.castShadow
    inst.receiveShadow = bucket.receiveShadow
    inst.frustumCulled = false

    bucket.meshes.forEach((mesh, i) => {
      localMatrix.multiplyMatrices(rootInverse, mesh.matrixWorld)
      inst.setMatrixAt(i, localMatrix)
      mesh.visible = false
    })
    inst.instanceMatrix.needsUpdate = true
    root.add(inst)
    created.push(inst)
  }

  return created
}

export interface BakedGeometryPart {
  geometry: T.BufferGeometry
  position?: [number, number, number]
  rotation?: [number, number, number]
  scale?: [number, number, number]
  matrix?: T.Matrix4
  disposeSource?: boolean
}

export function mergeBakedGeometries(parts: BakedGeometryPart[]): T.BufferGeometry {
  const anyNonIndexed = parts.some(p => p.geometry.index === null)
  const baked: T.BufferGeometry[] = []
  const m = new T.Matrix4()
  const euler = new T.Euler()
  const quat = new T.Quaternion()
  const pos = new T.Vector3()
  const scl = new T.Vector3()
  for (const p of parts) {
    const g = anyNonIndexed && p.geometry.index !== null ? p.geometry.toNonIndexed() : p.geometry.clone()
    if (p.matrix) {
      g.applyMatrix4(p.matrix)
    } else if (p.position || p.rotation || p.scale) {
      pos.set(...(p.position ?? [0, 0, 0]))
      euler.set(...(p.rotation ?? [0, 0, 0]))
      quat.setFromEuler(euler)
      scl.set(...(p.scale ?? [1, 1, 1]))
      m.compose(pos, quat, scl)
      g.applyMatrix4(m)
    }
    baked.push(g)
    if (p.disposeSource) p.geometry.dispose()
  }
  const merged = mergeGeometries(baked, false)
  for (const g of baked) g.dispose()
  if (!merged) throw new Error('mergeBakedGeometries: incompatible attributes')
  return merged
}

export interface ColoredGeometryPart extends BakedGeometryPart {
  color: string
}

export function mergeColoredParts(parts: ColoredGeometryPart[]): T.BufferGeometry {
  const anyNonIndexed = parts.some(p => p.geometry.index === null)
  const baked: T.BufferGeometry[] = []
  const m = new T.Matrix4()
  const euler = new T.Euler()
  const quat = new T.Quaternion()
  const pos = new T.Vector3()
  const scl = new T.Vector3()
  const col = new T.Color()
  for (const p of parts) {
    const g = anyNonIndexed && p.geometry.index !== null ? p.geometry.toNonIndexed() : p.geometry.clone()
    if (g.getAttribute('uv')) g.deleteAttribute('uv')
    if (p.matrix) {
      g.applyMatrix4(p.matrix)
    } else if (p.position || p.rotation || p.scale) {
      pos.set(...(p.position ?? [0, 0, 0]))
      euler.set(...(p.rotation ?? [0, 0, 0]))
      quat.setFromEuler(euler)
      scl.set(...(p.scale ?? [1, 1, 1]))
      m.compose(pos, quat, scl)
      g.applyMatrix4(m)
    }
    const posAttr = g.getAttribute('position')
    col.set(p.color)
    const colors = new Float32Array(posAttr.count * 3)
    for (let i = 0; i < posAttr.count; i++) {
      colors[i * 3] = col.r
      colors[i * 3 + 1] = col.g
      colors[i * 3 + 2] = col.b
    }
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    baked.push(g)
    if (p.disposeSource) p.geometry.dispose()
  }
  const merged = mergeGeometries(baked, false)
  for (const g of baked) g.dispose()
  if (!merged) throw new Error('mergeColoredParts: incompatible attributes')
  return merged
}
