import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { DayPhase } from './Period'
import type { PilotCost } from './Performance'
import { addMachineDetail } from './Detail'

const root = '/prueba3d/piloto/'
const groups = ['suelo', 'consola', 'asientos', 'equipo', 'tecnologia', 'balcon', 'cristal'] as const
const shadowCasters = new Set<(typeof groups)[number]>(['consola', 'asientos', 'equipo', 'tecnologia'])
/** Groups that are machines or furniture: they get panel lines and edge light. */
const detailed = new Set<(typeof groups)[number]>(['consola', 'equipo', 'tecnologia'])
const labels = {
  suelo: 'Technical floor and conduits',
  consola: 'Console, tactical table, direction and core',
  asientos: 'Seats',
  equipo: 'Holographic stations and accessories',
  tecnologia: 'Racks, local room, video wall and pipes',
  balcon: 'Rest balcony, lamp and plants',
  cristal: 'Vidrio ahumado',
}

/** Baked furniture with no function (world x/y/z boxes). The asset stays intact: triangles are skipped at load. */
const retired: readonly T.Box3[] = ([
  [-9.95, 0, -5.60, -8.05, 2.55, -4.97], // shelf cabinet replaced by the trace carousel
  [-9.45, 0, -2.50, -7.75, 1.12, -1.70], // bench with the loose teal block
  [-6.98, 0, -2.04, -6.13, 1.92, -1.26], // four anonymous black towers
  [-4.32, 0, -4.84, -3.62, 1.92, -4.06],
  [.50, 0, -4.86, 1.40, 1.92, -4.04],
  [1.82, 0, -4.26, 2.68, 1.92, -3.44],
  [-9.55, 0, -.10, -7.65, 1.95, .95], // the old oscilloscope bench: it stands now in the open floor
  [-9.90, 0, .95, -7.10, 1.95, 2.32], // local room: towers, bridge and fence, replaced by the capsules
  [-3.30, 0, -5.30, -1.40, 2.98, -3.40], // compute tower, replaced by the reactor
  [-6.26, 0, .48, -5.34, 1.12, 1.32], // two empty kiosks
  [-4.76, 0, 1.22, -3.86, 1.12, 1.96],
] as const).map(([x0, y0, z0, x1, y1, z1]) => new T.Box3(new T.Vector3(x0, y0, z0), new T.Vector3(x1, y1, z1)))

function retireFurniture(mesh: T.Mesh) {
  const { index } = mesh.geometry
  const position = mesh.geometry.getAttribute('position')
  if (!index) return
  const kept: number[] = []
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
  mesh.updateWorldMatrix(true, false)
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    a.fromBufferAttribute(position, ids[0]).applyMatrix4(mesh.matrixWorld)
    b.fromBufferAttribute(position, ids[1]).applyMatrix4(mesh.matrixWorld)
    c.fromBufferAttribute(position, ids[2]).applyMatrix4(mesh.matrixWorld)
    if (!retired.some(box => box.containsPoint(a) && box.containsPoint(b) && box.containsPoint(c))) kept.push(...ids)
  }
  if (kept.length < index.count) mesh.geometry.setIndex(kept)
}

function textureBytes(texture: T.Texture): number {
  let { width, height } = texture.image
  let bytes = 4 * width * height
  while (texture.generateMipmaps && (width > 1 || height > 1)) {
    width = Math.max(1, width >> 1)
    height = Math.max(1, height >> 1)
    bytes += 4 * width * height
  }
  return bytes
}

export async function loadPilot(excluded: ReadonlySet<string>) {
  const model = (await new GLTFLoader().loadAsync(root + 'piloto.gltf')).scene
  model.userData.dynamic = true
  const owned = new Set<T.Texture>()
  const costs: PilotCost[] = []
  const details: ReturnType<typeof addMachineDetail>[] = []
  const swaps: { id: (typeof groups)[number]; material: T.MeshBasicMaterial; night: T.Texture; day?: T.Texture }[] = []
  const dispose = () => {
    model.traverse(object => {
      if (!(object instanceof T.Mesh)) return
      object.geometry.dispose()
      const materials: T.Material[] = Array.isArray(object.material) ? object.material : [object.material]
      materials.forEach(material => material.dispose())
    })
    owned.forEach(texture => texture.dispose())
    model.removeFromParent()
  }
  const loader = new T.TextureLoader()
  try {
    await Promise.allSettled(groups.map(async id => {
      const node = model.getObjectByName('Pilot_' + id)
      if (!node) {
        if (id === 'tecnologia' || id === 'balcon') return
        throw new Error('Missing pilot geometry: ' + id)
      }
      node.visible = !excluded.has('piloto-' + id)
      const cost = { id, label: labels[id], calls: 0, triangles: 0, textureBytes: 0 }
      costs.push(cost)
      const resident = new Set<T.Texture>()
      const materials: T.MeshBasicMaterial[] = []
      node.traverse(mesh => {
        if (!(mesh instanceof T.Mesh)) return
        if (id === 'tecnologia' || id === 'cristal') retireFurniture(mesh)
        if (shadowCasters.has(id)) mesh.castShadow = true
        if (id === 'cristal' && mesh.material instanceof T.MeshStandardMaterial) {
          mesh.material.color.set('#142230')
          mesh.material.roughness = 0.12
          mesh.material.metalness = 0.64
          mesh.material.transparent = true
          mesh.material.opacity = 0.24
          mesh.material.depthWrite = false
          mesh.material.forceSinglePass = true
        }
        const material = mesh.material
        if (material instanceof T.MeshBasicMaterial && material.map) {
          materials.push(material)
          owned.add(material.map)
          material.toneMapped = false
          if (detailed.has(id)) details.push(addMachineDetail(material))
        }
        let calls = 0, triangles = 0
        mesh.onBeforeRender = renderer => {
          calls = renderer.info.render.calls
          triangles = renderer.info.render.triangles
        }
        mesh.onAfterRender = (renderer, _scene, _camera, _geometry, drawnMaterial) => {
          cost.calls += renderer.info.render.calls - calls
          cost.triangles += renderer.info.render.triangles - triangles
          if (drawnMaterial instanceof T.MeshBasicMaterial && drawnMaterial.map && !resident.has(drawnMaterial.map)) {
            resident.add(drawnMaterial.map)
            cost.textureBytes += textureBytes(drawnMaterial.map)
          }
        }
      })
      if (id === 'cristal' || !node.visible) return
      if (!materials.length) throw new Error('Missing pilot night atlas: ' + id)
      const day = await loader.loadAsync(root + id + '-dia.png')
      day.colorSpace = T.SRGBColorSpace
      day.flipY = false
      owned.add(day)
      for (const material of materials) swaps.push({ id, material, night: material.map!, day })
    })).then(results => {
      for (const result of results) if (result.status === 'rejected') throw result.reason
    })
  } catch (error) {
    dispose()
    throw error
  }
  return {
    model,
    phase(phase: DayPhase) {
      for (const detail of details) detail.setPhase(phase === 'día' || phase === 'amanecer')
      for (const { id, material, night, day } of swaps) {
        if (phase === 'día') {
          material.map = day ?? night
          material.color.set('#ffffff')
        } else if (phase === 'amanecer') {
          material.map = day ?? night
          material.color.set(id === 'balcon' ? '#e8c8b2' : '#dec6b8')
        } else if (phase === 'atardecer') {
          material.map = day ?? night
          material.color.set(id === 'balcon' ? '#d8b2a6' : '#cab0b8')
        } else {
          material.map = night
          material.color.set('#ffffff')
        }
      }
    },
    beginFrame() {
      for (const cost of costs) {
        cost.calls = 0
        cost.triangles = 0
      }
    },
    costs() {
      return costs.map(cost => ({ ...cost }))
    },
    dispose,
  }
}
