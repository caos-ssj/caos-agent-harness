export type QualityLevel = 'alta' | 'media' | 'baja'

export interface QualityProfile {
  level: QualityLevel
  label: string
  maxPixelRatio: number
  shadows: boolean
  shadowMapSize: number
  shadowIntervalMoving: number
  shadowIntervalIdle: number
  useWebGLPostFX: boolean
  particlesScale: number
  rainScale: number
  reflections: boolean
  screenUpdateSec: number
  tvUpdateSec: number
  oscilloscopeUpdateSec: number
}

export const QUALITY_PROFILES: Record<QualityLevel, QualityProfile> = {
  alta: {
    level: 'alta',
    label: 'High',
    maxPixelRatio: 1.25,
    shadows: true,
    shadowMapSize: 1024,
    shadowIntervalMoving: 16,
    shadowIntervalIdle: 90,
    useWebGLPostFX: false, // Direct MSAA render + GPU-composited vignette/grain hits 60fps on Renoir & WebKitGTK
    particlesScale: 1.0,
    rainScale: 1.0,
    reflections: true,
    screenUpdateSec: 0.35,
    tvUpdateSec: 0.18,
    oscilloscopeUpdateSec: 0.16,
  },
  media: {
    level: 'media',
    label: 'Medium',
    maxPixelRatio: 1.0,
    shadows: true,
    shadowMapSize: 512,
    shadowIntervalMoving: 24,
    shadowIntervalIdle: 140,
    useWebGLPostFX: false,
    particlesScale: 0.55,
    rainScale: 0.5,
    reflections: true,
    screenUpdateSec: 0.55,
    tvUpdateSec: 0.30,
    oscilloscopeUpdateSec: 0.28,
  },
  baja: {
    level: 'baja',
    label: 'Low',
    maxPixelRatio: 0.85,
    shadows: false,
    shadowMapSize: 256,
    shadowIntervalMoving: 60,
    shadowIntervalIdle: 240,
    useWebGLPostFX: false,
    particlesScale: 0.25,
    rainScale: 0.0,
    reflections: false,
    screenUpdateSec: 0.9,
    tvUpdateSec: 0.55,
    oscilloscopeUpdateSec: 0.5,
  },
}

export interface QualityStatus {
  level: QualityLevel
  auto: boolean
  autoDropped: boolean
}

const DROP_THRESHOLD_FPS = 45
const WARMUP_MS = 2800
const CONSECUTIVE_LOW_WINDOWS = 2

export function nextLowerQuality(level: QualityLevel): QualityLevel | null {
  if (level === 'alta') return 'media'
  if (level === 'media') return 'baja'
  return null
}

/**
 * Adaptive quality controller: starts at Alta in automatic mode and drops
 * quality step-by-step (Alta -> Media -> Baja) if sustained FPS stays below 45.
 * Manual selection disables automatic downgrades until re-enabled.
 */
export class AdaptiveQualityController {
  private level: QualityLevel
  private auto = true
  private autoDropped = false
  private startedAt: number
  private lowStreak = 0
  private readonly isSoftware: boolean

  constructor(initial: QualityLevel = 'alta', isSoftware = false, now = 0) {
    this.level = isSoftware ? 'baja' : initial
    this.isSoftware = isSoftware
    this.startedAt = now
  }

  status(): QualityStatus {
    return { level: this.level, auto: this.auto, autoDropped: this.autoDropped }
  }

  profile(): QualityProfile {
    return QUALITY_PROFILES[this.level]
  }

  setManual(level: QualityLevel): QualityStatus {
    this.level = level
    this.auto = false
    this.autoDropped = false
    this.lowStreak = 0
    return this.status()
  }

  resetWarmup(now: number) {
    this.startedAt = now
    this.lowStreak = 0
  }

  /**
   * Feed a measured FPS window (typically every 1.5–2.0s).
   * Returns true if the active quality level changed.
   */
  recordFps(fps: number, now: number, opts?: { paused?: boolean; reducedMotion?: boolean }): boolean {
    if (!this.auto || this.isSoftware || opts?.paused || opts?.reducedMotion) {
      this.lowStreak = 0
      return false
    }
    if (now - this.startedAt < WARMUP_MS) {
      return false
    }
    if (fps < DROP_THRESHOLD_FPS) {
      this.lowStreak++
      if (this.lowStreak >= CONSECUTIVE_LOW_WINDOWS) {
        const lower = nextLowerQuality(this.level)
        if (lower) {
          this.level = lower
          this.autoDropped = true
          this.lowStreak = 0
          this.startedAt = now
          return true
        }
      }
    } else {
      this.lowStreak = 0
    }
    return false
  }
}

/** Keeps the selected preset. Sustained missed deadlines shed internal render scale first. */
export class RenderBudget {
  private step = 0
  private slow = 0
  private fast = 0

  reset() {
    this.step = this.slow = this.fast = 0
  }

  configure(profile: QualityProfile) {
    if (profile.level === 'baja' || this.step === 0) return profile
    const scale = this.step === 1 ? .86 : .73
    return {
      ...profile,
      shadowIntervalMoving: profile.shadowIntervalMoving * (this.step + 1),
      shadowIntervalIdle: profile.shadowIntervalIdle * (this.step + 1),
      reflections: profile.reflections && this.step < 2,
      rainScale: profile.rainScale * scale,
      screenUpdateSec: profile.screenUpdateSec * (this.step + 1),
      tvUpdateSec: profile.tvUpdateSec * (this.step + 1),
    }
  }

  pixelScale() { return [1, .86, .73][this.step] }

  record(fps: number, level: QualityLevel, enabled: boolean) {
    if (!enabled || level === 'baja') return false
    this.slow = fps < 50 ? this.slow + 1 : 0
    this.fast = fps >= 58 ? this.fast + 1 : 0
    if (this.slow >= 2 && this.step < 2) {
      this.step++
      this.slow = this.fast = 0
      return true
    }
    if (this.fast >= 10 && this.step > 0) {
      this.step--
      this.slow = this.fast = 0
      return true
    }
    return false
  }
}
