import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { cast, queues, type CastMember, type Queue } from './Cast'
import { mergeColoredParts, type ColoredGeometryPart } from './Batch'
import { routineInstrument } from './Life'

const directory = '/prueba3d/personajes'
type Rest = { rotation?: number[]; translation?: number[] }
type ClipData = { rest: Record<string, Rest>; clips: Record<string, Record<string, [number[], number[]]>> }
const loader = new GLTFLoader()
const mat = (color: string, metalness = 0) => new T.MeshStandardMaterial({ color, roughness: .68, metalness })

const unitBoxGeo = new T.BoxGeometry(1, 1, 1)
function makeLuminousVertexMat(roughness: number, metalness: number) {
  const m = new T.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness, metalness })
  m.customProgramCacheKey = () => `luminous-vcol-${roughness}-${metalness}`
  m.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `
      #include <emissivemap_fragment>
      float vPeak = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
      float vSat = vPeak - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
      float glowMask = smoothstep(0.32, 0.68, vPeak) * smoothstep(0.08, 0.35, vSat);
      totalEmissiveRadiance += diffuseColor.rgb * (glowMask * 0.58);
      `,
    )
  }
  return m
}
const roleMat = makeLuminousVertexMat(0.28, 0.58)
const handoffMat = makeLuminousVertexMat(0.24, 0.64)
const claudeGlassGeo = new T.BoxGeometry(.294, .184, .008)
const claudeGlassMat = new T.MeshBasicMaterial({ color: '#6ee7f8' })
const facePropsMat = new T.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.68, metalness: 0.16 })
const chestMat = new T.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.68, metalness: 0.10 })
const roleGeoCache = new Map<string, T.BufferGeometry>()

function roleObject(queue: Queue, accent: string) {
  const group = new T.Group()
  const cacheKey = `${queue}|${accent}|v2`
  let mergedGeo = roleGeoCache.get(cacheKey)
  if (!mergedGeo) {
    const obsidian = '#141822'
    const silver = '#B8C0CC'
    const champagne = '#EBD3BB'
    const cyan = '#5CE1E6'
    const parts: ColoredGeometryPart[] = []
    const addPartBox = (
      size: [number, number, number],
      pos: [number, number, number],
      color: string,
      rotation?: [number, number, number],
    ) => {
      parts.push({ geometry: unitBoxGeo, position: pos, rotation, scale: size, color })
    }
    if (queue === 'claude') {
      // Kira · Holo-Command Deck Orbital (beveled chassis + inclined glass + dual astrolabe rings + floating core)
      addPartBox([.34, .022, .23], [0, .012, 0], obsidian)
      addPartBox([.35, .006, .24], [0, .024, 0], silver)
      addPartBox([.30, .008, .18], [0, .028, -.01], accent)
      addPartBox([.33, .221, .016], [0, .131, .103], obsidian, [-.2, 0, 0])
      // Lateral holo-astrolabe projector emitter
      parts.push({
        geometry: new T.TorusGeometry(.052, .006, 6, 18),
        position: [.13, .095, -.03],
        rotation: [Math.PI / 3, .4, 0],
        color: accent,
        disposeSource: true,
      })
      parts.push({
        geometry: new T.TorusGeometry(.038, .005, 6, 16),
        position: [.13, .095, -.03],
        rotation: [-Math.PI / 4, -.3, .5],
        color: champagne,
        disposeSource: true,
      })
      parts.push({
        geometry: new T.OctahedronGeometry(.018, 0),
        position: [.13, .095, -.03],
        color: cyan,
        disposeSource: true,
      })
    } else if (queue === 'person') {
      // Tú (Director) · Consola Biométrica de Compuerta (Gate Approval Deck + floating seal ring)
      addPartBox([.34, .024, .23], [0, .012, 0], obsidian)
      addPartBox([.35, .006, .24], [0, .025, 0], silver)
      addPartBox([.22, .008, .15], [-.04, .029, 0], champagne)
      parts.push({
        geometry: new T.TorusGeometry(.054, .007, 6, 20),
        position: [.10, .042, 0],
        rotation: [-Math.PI / 2, 0, 0],
        color: champagne,
        disposeSource: true,
      })
      parts.push({
        geometry: new T.OctahedronGeometry(.024, 0),
        position: [.10, .082, 0],
        color: cyan,
        disposeSource: true,
      })
    } else if (queue === 'pickle') {
      // Lía · Calibrador Cuántico de Mutaciones (precision stage + silver micrometer arm + emerald laser ring + crystal node)
      addPartBox([.26, .020, .19], [0, .010, 0], obsidian)
      addPartBox([.27, .005, .20], [0, .021, 0], silver)
      addPartBox([.024, .115, .024], [-.095, .068, -.05], silver)
      addPartBox([.125, .016, .022], [-.04, .122, -.05], silver)
      parts.push({
        geometry: new T.TorusGeometry(.068, .009, 7, 20),
        position: [.035, .092, 0],
        rotation: [-Math.PI / 2, 0, 0],
        color: accent,
        disposeSource: true,
      })
      addPartBox([.11, .003, .003], [.035, .092, 0], champagne)
      addPartBox([.003, .003, .11], [.035, .092, 0], champagne)
      parts.push({
        geometry: new T.OctahedronGeometry(.026, 0),
        position: [.035, .052, 0],
        color: accent,
        disposeSource: true,
      })
    } else if (queue === 'codex') {
      // Orión · Analizador Lógico Cuántico & Osciloscopio de Puesto
      addPartBox([.27, .11, .15], [0, .055, 0], obsidian)
      addPartBox([.275, .012, .156], [0, .112, 0], silver)
      addPartBox([.23, .068, .010], [0, .062, .074], accent)
      addPartBox([.095, .022, .026], [0, .142, 0], silver)
      addPartBox([.018, .032, .024], [-.046, .126, 0], silver)
      addPartBox([.018, .032, .024], [.046, .126, 0], silver)
      parts.push({
        geometry: new T.TorusGeometry(.044, .008, 6, 16),
        position: [-.165, .056, .04],
        rotation: [Math.PI / 3, .2, 0],
        color: accent,
        disposeSource: true,
      })
      addPartBox([.018, .016, .13], [-.165, .034, -.03], champagne)
    } else if (queue === 'opencode') {
      // Nova · Escáner LiDAR & Prisma Óptico de Trazas
      addPartBox([.26, .024, .24], [0, .012, 0], obsidian)
      addPartBox([.27, .006, .25], [0, .025, 0], silver)
      parts.push({
        geometry: new T.TorusGeometry(.066, .007, 6, 20),
        position: [0, .036, 0],
        rotation: [-Math.PI / 2, 0, 0],
        color: accent,
        disposeSource: true,
      })
      parts.push({
        geometry: new T.OctahedronGeometry(.038, 0),
        position: [0, .096, 0],
        color: accent,
        disposeSource: true,
      })
      parts.push({
        geometry: new T.TorusGeometry(.054, .005, 6, 18),
        position: [0, .096, 0],
        rotation: [Math.PI / 4, .4, 0],
        color: cyan,
        disposeSource: true,
      })
      addPartBox([.008, .12, .008], [0, .072, 0], champagne)
    } else if (queue === 'agy') {
      // Teo · Tableta Holográfica Spatial-UI con stylus óptico y 3 prismas cromáticos flotantes
      addPartBox([.27, .020, .28], [0, .010, 0], obsidian)
      addPartBox([.24, .014, .25], [0, .036, 0], silver, [.14, 0, 0])
      addPartBox([.21, .008, .22], [0, .045, .004], accent, [.14, 0, 0])
      addPartBox([.014, .014, .185], [.145, .032, 0], champagne, [0, .22, 0])
      for (const [idx, dx] of [-.055, 0, .055].entries()) {
        parts.push({
          geometry: new T.OctahedronGeometry(.017, 0),
          position: [dx, .092 + (idx % 2) * .014, 0],
          color: idx === 0 ? cyan : idx === 1 ? accent : champagne,
          disposeSource: true,
        })
      }
    } else {
      // Max (haiku) · Sintetizador / Cronógrafo de Pulsos con matriz de barras y anillo toroidal
      addPartBox([.26, .026, .24], [0, .013, 0], obsidian)
      addPartBox([.27, .006, .25], [0, .027, 0], silver)
      for (let b = 0; b < 5; b++) {
        const bh = .035 + ((b * 3 + 2) % 4) * .018
        addPartBox([.020, bh, .020], [-.068 + b * .034, .028 + bh / 2, -.03], b % 2 === 0 ? accent : cyan)
      }
      parts.push({
        geometry: new T.TorusGeometry(.048, .007, 6, 18),
        position: [.06, .062, .05],
        rotation: [-Math.PI / 3, 0, 0],
        color: accent,
        disposeSource: true,
      })
    }
    mergedGeo = mergeColoredParts(parts)
    roleGeoCache.set(cacheKey, mergedGeo)
  }
  const propMesh = new T.Mesh(mergedGeo, roleMat)
  propMesh.castShadow = true
  propMesh.receiveShadow = true
  group.add(propMesh)
  if (queue === 'claude') {
    const glass = new T.Mesh(claudeGlassGeo, claudeGlassMat)
    glass.position.set(0, .134, .088)
    glass.rotation.x = -.2
    glass.castShadow = true
    glass.receiveShadow = true
    group.add(glass)
  }
  return group
}

function makeHandoffDocument(accent: string) {
  const folder = new T.Group()
  // Futuristic Optical Data Cartridge / Slate instead of paper folder (1 merged mesh, 0 extra draw calls)
  const geo = mergeColoredParts([
    { geometry: unitBoxGeo, position: [0, 0, 0], scale: [0.23, 0.014, 0.29], color: '#141822' },
    { geometry: unitBoxGeo, position: [-0.112, 0.008, 0], scale: [0.014, 0.020, 0.24], color: '#C4CBD6' },
    { geometry: unitBoxGeo, position: [0.112, 0.008, 0], scale: [0.014, 0.020, 0.24], color: '#C4CBD6' },
    { geometry: unitBoxGeo, position: [0, 0.011, 0], scale: [0.18, 0.008, 0.23], color: accent },
    { geometry: unitBoxGeo, position: [0, 0.017, 0.07], scale: [0.15, 0.005, 0.022], color: '#EBD3BB' },
    { geometry: unitBoxGeo, position: [0, 0.017, -0.05], scale: [0.15, 0.005, 0.014], color: '#5CE1E6' },
  ])
  const mesh = new T.Mesh(geo, handoffMat)
  mesh.castShadow = false
  mesh.receiveShadow = true
  folder.add(mesh)
  folder.visible = false
  return folder
}

export const deskObject = (queue: Queue) => roleObject(queue, cast[queue].accent)

// The body and its normals are kept intact. Shape varies on the rig container,
// and the shirt edge is painted continuously in the mesh's rest coordinates.
const proportions: Record<Queue, [width: number, height: number, depth: number]> = {
  claude: [.82, .96, .88], opencode: [.88, .90, .95], pickle: [.82, 1.02, .85],
  agy: [.82, .94, .92], haiku: [.83, 1.03, .86], codex: [.89, 1.08, .93],
  person: [.92, .93, .95],
}

function clothing(member: CastMember, girl: boolean) {
  const material = new T.MeshStandardMaterial({ roughness: .78 })
  material.customProgramCacheKey = () => 'office-clothing-v3'
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      skinTone: { value: new T.Color(member.skin) },
      jacketTone: { value: new T.Color(member.jacket) },
      accentTone: { value: new T.Color(member.accent) },
      sleevesEnd: { value: girl ? .688 : .77 },
      neckLevel: { value: girl ? 1.50 : 1.552 },
    })
    shader.vertexShader = 'varying vec3 restPosition;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nrestPosition = position;')
    shader.fragmentShader = `
      varying vec3 restPosition;
      uniform vec3 skinTone, jacketTone, accentTone;
      uniform float sleevesEnd, neckLevel;
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', `
      #include <color_fragment>
      float x = abs(restPosition.x);
      float y = restPosition.y;
      float z = restPosition.z;
      float band = smoothstep(sleevesEnd - .120, sleevesEnd - .112, x)
        * (1.0 - smoothstep(sleevesEnd - .055, sleevesEnd - .048, x));
      float lapelAccent = smoothstep(.022, .052, x) * (1.0 - smoothstep(.062, .078, x))
        * smoothstep(1.18, 1.48, y) * smoothstep(.07, .105, z);
      float neckline = neckLevel + .048 * smoothstep(.016, .08, x);
      float collar = smoothstep(neckline - .006, neckline + .006, y)
        * (1.0 - smoothstep(.083, .111, x));
      float skin = max(max(smoothstep(sleevesEnd - .006, sleevesEnd + .006, x), collar), smoothstep(neckLevel + .084, neckLevel + .094, y));
      vec3 suit = mix(jacketTone * 1.16, accentTone, clamp(band + lapelAccent * 0.85, 0.0, 1.0));
      suit = mix(vec3(.028, .038, .058), suit, smoothstep(.955, .968, y));
      suit = mix(vec3(.014, .020, .034), suit, smoothstep(.080, .086, y));
      float seam = (1.0 - smoothstep(.006, .012, x)) * smoothstep(.065, .10, z)
        * smoothstep(1.02, 1.09, y) * (1.0 - smoothstep(neckLevel-.02, neckLevel, y));
      suit = mix(suit, jacketTone * .54, seam * .7);
      diffuseColor.rgb *= mix(suit, skinTone, skin);
    `)
      .replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      float rimFresnel = pow(1.0 - clamp(abs(normal.z), 0.0, 1.0), 2.25) * smoothstep(0.75, 1.55, restPosition.y);
      float screenBounce = smoothstep(0.01, 0.11, restPosition.z) * smoothstep(1.02, 1.66, restPosition.y);
      totalEmissiveRadiance += accentTone * (rimFresnel * 0.24 + screenBounce * 0.10) * (1.0 - skin);
    `)
  }
  return material
}

function decorate(model: T.Group, member: CastMember, hair: T.Group, queue: Queue) {
  const girl = member.base === 'adulta'
  const chest = girl ? 1.30 : 1.35
  const eyes = girl ? 1.657 : 1.702
  model.traverse(obj => {
    if (!(obj instanceof T.SkinnedMesh)) return
    const name = obj.name.toLowerCase()
    if (name.includes('eyebrow')) {
      obj.material = mat(member.hairColor)
      return
    }
    if (name.includes('eyes')) {
      obj.material = mat('#dce0df')
      return
    }
    obj.frustumCulled = false
    obj.material = clothing(member, girl)
  })
  const head = model.getObjectByName('Head')!
  const face = new T.Group()
  model.add(face)
  face.add(hair)
  const hairMat = mat(member.hairColor)
  hair.traverse(obj => { if (obj instanceof T.Mesh) obj.material = hairMat })

  const blackHex = '#232639'
  const faceParts: ColoredGeometryPart[] = []
  if (queue === 'claude') {
    faceParts.push({ geometry: unitBoxGeo, position: [.069, eyes + .075, .07], rotation: [0, 0, -.38], scale: [.069, .012, .019], color: member.accent })
    for (const x of [-.034, .034]) {
      for (const dy of [-.024, .015]) faceParts.push({ geometry: unitBoxGeo, position: [x, eyes + dy, .096], scale: [.057, .007, .008], color: blackHex })
      for (const dx of [-.03, .03]) faceParts.push({ geometry: unitBoxGeo, position: [x + dx, eyes - .005, .096], scale: [.006, .044, .008], color: blackHex })
    }
    faceParts.push({ geometry: unitBoxGeo, position: [0, eyes + .003, .102], scale: [.024, .007, .008], color: blackHex })
  }
  for (const x of [-.030, .030]) {
    faceParts.push({
      geometry: new T.SphereGeometry(.0075, 8, 6),
      position: [x, eyes, girl ? .078 : .086],
      scale: [1, 1, .65],
      color: blackHex,
      disposeSource: true,
    })
  }
  if (queue === 'codex') {
    faceParts.push({ geometry: unitBoxGeo, position: [0, 1.808, -.03], rotation: [.13, 0, 0], scale: [.155, .02, .07], color: member.accent })
  }
  const facePropsMesh = new T.Mesh(mergeColoredParts(faceParts), facePropsMat)
  facePropsMesh.castShadow = queue === 'claude' || queue === 'codex'
  facePropsMesh.receiveShadow = true
  face.add(facePropsMesh)
  model.updateMatrixWorld(true)
  head.attach(face)

  const chestParts: ColoredGeometryPart[] = []
  for (const sign of [-1, 1]) {
    chestParts.push({
      geometry: unitBoxGeo,
      position: [.044 * sign, chest + .065, girl ? .098 : .102],
      rotation: [0, 0, .32 * sign],
      scale: [.019, .145, .012],
      color: '#768393',
    })
  }
  chestParts.push({
    geometry: unitBoxGeo,
    position: [0, chest, girl ? .106 : .109],
    scale: [.018, .118, .012],
    color: member.accent,
  })
  const chestMesh = new T.Mesh(mergeColoredParts(chestParts), chestMat)
  chestMesh.castShadow = true
  chestMesh.receiveShadow = true
  model.add(chestMesh)
  model.updateMatrixWorld(true)
  model.getObjectByName('spine_03')?.attach(chestMesh)
}

function createClips(model: T.Group, animation: ClipData) {
  return Object.entries(animation.clips).map(([name, tracks]) => {
    const converted: T.KeyframeTrack[] = []
    const input = new T.Quaternion(), target = new T.Quaternion(), inverse = new T.Quaternion()
    let maxTime = 0.1
    for (const [times] of Object.values(tracks)) {
      if (times.length > 0) maxTime = Math.max(maxTime, times[times.length - 1])
    }
    for (const [path, [times, values]] of Object.entries(tracks)) {
      const [jointName, channel] = path.split('.') as [string, 'rotation' | 'translation']
      const bone = model.getObjectByName(jointName)
      if (!bone) continue
      if (channel === 'rotation') {
        inverse.fromArray(animation.rest[jointName]?.rotation ?? [0, 0, 0, 1]).invert()
        const output: number[] = []
        for (let i = 0; i < values.length; i += 4) {
          input.fromArray(values, i)
          target.copy(bone.quaternion).multiply(inverse).multiply(input).normalize()
          output.push(...target.toArray())
        }
        const trackTimes = times.length === 1 ? [0, maxTime] : times
        const trackOutput = times.length === 1 ? [...output, ...output] : output
        converted.push(new T.QuaternionKeyframeTrack(jointName + '.quaternion', trackTimes, trackOutput))
      } else {
        const rest = animation.rest[jointName]?.translation ?? [0, 0, 0]
        const current = bone.position.toArray()
        const mapped = values.map((v, i) => v - rest[i % 3] + current[i % 3])
        const trackTimes = times.length === 1 ? [0, maxTime] : times
        const trackValues = times.length === 1 ? [...mapped, ...mapped] : mapped
        converted.push(new T.VectorKeyframeTrack(jointName + '.position', trackTimes, trackValues))
      }
    }
    return [name, new T.AnimationClip(name, -1, converted)] as const
  })
}

export type Figure = ReturnType<typeof makeFigure>
function makeFigure(queue: Queue, body: T.Group, hair: T.Group, animation: ClipData) {
  const model = clone(body) as T.Group
  model.traverse(obj => {
    obj.userData.restQuat = obj.quaternion.clone()
    obj.userData.restPos = obj.position.clone()
  })
  const member = cast[queue]
  decorate(model, member, clone(hair) as T.Group, queue)
  const root = new T.Group()
  root.add(model)
  root.userData.queue = queue
  model.scale.fromArray(proportions[queue]).multiplyScalar(member.base === 'adulta' ? .662 : .675)
  const carry = deskObject(queue)
  carry.scale.setScalar(.63)
  carry.position.set(.015, .067, .005)
  carry.rotation.set(Math.PI / 2, 0, .3)
  model.getObjectByName('hand_l')?.add(carry)
  const instrument = routineInstrument(queue)
  instrument.visible = false
  model.getObjectByName('hand_r')?.add(instrument)
  const handoffProp = makeHandoffDocument(member.accent)
  handoffProp.position.set(.01, .08, .02)
  handoffProp.rotation.set(Math.PI * 0.42, 0.2, 0)
  model.getObjectByName('hand_r')?.add(handoffProp)
  const animationMixer = new T.AnimationMixer(model)
  const actions = Object.fromEntries(createClips(model, animation).map(([name, clip]) => [name, animationMixer.clipAction(clip)]))
  for (const name of ['Sitting_Enter', 'Sitting_Exit', 'Interact', 'PickUp_Table']) {
    actions[name]?.setLoop(T.LoopOnce, 1)
    actions[name].clampWhenFinished = true
  }
  const bones: Array<{ obj: T.Object3D; quat: T.Quaternion; pos: T.Vector3 }> = []
  model.traverse(obj => {
    if ((obj as T.Bone).isBone) {
      bones.push({ obj, quat: obj.quaternion.clone(), pos: obj.position.clone() })
    }
  })
  const captureClipPose = () => {
    for (const b of bones) {
      b.quat.copy(b.obj.quaternion)
      b.pos.copy(b.obj.position)
    }
  }
  const restoreClipPose = () => {
    for (const b of bones) {
      b.obj.quaternion.copy(b.quat)
      b.obj.position.copy(b.pos)
    }
  }
  return { root, model, animationMixer, actions, carry, instrument, handoffProp, active: '', captureClipPose, restoreClipPose }
}

export async function loadFigures() {
  const hairs = [...new Set(queues.map(q => cast[q].hair))]
  const [female, male, loadedHairs, animation] = await Promise.all([
    loader.loadAsync(directory + '/adulta.glb'),
    loader.loadAsync(directory + '/adulto.glb'),
    Promise.all(hairs.map(name => loader.loadAsync(directory + '/' + name + '.glb'))),
    fetch(directory + '/clips.json').then(r => {
      if (!r.ok) throw new Error('Could not load the animations')
      return r.json() as Promise<ClipData>
    }),
  ])
  return Object.fromEntries(queues.map(queue => {
    const member = cast[queue]
    return [queue, makeFigure(queue, member.base === 'adulta' ? female.scene : male.scene,
      loadedHairs[hairs.indexOf(member.hair)].scene, animation)]
  })) as Record<Queue, Figure>
}
