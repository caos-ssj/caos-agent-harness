import { describe, expect, it } from 'vitest'
import { labToSpanish } from '.'
import { TOOL, ZONES } from '../spike3d/names'
import { STOPS } from '../spike3d/GuideTour'

describe('the lab in Spanish', () => {
  it('says every tool, its use, what it gives and its steps', () => {
    const said = [...Object.values(TOOL).flatMap(t => [t.name, t.use, t.gets, ...t.steps]), ...ZONES.flatMap(z => [z.name, ...z.groups.map(g => g.name)]), ...STOPS.flatMap(s => [s.name, s.what, s.gets])]
    expect(said.filter(s => labToSpanish(s) === s)).toEqual([])
  })
  it('keeps figures and names where they were', () => {
    expect(labToSpanish('26 of 26 caught')).toBe('26 de 26 detectados')
    expect(labToSpanish(' 3 running ')).toBe(' 3 en marcha ')
    expect(labToSpanish('led by Kira')).toBe('dirige Kira')
    expect(labToSpanish('Subtask 2: Max is not in this project, pick another agent.')).toBe('Parte 2: Max no está en este proyecto, elige otro agente.')
  })
  it('leaves what people write alone', () => {
    for (const s of ['Keep the dev server running', 'Make the build ready', 'A note about the part of the plan', 'x']) expect(labToSpanish(s)).toBe(s)
  })
})
