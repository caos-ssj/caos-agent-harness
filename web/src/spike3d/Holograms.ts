import * as T from 'three'
import type { OfficeOrchestration, Task } from '../api'
import { cast, poses, queues, type FigureState, type Queue } from './Cast'
import { consoleCenter } from './LabLayout'

export function makeOrchestrationRing(parent: T.Group) {
  const group = new T.Group()
  const material = new T.LineBasicMaterial({ color: '#c1e3f5', transparent: true, opacity: .85, depthWrite: false,
    blending: T.AdditiveBlending })
  const values = new Float32Array(420)
  const colors = new Float32Array(420)
  const geo = new T.BufferGeometry()
  const position = new T.BufferAttribute(values, 3)
  const color = new T.BufferAttribute(colors, 3)
  geo.setAttribute('position', position)
  geo.setAttribute('color', color)
  material.vertexColors = true
  const lines = new T.LineSegments(geo, material)
  lines.frustumCulled = false
  group.add(lines)
  const bands: T.Mesh[] = []
  for (let i = 0; i < 3; i++) {
    const band = new T.Mesh(new T.RingGeometry(1.24 - i * .055, 1.272 - i * .055, 40, 1,
      i * Math.PI * 2 / 3 + .12, 2.05),
    new T.MeshBasicMaterial({ color: i === 0 ? '#ebd3bb' : i === 1 ? '#5ce1e6' : '#80bfd6', transparent: true, opacity: .66 - i * .12,
      depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, forceSinglePass: true }))
    band.rotation.x = -Math.PI / 2
    band.position.set(consoleCenter[0], 1.10 + i * .018, consoleCenter[2])
    group.add(band)
    bands.push(band)
  }
  group.visible = false
  parent.add(group)
  let active = false
  const colorValue = new T.Color(), white = new T.Color('#ebd3bb')
  return {
    update(runs: OfficeOrchestration[]) {
      active = group.visible = runs.length > 0
      let index = 0
      const segment = (a: readonly number[], b: readonly number[], c: T.Color) => {
        if (index * 3 + 5 >= values.length) return
        values.set(a, index * 3); values.set(b, index * 3 + 3)
        colors.set([c.r, c.g, c.b, c.r, c.g, c.b], index * 3)
        index += 2
      }
      if (active) {
        const members = new Set(runs.flatMap(run => [run.orchestrator, ...run.subtasks.map(subtask => subtask.agent)]))
        for (const queue of queues) {
          if (!members.has(queue)) continue
          const { desk: [x,z], side, accent } = cast[queue]
          const phi = Math.atan2(z + .25 * side - consoleCenter[2], x - consoleCenter[0])
          const radialX = Math.cos(phi), radialZ = Math.sin(phi)
          const a = [consoleCenter[0] + radialX * 1.24, 1.11, consoleCenter[2] + radialZ * 1.24]
          const midArch = [T.MathUtils.lerp(a[0], x, .42), 1.28, T.MathUtils.lerp(a[2], z + side * .29, .42)]
          const b = [T.MathUtils.lerp(a[0], x, .78), 1.12, z + side * .29]
          colorValue.set(accent).lerp(white, .32)
          segment(a, midArch, white)
          segment(midArch, b, colorValue)
          segment(b, [x, 1.32, z + side * .29], colorValue)
          segment([a[0] - .065, 1.112, a[2]], [a[0] + .065, 1.112, a[2]], white)
          segment([x - .055, 1.32, z + side * .29], [x + .055, 1.32, z + side * .29], colorValue)
        }
      }
      geo.setDrawRange(0, index)
      position.needsUpdate = color.needsUpdate = true
    },
    tick(elapsed: number, reduced: boolean) {
      material.opacity = reduced ? .82 : .78 + .18 * Math.sin(elapsed * 2.4)
      if (!reduced && active) {
        bands.forEach((b, idx) => {
          b.rotation.z = elapsed * (idx % 2 === 0 ? 0.36 : -0.28) + idx * 1.04
        })
      }
    },
    get active() { return active },
    dispose() {
      for (const child of group.children) {
        if (child instanceof T.Mesh || child instanceof T.LineSegments) {
          child.geometry.dispose()
          ;(child.material as T.Material).dispose()
        }
      }
    },
  }
}

const short = (text: string) => text.replace(/\s+/g, ' ').trim()

export function resolveHolograms(tasks: Pick<Task, 'id' | 'queue' | 'text' | 'delivered'>[], running: ReadonlySet<number>, runs: OfficeOrchestration[]) {
  const cards = new Map<Queue, { id: number | null; title: string; progress: string | null }>()
  for (const run of runs) {
    const done = run.subtasks.filter(subtask => subtask.state === 'delivered').length
    if (Object.prototype.hasOwnProperty.call(cast, run.orchestrator)) {
      cards.set(run.orchestrator as Queue, { id: null,
        title: run.phase === 'synthesizing' ? 'Team synthesis' : 'Team coordination',
        progress: `${done} / ${run.subtasks.length} entregadas` })
    }
    for (const sub of run.subtasks) {
      if (sub.state === 'running' && Object.prototype.hasOwnProperty.call(cast, sub.agent)) {
        cards.set(sub.agent as Queue, { id: sub.task_id, title: short(sub.title), progress: null })
      }
    }
  }
  for (const task of tasks) {
    const queue = task.queue as Queue
    if (running.has(task.id) && !task.delivered && Object.prototype.hasOwnProperty.call(cast, queue) && !cards.has(queue)) {
      cards.set(queue, { id: task.id, title: short(task.text), progress: null })
    }
  }
  return cards
}

export function makeTaskHolograms(parent: T.Group, tray: T.Vector3) {
  // Single InstancedMesh for all 7 workstation desk holo-emitter projection cones (1 draw call total!)
  const coneGeo = new T.CylinderGeometry(0.11, 0.028, 0.36, 16, 1, true)
  const coneMat = new T.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
  })
  const coneInst = new T.InstancedMesh(coneGeo, coneMat, queues.length)
  coneInst.frustumCulled = false
  coneInst.userData.dynamic = true
  parent.add(coneInst)
  const coneDummy = new T.Object3D()
  const coneCol = new T.Color()

  const cards = queues.map((queue, idx) => {
    const canvas = document.createElement('canvas')
    canvas.width = 384; canvas.height = 176
    const context = canvas.getContext('2d')!
    const map = new T.CanvasTexture(canvas)
    map.colorSpace = T.SRGBColorSpace
    const material = new T.SpriteMaterial({ map, transparent: true, depthWrite: false })
    const sprite = new T.Sprite(material)
    sprite.visible = false
    const { desk: [x,z], side } = cast[queue]
    const start = new T.Vector3(x + side * .24, side > 0 ? 1.22 : 1.39, z + side * .48)
    parent.add(sprite)
    const beamMat = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending })
    const beam = new T.Mesh(new T.CylinderGeometry(.025,.010,1,5), beamMat)
    beam.visible = false
    parent.add(beam)
    coneDummy.position.set(start.x, start.y - 0.22, start.z)
    coneDummy.scale.set(0, 0, 0)
    coneDummy.updateMatrix()
    coneInst.setMatrixAt(idx, coneDummy.matrix)
    coneInst.setColorAt(idx, coneCol.set(cast[queue].accent))
    return { queue, idx, context, sprite, map, material, start, beam, beamMat, sig: '', id: null as number | null,
      active: false, from: Number.NEGATIVE_INFINITY }
  })
  coneInst.instanceMatrix.needsUpdate = true
  if (coneInst.instanceColor) coneInst.instanceColor.needsUpdate = true

  const midpoint = new T.Vector3(), next = new T.Vector3(), vertical = new T.Vector3(0,1,0)
  function split(text: string) {
    const result = text.length > 43 ? text.slice(0,42).trimEnd() + '…' : text
    if (result.length <= 22) return [result]
    const space = result.lastIndexOf(' ', 22)
    const cut = space > 10 ? space : 22
    return [result.slice(0,cut), result.slice(cut).trimStart()]
  }
  return {
    update(tasks: Task[], running: ReadonlySet<number>, runs: OfficeOrchestration[],
      people: Record<Queue, FigureState>, elapsed: number, reduced: boolean) {
      const current = resolveHolograms(tasks, running, runs)
      for (const card of cards) {
        const next = current.get(card.queue)
        const delivered = card.id !== null && tasks.find(task => task.id === card.id)?.delivered
        if (card.active && delivered && !reduced) card.from = elapsed
        card.active = Boolean(next)
        card.id = next?.id ?? null
        if (!next) continue
        const status = people[card.queue].pose
        const state = status === 'attention' ? poses.attention : 'Running'
        const signature = `${next.id ?? ''}|${next.title}|${state}|${next.progress}`
        if (card.sig === signature) continue
        card.sig = signature
        const ctx = card.context
        const accent = status === 'attention' ? '#ffb000' : cast[card.queue].accent
        const w = 384, h = 176
        ctx.clearRect(0, 0, w, h)

        // Chamfered Diegetic Sci-Fi HUD polygon frame
        const cut = 18
        ctx.save()
        ctx.beginPath()
        ctx.moveTo(cut, 2)
        ctx.lineTo(w - 2, 2)
        ctx.lineTo(w - 2, h - cut)
        ctx.lineTo(w - cut, h - 2)
        ctx.lineTo(2, h - 2)
        ctx.lineTo(2, cut)
        ctx.closePath()
        ctx.fillStyle = 'rgba(9, 13, 20, 0.90)'
        ctx.fill()
        ctx.clip()

        // Subtle horizontal holographic scanlines
        ctx.fillStyle = 'rgba(140, 195, 235, 0.045)'
        for (let sy = 6; sy < h; sy += 6) {
          ctx.fillRect(0, sy, w, 2)
        }

        // Top accent telemetry bar
        ctx.fillStyle = accent
        ctx.fillRect(0, 0, w, 6)
        ctx.restore()

        // Outer sci-fi border + corner bracket highlights
        ctx.strokeStyle = 'rgba(130, 162, 190, 0.55)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(cut, 2)
        ctx.lineTo(w - 2, 2)
        ctx.lineTo(w - 2, h - cut)
        ctx.lineTo(w - cut, h - 2)
        ctx.lineTo(2, h - 2)
        ctx.lineTo(2, cut)
        ctx.closePath()
        ctx.stroke()

        // Header status + Task #ID badge
        ctx.fillStyle = accent
        ctx.font = '700 20px "JetBrains Mono", monospace'
        const idTag = next.id !== null ? `#${next.id} · ` : ''
        ctx.fillText(`${idTag}${state.toUpperCase()}`, 18, 36)

        // Radial holo gauge on the top-right corner
        const gx = w - 38, gy = 42, gr = 18
        ctx.strokeStyle = '#263445'
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.arc(gx, gy, gr, 0, Math.PI * 2)
        ctx.stroke()
        let ratio = 0.65
        if (next.progress) {
          const [done, total] = next.progress.match(/\d+/g)?.map(Number) ?? [0, 0]
          if (total) ratio = done / total
        }
        ctx.strokeStyle = accent
        ctx.beginPath()
        ctx.arc(gx, gy, gr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio)
        ctx.stroke()
        ctx.fillStyle = '#ebd3bb'
        ctx.beginPath()
        ctx.arc(gx, gy, 4, 0, Math.PI * 2)
        ctx.fill()

        // Task title lines
        ctx.fillStyle = '#f2f6fc'
        ctx.font = '700 23px system-ui'
        split(next.title || 'Task').forEach((line, i) => ctx.fillText(line, 18, 72 + i * 28, 304))

        // Progress label & segmented photonic progress bar
        ctx.font = '600 15px "JetBrains Mono", monospace'
        ctx.fillStyle = '#bfd5e5'
        ctx.fillText(next.progress ?? 'TASK RUNNING', 18, 142)
        ctx.fillStyle = '#243242'
        ctx.fillRect(18, 154, w - 42, 6)
        ctx.fillStyle = accent
        if (next.progress) {
          ctx.fillRect(18, 154, (w - 42) * ratio, 6)
        } else {
          for (let x = 18; x < w - 30; x += 14) ctx.fillRect(x, 154, 8, 6)
        }
        card.map.needsUpdate = true
      }
    },
    tick(elapsed: number, reduced: boolean) {
      let count = 0, folding = 0
      for (const card of cards) {
        const t = reduced ? Infinity : (elapsed - card.from) / 1.32
        card.sprite.visible = card.active || t < .20
        card.beam.visible = t >= .20 && t < 1
        if (card.sprite.visible) {
          ++count
          const s = t < .20 ? T.MathUtils.lerp(1,.035,t/.20) : 1
          card.sprite.scale.set(.54 * s, .25 * s, 1)
          card.sprite.position.copy(card.start)
          card.material.opacity = t < .20 ? .68 + s * .3 : .94
          coneDummy.position.set(card.start.x, card.start.y - 0.24, card.start.z)
          coneDummy.scale.set(s, s, s)
          coneDummy.updateMatrix()
          coneInst.setMatrixAt(card.idx, coneDummy.matrix)
        } else {
          coneDummy.scale.set(0, 0, 0)
          coneDummy.updateMatrix()
          coneInst.setMatrixAt(card.idx, coneDummy.matrix)
        }
        if (card.beam.visible) {
          ++folding
          const progress = (t - .20) / .80
          const end = Math.min(1, progress + .14)
          const path = (out: T.Vector3, fraction: number) => {
            out.copy(card.start).lerp(tray, fraction)
            out.y += Math.sin(Math.PI * fraction) * .14
          }
          path(midpoint, progress); path(next, end)
          card.beam.position.copy(midpoint).lerp(next,.5)
          next.sub(midpoint)
          card.beam.scale.y = Math.max(.02, next.length())
          card.beam.quaternion.setFromUnitVectors(vertical, next.normalize())
          card.beamMat.color.set(cast[card.queue].accent)
          card.beamMat.opacity = .77
        }
      }
      coneInst.instanceMatrix.needsUpdate = true
      return { count, folding }
    },
    dispose() {
      coneGeo.dispose()
      coneMat.dispose()
      coneInst.dispose()
      for (const card of cards) {
        card.map.dispose(); card.material.dispose(); card.beam.geometry.dispose(); card.beamMat.dispose()
      }
    },
  }
}
