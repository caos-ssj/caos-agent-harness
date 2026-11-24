import { expect, it } from 'vitest'
import { bogotaClock, periodInBogota, phaseInBogota, phaseLabel } from './Period'

it('cambia la luz a las 06:00 y 18:00 en Bogotá, independientemente de la zona del equipo', () => {
  expect(periodInBogota(Date.parse('2026-11-19T10:59:59Z'))).toBe('noche')
  expect(periodInBogota(Date.parse('2026-11-19T11:00:00Z'))).toBe('día')
  expect(periodInBogota(Date.parse('2026-11-19T22:59:59Z'))).toBe('día')
  expect(periodInBogota(Date.parse('2026-11-19T23:00:00Z'))).toBe('noche')
  expect(periodInBogota(new Date('2026-11-19T17:00:00Z'))).toBe('día')
})

it('calcula bogotaClock con hora, etiqueta, elevación solar y factor de luz diurna en UTC-5', () => {
  const dawn = bogotaClock(new Date('2026-11-19T11:00:00Z'))
  expect(dawn.period).toBe('día')
  expect(dawn.phase).toBe('amanecer')
  expect(dawn.hour).toBe(6)
  expect(dawn.minute).toBe(0)
  expect(dawn.label).toBe('06:00')
  expect(dawn.sunElevation).toBeCloseTo(0, 4)
  expect(dawn.daylightFactor).toBeGreaterThan(0)

  const noon = bogotaClock(new Date('2026-11-19T17:00:00Z'))
  expect(noon.period).toBe('día')
  expect(noon.phase).toBe('día')
  expect(noon.hour).toBe(12)
  expect(noon.minute).toBe(0)
  expect(noon.label).toBe('12:00')
  expect(noon.sunElevation).toBeCloseTo(1, 4)
  expect(noon.daylightFactor).toBeCloseTo(1, 4)

  const dusk = bogotaClock(new Date('2026-11-19T22:45:00Z'))
  expect(dusk.phase).toBe('atardecer')
  expect(dusk.hour).toBe(17)
  expect(dusk.minute).toBe(45)

  const night = bogotaClock(new Date('2026-11-20T04:30:00Z'))
  expect(night.period).toBe('noche')
  expect(night.phase).toBe('noche')
  expect(night.hour).toBe(23)
  expect(night.minute).toBe(30)
  expect(night.label).toBe('23:30')
  expect(night.sunElevation).toBeLessThan(0)
  expect(night.daylightFactor).toBe(0)
})

it('resuelve el ciclo completo de 4 fases según la hora de Colombia', () => {
  expect(phaseInBogota(Date.parse('2026-11-19T10:20:00Z'))).toBe('noche') // 05:20 COT
  expect(phaseInBogota(Date.parse('2026-11-19T10:45:00Z'))).toBe('amanecer') // 05:45 COT
  expect(phaseInBogota(Date.parse('2026-11-19T13:00:00Z'))).toBe('día') // 08:00 COT
  expect(phaseInBogota(Date.parse('2026-11-19T22:30:00Z'))).toBe('atardecer') // 17:30 COT
  expect(phaseInBogota(Date.parse('2026-11-20T00:05:00Z'))).toBe('noche') // 19:05 COT
  expect(phaseLabel('amanecer')).toBe('Dawn')
  expect(phaseLabel('atardecer')).toBe('Dusk')
})
