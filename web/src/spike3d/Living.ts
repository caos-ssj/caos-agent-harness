import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeBakedGeometries } from './Batch'
import { machineKit, part } from './Machines'

/*
 * The language of the instruments: the datum is living light. Dark precise hardware holds it, particles, threads and
 * fields are the reading, and nothing moves without something to read. Light above 1 glows (PostFX blooms it);
 * labels stay at or under 1, so they are always sharp.
 */
export const CYAN = '#4FD8FF', MINT = '#5DFFB8', VIOLET = '#A58BFF', SAND = '#FFD9A8', RED = '#FF5A68', BLUE = '#8FB8FF', NEEDS = '#FFB000', DIM = '#42546A'
/** The room grew and these grew with it. */
export const LARGE = 1.22
/** The light of the furniture: nothing to read in it, so it has no colour. */
export const EDGE = '#9FB4C6'

export const SANS = '"IBM Plex Sans", "Segoe UI", system-ui, sans-serif'
export const sans = (weight: number, px: number) => `${weight} ${px}px ${SANS}`
export const code = (weight: number, px: number) => `${weight} ${px}px "JetBrains Mono", monospace`

const VIEW = `
  varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vUv;
  void main() {
    vUv = uv; vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;
  }`

export function livingKit(parent: T.Group, name: string, at: readonly [number, number, number], yaw = 0) {
  const kit = machineKit(parent, name, at, yaw)
  const { own, group } = kit
  const clock = { value: 0 }
  const light = (uniforms: Record<string, { value: unknown }>, vertexShader: string, fragmentShader: string) => own.keep(new T.ShaderMaterial({
    uniforms: { clock, ...uniforms }, vertexShader, fragmentShader: fragmentShader.replace(/\}\s*$/, '\n#include <colorspace_fragment>\n}'),   // without the composer too
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, forceSinglePass: true, toneMapped: false,
  }))
  const shine = (geometry: T.BufferGeometry, material: T.Material, order = 3) => {
    const mesh = new T.Mesh(own.keep(geometry), material)
    mesh.userData.dynamic = true
    mesh.frustumCulled = false
    mesh.renderOrder = order
    group.add(mesh)
    return mesh
  }
  return {
    ...kit, clock, light, shine,
    /** Dark hardware: rounded slabs merged into one mesh. */
    body(slabs: readonly { size: [number, number, number]; at: [number, number, number]; turn?: [number, number, number]; radius?: number }[], material: T.Material) {
      const mesh = kit.add(mergeBakedGeometries(slabs.map(s => part(new RoundedBoxGeometry(...s.size, 3, s.radius ?? Math.min(...s.size) * .4), s.at, s.turn))), material, true)
      return mesh
    },
    /** Glowing edges and rings, one merged mesh. `power` above 1 blooms. */
    edges(parts: readonly { geometry: T.BufferGeometry; color: string; at: [number, number, number]; turn?: [number, number, number] }[], power = 1.7) {
      const colors = parts.map(p => new T.Color(p.color).multiplyScalar(power))
      const merged = mergeBakedGeometries(parts.map(p => part(p.geometry, p.at, p.turn)))
      const array = new Float32Array(merged.getAttribute('position').count * 3)
      let at = 0
      parts.forEach((p, i) => {
        const indexed = parts.some(q => q.geometry.index === null) && p.geometry.index !== null
        const n = indexed ? p.geometry.index!.count : p.geometry.getAttribute('position').count
        for (let k = 0; k < n; k++) colors[i].toArray(array, (at + k) * 3)
        at += n
      })
      merged.setAttribute('color', new T.BufferAttribute(array, 3))
      return shine(merged, own.keep(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false })), 1)
    },
    /** A cloud of points. `fill` writes the attributes of point i; `move` is GLSL over p (position), q (vec4), t (clock), al (alpha), c (colour). */
    cloud(count: number, fill: (i: number) => { p: [number, number, number]; q: [number, number, number, number]; s: number; c: T.Color | null }, move: string, size: number, uniforms: Record<string, { value: unknown }> = {}, head = '') {
      const position = new Float32Array(count * 3), q = new Float32Array(count * 4), tint = new Float32Array(count * 3), scale = new Float32Array(count)
      const white = new T.Color('#ffffff')
      for (let i = 0; i < count; i++) {
        const d = fill(i)
        position.set(d.p, i * 3); q.set(d.q, i * 4); scale[i] = d.s
        ;(d.c ?? white).toArray(tint, i * 3)
      }
      const g = own.keep(new T.BufferGeometry())
      g.setAttribute('position', new T.BufferAttribute(position, 3))
      g.setAttribute('q', new T.BufferAttribute(q, 4))
      g.setAttribute('tint', new T.BufferAttribute(tint, 3))
      g.setAttribute('scale', new T.BufferAttribute(scale, 1))
      const points = new T.Points(g, light(uniforms, `
        attribute vec4 q; attribute vec3 tint; attribute float scale; uniform float clock; varying vec3 vC; varying float vA; ${head}
        void main() {
          vec3 p = position; vec3 c = tint; float al = 1.; float t = clock;
          ${move}
          vec4 mv = modelViewMatrix * vec4(p, 1.);
          vC = c; vA = al; gl_PointSize = min(64., scale * ${size.toFixed(1)} * (6. / max(1., -mv.z))); gl_Position = projectionMatrix * mv;
        }`, `
        varying vec3 vC; varying float vA;
        void main() { vec2 d = gl_PointCoord - .5; gl_FragColor = vec4(vC * exp(-dot(d, d) * 18.) * vA, 1.); }`))
      points.frustumCulled = false
      points.userData.dynamic = true
      points.renderOrder = 4
      group.add(points)
      return points
    },
    /** A sphere of moving energy: rim, and plasma inside as bright as `on`. */
    orbMaterial(color: string, on = 1) {
      return light({ col: { value: new T.Color(color) }, on: { value: on } }, VIEW, `
        uniform vec3 col; uniform float on; uniform float clock; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          float f = pow(max(0., 1. - abs(dot(vN, vV))), 2.2);
          float e = .5 + .5 * sin(vP.y * 34. + sin(vP.x * 30. + clock * 2.4) * 2.2 + sin(vP.z * 26. - clock * 1.7) * 1.6 - clock * 3.);
          gl_FragColor = vec4(col * (f * 1.6 + on * (.12 + .9 * e * e * e * (1. - f))), 1.);
        }`)
    },
    /** A projection rising from an emitter. */
    beam(bottom: number, top: number, height: number, at: [number, number, number], color: string, power: number) {
      const mesh = shine(new T.CylinderGeometry(top, bottom, height, 40, 1, true), light({ col: { value: new T.Color(color) }, k: { value: power } }, VIEW, `
        uniform vec3 col; uniform float k; uniform float clock; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() { float f = pow(abs(dot(vN, vV)), 2.2); gl_FragColor = vec4(col * k * f * pow(max(0., 1. - vUv.y), 1.6) * (.8 + .2 * sin(vUv.y * 60. - clock * 4.)), 1.); }`), 2)
      mesh.position.set(...at)
      return mesh
    },
    /** Labels that always face the camera and never get smaller than `min` (fraction of the distance). One draw call for all of them. */
    labels(specs: readonly { at: [number, number, number]; width: number; ratio?: number; min?: number; near?: number; /** Share of the plate, from below, that is only drawn closer than `far`. */ cut?: number; far?: number; /** Not drawn closer than this: it belongs to the view from away. */ shy?: number }[], px = 512) {
      const ratio = specs[0].ratio ?? .4
      const cols = Math.ceil(Math.sqrt(specs.length * ratio)), rows = Math.ceil(specs.length / cols)
      const cw = px, ch = Math.round(px * ratio)
      const canvas = document.createElement('canvas')
      canvas.width = cw * cols
      canvas.height = ch * rows
      const ctx = canvas.getContext('2d')!
      const map = own.keep(new T.CanvasTexture(canvas))
      map.colorSpace = T.SRGBColorSpace
      map.anisotropy = 8
      const center: number[] = [], corner: number[] = [], uv: number[] = [], size: number[] = [], part2: number[] = [], index: number[] = []
      specs.forEach((s, i) => {
        for (const [x, y] of [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]) {
          center.push(...s.at)
          corner.push(x, y)
          uv.push((i % cols + x + .5) / cols, 1 - (Math.floor(i / cols) + .5 - y) / rows)
          size.push(s.width, s.min ?? .05, s.near ?? 0)
          part2.push(s.cut ?? 0, s.far ?? 0, s.shy ?? 0)
        }
        index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
      })
      const g = own.keep(new T.BufferGeometry())
      const centers = new T.Float32BufferAttribute(center, 3)
      g.setAttribute('position', centers)
      g.setAttribute('corner', new T.Float32BufferAttribute(corner, 2))
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
      g.setAttribute('dims', new T.Float32BufferAttribute(size, 3))
      g.setAttribute('low', new T.Float32BufferAttribute(part2, 3))
      g.setIndex(index)
      const material = own.keep(new T.ShaderMaterial({
        uniforms: { map: { value: map }, ratio: { value: ch / cw } },
        transparent: true, depthWrite: false, toneMapped: false,
        vertexShader: `
          attribute vec2 corner; attribute vec3 dims; attribute vec3 low; uniform float ratio; varying vec2 vUv; varying float vFade; varying float vLow;
          void main() {
            vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.);
            float w = max(dims.x, -mv.z * dims.y);
            vFade = (dims.z > 0. ? smoothstep(dims.z, dims.z * .8, -mv.z) : 1.) * smoothstep(max(dims.x * 1.3, low.z * .8), max(dims.x * 2.5, low.z), -mv.z);   // never across the face of whoever looks
            vLow = low.x > 0. && -mv.z > low.y ? corner.y + .5 - low.x : 1.;   // from far only the name and the figure
            mv.xy += vec2(corner.x * w, corner.y * w * ratio); gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform sampler2D map; varying vec2 vUv; varying float vFade; varying float vLow;
          void main() { if (vLow < 0.) discard; vec4 c = texture2D(map, vUv); c.a *= vFade; if (c.a < .02) discard; gl_FragColor = c;
            #include <colorspace_fragment>
          }`,
      }))
      const mesh = shine(g, material, 9)
      const sigs = new Array<string | null>(specs.length).fill(null)
      return {
        mesh,
        move(i: number, x: number, y: number, z: number) {
          for (let v = 0; v < 4; v++) centers.setXYZ(i * 4 + v, x, y, z)
          centers.needsUpdate = true
        },
        set(i: number, sig: string, draw: ((c: CanvasRenderingContext2D, w: number, h: number) => void) | null) {
          if (sigs[i] === sig) return
          sigs[i] = sig
          const x = (i % cols) * cw, y = Math.floor(i / cols) * ch
          ctx.save()
          ctx.beginPath()
          ctx.rect(x, y, cw, ch)
          ctx.clip()
          ctx.clearRect(x, y, cw, ch)
          ctx.translate(x, y)
          ctx.textAlign = 'center'
          draw?.(ctx, cw, ch)
          ctx.restore()
          map.needsUpdate = true
        },
      }
    },
  }
}

/** A dark plate behind words that would otherwise fight with the light behind them. */
export function plate(c: CanvasRenderingContext2D, w: number, h: number, edge: string, alpha = .78) {
  c.fillStyle = `rgba(6, 11, 18, ${alpha})`
  c.beginPath()
  c.roundRect(4, 4, w - 8, h - 8, 16)
  c.fill()
  c.strokeStyle = edge
  c.globalAlpha = .55
  c.lineWidth = 3
  c.stroke()
  c.globalAlpha = 1
}

/** Every machine says the same two things, the same way and from anywhere: its name and what it reads now. */
export const STATION = { width: 1.25, ratio: .34, min: .104 } as const
export const STATION_PX = 640
export function station(c: CanvasRenderingContext2D, w: number, h: number, name: string, says: string, hue: string, example = false) {
  plate(c, w, h, hue, .84)
  c.fillStyle = hue
  c.fillRect(w / 2 - 46, h - 18, 92, 6)
  c.textAlign = 'center'
  c.fillStyle = '#FFFFFF'
  c.font = sans(600, 72)
  c.fillText(name, w / 2, 86, w - 36)
  c.fillStyle = hue
  c.font = sans(500, 54)
  c.fillText(example ? `example · ${says}` : says, w / 2, 160, w - 36)
}

/** The name of the instrument, small and spaced, over its reading. */
export function eyebrow(c: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, px: number) {
  c.fillStyle = color
  c.font = code(600, px)
  c.letterSpacing = `${Math.round(px * .16)}px`
  c.fillText(text, x + (c.textAlign === 'center' ? px * .08 : 0), y)
  c.letterSpacing = '0px'
}

let seed = 11
/** Deterministic noise: the same instrument is drawn the same way every time. */
export const noise = () => (seed = (seed * 16807) % 2147483647) / 2147483647
export const bell = () => noise() + noise() + noise() + noise() - 2
export const reseed = (n: number) => { seed = n }
export const ringShape = (radius: number, width: number) => new T.TorusGeometry(radius, width, 6, 72).rotateX(Math.PI / 2)
