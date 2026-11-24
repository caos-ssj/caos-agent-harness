import { describe, expect, it } from 'vitest'
import { AdaptiveQualityController, QUALITY_PROFILES, RenderBudget } from './Quality'

describe('Calidad adaptativa (60 fps objetivo)', () => {
  it('baja automáticamente de Alta a Media y luego a Baja si los FPS sostenidos caen bajo 45', () => {
    const ctrl = new AdaptiveQualityController('alta', false, 0)
    expect(ctrl.status()).toEqual({ level: 'alta', auto: true, autoDropped: false })

    // Durante el warmup (< 2800ms) no degrada
    expect(ctrl.recordFps(28, 1500)).toBe(false)
    expect(ctrl.status().level).toBe('alta')

    // Dos ventanas seguidas bajo 45 fps degradan a media
    expect(ctrl.recordFps(34, 3200)).toBe(false)
    expect(ctrl.recordFps(36, 5200)).toBe(true)
    expect(ctrl.status()).toEqual({ level: 'media', auto: true, autoDropped: true })

    // Si sigue bajo 45 fps tras el nuevo warmup, baja a baja
    expect(ctrl.recordFps(38, 8500)).toBe(false)
    expect(ctrl.recordFps(40, 10500)).toBe(true)
    expect(ctrl.status()).toEqual({ level: 'baja', auto: true, autoDropped: true })
  })

  it('respeta la selección manual y no baja calidad en pausa o movimiento reducido', () => {
    const ctrl = new AdaptiveQualityController('alta', false, 0)
    expect(ctrl.recordFps(20, 4000, { paused: true })).toBe(false)
    expect(ctrl.recordFps(20, 6000, { reducedMotion: true })).toBe(false)
    expect(ctrl.status().level).toBe('alta')

    ctrl.setManual('alta')
    expect(ctrl.recordFps(25, 8000)).toBe(false)
    expect(ctrl.recordFps(25, 10000)).toBe(false)
    expect(ctrl.status()).toEqual({ level: 'alta', auto: false, autoDropped: false })
  })

  it('define presupuestos ordenados de resolución y sombras para Alta/Media/Baja', () => {
    expect(QUALITY_PROFILES.alta.maxPixelRatio).toBeGreaterThan(QUALITY_PROFILES.media.maxPixelRatio)
    expect(QUALITY_PROFILES.media.maxPixelRatio).toBeGreaterThan(QUALITY_PROFILES.baja.maxPixelRatio)
    expect(QUALITY_PROFILES.alta.shadows).toBe(true)
    expect(QUALITY_PROFILES.media.shadows).toBe(true)
    expect(QUALITY_PROFILES.baja.shadows).toBe(false)
  })
})

describe('Presupuesto dentro de Media y Alta', () => {
  it('reduce escala y frecuencia de efectos y espera antes de recuperarlas', () => {
    const budget = new RenderBudget()
    const profile = QUALITY_PROFILES.alta
    expect(budget.record(40, 'alta', false)).toBe(false)
    expect(budget.record(48, 'alta', true)).toBe(false)
    expect(budget.record(48, 'alta', true)).toBe(true)
    expect(budget.pixelScale()).toBe(.86)
    expect(budget.configure(profile).level).toBe('alta')
    expect(budget.configure(profile).shadowIntervalMoving).toBe(profile.shadowIntervalMoving * 2)
    expect(budget.record(46, 'alta', true)).toBe(false)
    expect(budget.record(46, 'alta', true)).toBe(true)
    expect(budget.configure(profile).reflections).toBe(false)
    for (let i = 0; i < 9; i++) expect(budget.record(60, 'alta', true)).toBe(false)
    expect(budget.record(60, 'alta', true)).toBe(true)
    expect(budget.pixelScale()).toBe(.86)
  })
})
