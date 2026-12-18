import * as T from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import type { DayPhase } from './Period'

export interface PostFXRig {
  setEnabled(enabled: boolean): void
  render(phase: DayPhase, elapsed?: number, reducedMotion?: boolean): void
  resize(width: number, height: number): void
  dispose(): void
}

const CaosGradeShader = {
  uniforms: {
    tDiffuse: { value: null as T.Texture | null },
    uVignetteStrength: { value: 0.18 },
    uGrainAmount: { value: 2.6 / 255.0 },
    uSeed: { value: 7.0 },
    uVignetteColor: { value: new T.Color('#060607') },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignetteStrength;
    uniform float uGrainAmount;
    uniform float uSeed;
    uniform vec3 uVignetteColor;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec2 centered = (vUv - 0.5) * vec2(1.04, 1.08);
      float dist = length(centered);
      float vig = smoothstep(0.42, 0.96, dist) * uVignetteStrength;
      vec3 color = mix(texel.rgb, uVignetteColor, vig);

      // Vividness: what is nearly grey gains the most, what already shines keeps its place; and a little more depth
      float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
      float sat = max(max(color.r, color.g), color.b) - min(min(color.r, color.g), color.b);
      color = clamp(mix(vec3(lum), color, 1.0 + 0.28 * (1.0 - sat)), 0.0, 1.0);
      color = mix(color, color * color * (3.0 - 2.0 * color), 0.16);

      float n = hash12(gl_FragCoord.xy + vec2(uSeed * 17.3, uSeed * 9.7));
      float grain = (n - 0.5) * 2.0 * uGrainAmount;
      color = clamp(color + vec3(grain), 0.0, 1.0);

      gl_FragColor = vec4(color, texel.a);
    }
  `,
}

export function isSoftwareWebGL(renderer: T.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext()
    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    const unmasked = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '') : ''
    const raw = String(gl.getParameter(gl.RENDERER) ?? '')
    return /swiftshader|llvmpipe|softpipe|software/i.test(`${unmasked} ${raw}`)
  } catch {
    return false
  }
}

/**
 * Lightweight PostFX rig:
 * - When disabled (default on adaptive 60fps tiers), renders directly to the hardware
 *   antialiased default framebuffer (0 FBO copies, 0 HalfFloat MSAA stalls) while
 *   cinematic vignette + fine grain are composited on the GPU via CSS overlay.
 * - When enabled, renders to a HalfFloat MSAA target and adds a half-resolution bloom: only light above 1 glows.
 */
export function createPostFX(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  camera: T.Camera,
  initialEnabled = false,
): PostFXRig {
  let composer: EffectComposer | null = null
  let gradePass: ShaderPass | null = null
  let outputPass: OutputPass | null = null
  let bloomPass: UnrealBloomPass | null = null
  let renderTarget: T.WebGLRenderTarget | null = null
  let enabled = initialEnabled
  let failed = false

  const disposeComposer = () => {
    gradePass?.dispose()
    outputPass?.dispose()
    bloomPass?.dispose()
    bloomPass = null
    composer?.dispose()
    renderTarget?.dispose()
    composer = null
    renderTarget = null
    gradePass = null
    outputPass = null
  }

  const ensureComposer = () => {
    if (composer || failed) return
    try {
      const size = renderer.getSize(new T.Vector2())
      const w = Math.max(1, Math.floor(size.x))
      const h = Math.max(1, Math.floor(size.y))
      const pr = renderer.getPixelRatio()
      const target = new T.WebGLRenderTarget(
        Math.max(1, Math.floor(w * pr)),
        Math.max(1, Math.floor(h * pr)),
        {
          type: T.HalfFloatType,   // light above 1 is what glows: labels stay at or under it and stay sharp
          samples: 4,
        },
      )
      renderTarget = target
      const comp = new EffectComposer(renderer, target)
      composer = comp
      comp.setPixelRatio(pr)
      comp.setSize(w, h)

      const renderPass = new RenderPass(scene, camera)
      const outPass = new OutputPass()
      const shadePass = new ShaderPass(CaosGradeShader)
      shadePass.renderToScreen = true
      outputPass = outPass
      gradePass = shadePass

      const bloom = new UnrealBloomPass(new T.Vector2(Math.max(1, w >> 1), Math.max(1, h >> 1)), .42, .55, 1.0)
      // One broken pixel (a NaN from any shader) would spread over the whole blur: it is dropped before
      const pick = bloom.materialHighPassFilter
      pick.fragmentShader = pick.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv ); texel.rgb = vec3( texel.r >= 0. && texel.r < 1e4 ? texel.r : 0., texel.g >= 0. && texel.g < 1e4 ? texel.g : 0., texel.b >= 0. && texel.b < 1e4 ? texel.b : 0. ); texel = min( texel, vec4( 6. ) );')
      bloomPass = bloom
      comp.addPass(renderPass)
      comp.addPass(bloom)
      comp.addPass(outPass)
      comp.addPass(shadePass)
    } catch {
      failed = true
      disposeComposer()
    }
  }

  if (enabled) ensureComposer()

  return {
    setEnabled(next: boolean) {
      enabled = next
      if (enabled) ensureComposer()
    },
    render(phase: DayPhase, elapsed = 0, reducedMotion = false) {
      if (!enabled || failed || !composer || !gradePass) {
        renderer.info.autoReset = true
        renderer.render(scene, camera)
        return
      }
      const isDay = phase === 'día'
      if (bloomPass) bloomPass.strength = isDay ? .16 : .42
      const isTwilight = phase === 'amanecer' || phase === 'atardecer'
      gradePass.uniforms.uVignetteStrength.value = isDay ? 0.16 : isTwilight ? 0.22 : 0.18
      gradePass.uniforms.uGrainAmount.value = (isDay ? 1.8 : 2.6) / 255.0
      gradePass.uniforms.uVignetteColor.value.set(isDay ? '#1C2530' : isTwilight ? '#12101A' : '#060607')
      gradePass.uniforms.uSeed.value = reducedMotion ? 7.0 : 7.0 + (Math.floor(elapsed * 24) % 97)
      // Every pass counts, not only the last one
      renderer.info.autoReset = false
      renderer.info.reset()
      try {
        composer.render()
      } catch {
        failed = true
        renderer.render(scene, camera)
      }
    },
    resize(width: number, height: number) {
      if (!composer) return
      const w = Math.max(1, Math.floor(width))
      const h = Math.max(1, Math.floor(height))
      composer.setPixelRatio(renderer.getPixelRatio())
      composer.setSize(w, h)
    },
    dispose() {
      disposeComposer()
    },
  }
}
