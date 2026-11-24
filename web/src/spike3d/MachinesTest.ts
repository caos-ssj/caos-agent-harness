import * as T from 'three'
import type { OfficeLab, Task } from '../api'
import { mergeBakedGeometries, type ColoredGeometryPart } from './Batch'
import { agentName, matches, mutationScore } from './labData'
import { glassMaterial, lit, machineKit, mono, part, type MachineMaterials } from './Machines'

const oct = (top: number, bottom: number, h: number) => new T.CylinderGeometry(top, bottom, h, 8)
const FLAT: [number, number, number] = [Math.PI / 2, 0, 0]
const FLAT8: [number, number, number] = [Math.PI / 2, 0, Math.PI / 8]

// --- Mutation: genome column -------------------------------------------------------------

const GROUP_COLOR: Record<string, string> = { pipeline: '#6EE7B7', board: '#5CE1E6', router: '#A78BFA' }
/** An escaped mutation: a hole in the column. Amber stays reserved for "needs you". */
const ESCAPED = '#F87171'
const MAX_BEADS = 64

/** Two strands and one bead per mutation in the report. Caught: a solid bead. Escaped: an open ring. No report: no beads. */
export function createGenome(parent: T.Group, anchor: T.Vector3, shared: MachineMaterials) {
  const kit = machineKit(parent, 'caos-mutation-chamber', anchor.toArray())
  kit.add(mergeBakedGeometries([
    part(oct(.98, 1.08, .10), [0, .05, 0]), part(oct(.78, .88, .10), [0, .15, 0]), part(oct(.46, .62, .16), [0, .28, 0]),
    part(new T.TorusGeometry(.52, .045, 4, 8), [0, 2.62, 0], FLAT8),
  ]), shared.obsidianMat, true)
  kit.add(mergeBakedGeometries([
    part(oct(.79, .79, .014), [0, .207, 0]), part(new T.TorusGeometry(.50, .009, 5, 48), [0, 2.58, 0], FLAT),
  ]), shared.silverHighlight)
  kit.light([
    lit(new T.TorusGeometry(.93, .011, 5, 8), '#6EE7B7', [0, .104, 0], FLAT8),
    lit(new T.TorusGeometry(.47, .010, 6, 48), '#BFF5DD', [0, .37, 0], FLAT),
    lit(new T.TorusGeometry(.49, .010, 6, 48), '#BFF5DD', [0, 2.56, 0], FLAT),
  ])
  kit.add(new T.CylinderGeometry(.50, .50, 2.18, 40, 1, true), kit.own.keep(glassMaterial())).position.y = 1.47
  kit.group.children[kit.group.children.length - 1].renderOrder = 3

  const turn = new T.Group()
  turn.userData.dynamic = true
  kit.group.add(turn)
  const Y0 = .46, Y1 = 2.46, R = .30, TURNS = 1.6
  const at = (f: number, side: number) => {
    const a = f * Math.PI * 2 * TURNS + side * Math.PI
    return new T.Vector3(Math.cos(a) * R, Y0 + (Y1 - Y0) * f, Math.sin(a) * R)
  }
  const strands: ColoredGeometryPart[] = [0, 1].map(side => lit(
    new T.TubeGeometry(new T.CatmullRomCurve3(Array.from({ length: 49 }, (_, i) => at(i / 48, side))), 96, .014, 7), '#ffffff', [0, 0, 0],
  ))
  const strandMaterial = kit.own.keep(new T.MeshBasicMaterial({ color: '#2F7F6A', toneMapped: false }))
  const strand = new T.Mesh(kit.own.keep(mergeBakedGeometries(strands)), strandMaterial)
  strand.userData.dynamic = true
  turn.add(strand)
  const rungs = kit.instances(new T.CylinderGeometry(.006, .006, R * 2, 5).rotateZ(Math.PI / 2), new T.MeshBasicMaterial({ toneMapped: false }), MAX_BEADS)
  const beads = kit.instances(new T.IcosahedronGeometry(.058, 1), new T.MeshBasicMaterial({ toneMapped: false }), MAX_BEADS)
  const rings = kit.instances(new T.TorusGeometry(.082, .015, 6, 24), new T.MeshBasicMaterial({ toneMapped: false }), MAX_BEADS)
  turn.add(rungs, beads, rings)
  const dummy = new T.Object3D()
  const tint = new T.Color()
  const plate = kit.plate([1.16, .40], [Math.sin(.72) * .93, .40, Math.cos(.72) * .93], [-.62, .72, 0], 696)
  const hitMesh = kit.hit('caos-mutation-hit', [1.7, 2.7, 1.7], [0, 1.35, 0])
  let signature = ''

  return {
    hitMesh,
    update(elapsed: number, lab: OfficeLab | null, reducedMotion: boolean) {
      const items = lab?.mutation.total ? lab.mutation.items.slice(0, MAX_BEADS) : []
      const sig = `${lab === null ? 'unread' : ''}|${lab?.mutation.caught}/${lab?.mutation.total}|${lab?.tests.pytest_count}|${items.map(i => i.status[0] + i.group[0]).join('')}`
      if (sig !== signature) {
        signature = sig
        const escaped = items.filter(i => i.status !== 'detectada').length
        strandMaterial.color.set(items.length ? '#4FC3A1' : '#274D4B')
        beads.count = rings.count = rungs.count = items.length
        items.forEach((item, i) => {
          const f = (i + .5) / items.length
          const caught = item.status === 'detectada'
          const color = caught ? GROUP_COLOR[item.group] ?? '#6EE7B7' : ESCAPED
          const p = at(f, i % 2)
          dummy.position.copy(p)
          dummy.rotation.set(0, -f * Math.PI * 2 * TURNS, 0)
          dummy.scale.setScalar(caught ? 1 : .0001)
          dummy.updateMatrix()
          beads.setMatrixAt(i, dummy.matrix)
          beads.setColorAt(i, tint.set(color))
          dummy.scale.setScalar(caught ? .0001 : 1.35)
          dummy.updateMatrix()
          rings.setMatrixAt(i, dummy.matrix)
          rings.setColorAt(i, tint.set(color))
          dummy.position.set(0, p.y, 0)
          dummy.scale.set(caught ? 1 : .0001, 1, 1)
          dummy.updateMatrix()
          rungs.setMatrixAt(i, dummy.matrix)
          rungs.setColorAt(i, tint.set(color).multiplyScalar(.34))
        })
        for (const mesh of [beads, rings, rungs]) {
          mesh.visible = items.length > 0
          mesh.instanceMatrix.needsUpdate = true
          mesh.instanceColor!.needsUpdate = true
        }
        plate(sig, (c, w) => {
          c.fillStyle = escaped ? ESCAPED : '#6EE7B7'
          c.fillRect(0, 0, w, 8)
          c.fillStyle = '#EDEAE5'
          c.font = mono(700, 92)
          c.fillText(items.length ? mutationScore(lab) : '—', 26, 112)
          c.font = mono(600, 34)
          c.fillStyle = '#C9D3DE'
          const line = items.length ? (escaped ? `${escaped} escaped` : 'all caught') : lab === null ? 'not read' : 'no report yet'
          c.textAlign = 'right'
          c.fillText(line, w - 26, 72)
          if (lab?.tests.pytest_count) c.fillText(`${lab.tests.pytest_count} tests`, w - 26, 116)
          c.textAlign = 'left'
          c.font = mono(600, 28)
          const g = lab?.mutation.groups
          if (items.length && g) {
            let x = 26
            for (const name of ['pipeline', 'board', 'router'] as const) {
              c.fillStyle = GROUP_COLOR[name]
              c.fillRect(x, 182, 18, 18)
              c.fillStyle = '#C9D3DE'
              const text = `${name} ${g[name]}`
              c.fillText(text, x + 28, 202)
              x += c.measureText(text).width + 54
            }
          } else {
            c.fillStyle = '#C9D3DE'
            c.fillText('One bead per planted fault', 26, 202)
          }
        })
      }
      // The column turns only when there is a report to read
      turn.rotation.y = reducedMotion || !items.length ? .5 : elapsed * .22
    },
    dispose: kit.own.dispose,
  }
}

// --- A/B: twin arena ---------------------------------------------------------------------

const SIDES = [{ x: -.50, color: '#5CE1E6' }, { x: .50, color: '#EBD3BB' }] as const
const HEIGHT = 1.62

/** How far a side of the match has got. The steps are the board's own states, not a score. */
export function sideStage(task: Task | null): { step: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!task || task.state === 'discarded') return { step: 0, label: task ? 'discarded' : '—' }
  if (task.state === 'ok') return { step: 4, label: 'accepted' }
  if (task.state === 'redo') return { step: 2, label: 'returned' }
  if (task.delivered || task.state === 'to_review' || task.state === 'verify') return { step: 3, label: 'delivered' }
  if (task.status === 'sending') return { step: 2, label: 'running' }
  return { step: 1, label: 'queued' }
}

/** Two light columns, one per side of the last match. Four marks: queued, running, delivered, accepted. */
export function createArena(parent: T.Group, at: readonly [number, number, number], shared: MachineMaterials) {
  const kit = machineKit(parent, 'caos-ab-arena', at)
  const dark = [
    part(new T.CylinderGeometry(.98, 1.06, .10, 8).scale(1.12, 1, .74), [0, .05, 0]),
    part(new T.CylinderGeometry(.82, .90, .10, 8).scale(1.12, 1, .70), [0, .15, 0]),
  ]
  const silver: ReturnType<typeof part>[] = []
  const glass: ReturnType<typeof part>[] = []
  const light: ColoredGeometryPart[] = [
    lit(new T.BoxGeometry(.014, .012, .86), '#F4F1EC', [0, .206, 0]),
    lit(new T.TorusGeometry(.93, .011, 5, 8).rotateX(Math.PI / 2).rotateY(Math.PI / 8).scale(1.12, 1, .74), '#5CE1E6', [0, .104, 0]),
  ]
  for (const { x, color } of SIDES) {
    dark.push(part(oct(.30, .37, .22), [x, .31, 0]), part(new T.TorusGeometry(.235, .030, 4, 8), [x, .44 + HEIGHT + .02, 0], FLAT8))
    silver.push(part(new T.CylinderGeometry(.27, .27, .016, 32), [x, .428, 0]))
    glass.push(part(new T.CylinderGeometry(.215, .215, HEIGHT, 32, 1, true), [x, .44 + HEIGHT / 2, 0]))
    light.push(lit(new T.TorusGeometry(.235, .009, 6, 40), color, [x, .445, 0], FLAT), lit(new T.TorusGeometry(.215, .008, 6, 40), color, [x, .43 + HEIGHT, 0], FLAT))
    for (let k = 1; k <= 4; k++) light.push(lit(new T.BoxGeometry(k === 4 ? .13 : .075, .010, .010), color, [x + Math.sign(x) * .29, .44 + HEIGHT * k / 4 - .006, 0]))
  }
  kit.add(mergeBakedGeometries(dark), shared.obsidianMat, true)
  kit.add(mergeBakedGeometries(silver), shared.silverHighlight)
  kit.light(light)
  const tube = kit.add(mergeBakedGeometries(glass), kit.own.keep(glassMaterial()))
  tube.renderOrder = 3
  const columnGeometry = mergeBakedGeometries(SIDES.map(({ x }) => part(new T.CylinderGeometry(.15, .15, HEIGHT, 28, 1, true), [x, .44 + HEIGHT / 2, 0])))
  const column = kit.add(columnGeometry, kit.own.keep(new T.ShaderMaterial({
    uniforms: { clock: { value: 0 }, level: { value: new T.Vector2() }, moving: { value: new T.Vector2() } },
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, forceSinglePass: true, toneMapped: false,
    vertexShader: `
      varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main() { vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      uniform float clock; uniform vec2 level; uniform vec2 moving; varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main() {
        bool right = vP.x > 0.;
        float l = right ? level.y : level.x;
        float m = right ? moving.y : moving.x;
        float y = (vP.y - .44) / ${HEIGHT.toFixed(2)};
        if (y > l) discard;
        vec3 color = right ? vec3(.92, .83, .73) : vec3(.36, .88, .95);
        float edge = pow(1. - abs(dot(normalize(vN), normalize(vV))), 1.5);
        float band = .5 + .5 * sin(vP.y * 26. - clock * 6. * m);
        float top = smoothstep(.05, 0., l - y);
        gl_FragColor = vec4(color * (.85 + top), (.34 + .45 * edge) * (.72 + .28 * band) + .6 * top);
        #include <colorspace_fragment>
      }`,
  })))
  column.userData.dynamic = true
  column.renderOrder = 2
  const uniforms = (column.material as T.ShaderMaterial).uniforms
  const plates = SIDES.map(({ x }) => kit.plate([.72, .27], [x * .92, .33, .60], [-.62, 0, 0], 512))
  const hitMesh = kit.hit('caos-analysis-table-hit', [1.9, 2.2, 1.2], [0, 1.1, 0])
  const shown = new T.Vector2()

  return {
    hitMesh,
    update(elapsed: number, tasks: readonly Task[], reducedMotion: boolean) {
      const match = matches(tasks)[0] ?? null
      const sides = match ? [match.a, match.b] : [null, null]
      uniforms.clock.value = reducedMotion ? 0 : elapsed
      sides.forEach((task, i) => {
        const stage = sideStage(task)
        const target = stage.step / 4
        const key = i ? 'y' : 'x'
        shown[key] = reducedMotion ? target : shown[key] + (target - shown[key]) * .06
        uniforms.level.value[key] = shown[key]
        uniforms.moving.value[key] = stage.step === 2 && task?.state !== 'redo' ? 1 : 0
        plates[i](`${task?.id}|${stage.label}|${task?.agent ?? task?.queue}`, (c, w) => {
          c.fillStyle = SIDES[i].color
          c.fillRect(0, 0, w, 7)
          c.font = mono(700, 46)
          c.fillStyle = '#EDEAE5'
          c.fillText(task ? `${i ? 'B' : 'A'} ${agentName(task.agent ?? task.queue)}` : `SIDE ${i ? 'B' : 'A'}`, 22, 70, 468)
          c.font = mono(600, 38)
          c.fillStyle = SIDES[i].color
          c.fillText(task ? stage.label : 'no match yet', 22, 138, 468)
        })
      })
    },
    dispose: kit.own.dispose,
  }
}
