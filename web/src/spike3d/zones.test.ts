import { describe, expect, it } from 'vitest'
import { SECTOR_COLOR } from './LabZones'
import { TOOL, ZONES, groupOf, zoneOf } from './names'

describe('names of the laboratory', () => {
  it('every tool belongs to exactly one column', () => {
    const items = ZONES.flatMap(z => z.groups.flatMap(g => g.tools))
    expect(new Set(items).size).toBe(items.length)
    expect(new Set(items)).toEqual(new Set(Object.keys(TOOL)))
    expect(zoneOf('osciloscopio')).toBe('test')
    expect(groupOf('cerebro')?.id).toBe('plan')
    expect(ZONES.flatMap(z => z.groups)).toHaveLength(9)
    expect(zoneOf(null)).toBeUndefined()
  })

  it('a name is short and its line explains it', () => {
    for (const { name, use } of Object.values(TOOL)) {
      expect(name.split(' ').length).toBeLessThanOrEqual(3)
      expect(use.split(' ').length).toBeGreaterThan(4)
      expect(use.length).toBeLessThanOrEqual(72)
    }
  })

  it('keeps amber for what needs you', () => {
    for (const color of Object.values(SECTOR_COLOR)) expect(color.toUpperCase()).not.toBe('#FFB000')
  })
})
