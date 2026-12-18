import { describe, expect, it, onTestFinished } from 'vitest'
import { BRAIN_REGIONS, brainRegion, regionLevel } from './Brain'
import { queues } from './Cast'
declare const process: { env: Record<string, string | undefined> }
import { channelOf, eventsPerDay } from './labData'

describe('cerebro', () => {
  it('cada agente tiene una región y la anatomía la alcanza', () => {
    const seen = new Set<string>()
    for (let x = 0; x <= .42; x += .03) for (let y = -.30; y <= .36; y += .03) for (let z = -.5; z <= .5; z += .03) seen.add(brainRegion(x, y, z))
    expect([...seen].sort()).toEqual([...queues].sort())
    expect(Object.keys(BRAIN_REGIONS).sort()).toEqual([...queues].sort())
  })

  it('la corteza se enciende por trabajo, no por «te necesita»', () => {
    expect(regionLevel({ pose: 'working', since: null })).toBe(1)
    expect(regionLevel({ pose: 'research', since: null })).toBe(1)
    expect(regionLevel({ pose: 'attention', since: null })).toBe(0)
    expect(regionLevel({ pose: 'absent', since: null })).toBe(0)
    expect(regionLevel(undefined)).toBe(0)
  })
})

describe('lecturas del laboratorio', () => {
  const ev = (over: object) => ({ ts: 0, kind: 'done' as const, task_id: 1, text: '', agent: 'codex', note: '', ...over })
  it('cada evento cae en un solo canal', () => {
    expect(channelOf(ev({ kind: 'intent' }))).toBe('BOARD')
    expect(channelOf(ev({ kind: 'delegated' }))).toBe('RUNS')
    expect(channelOf(ev({ kind: 'blocked' }))).toBe('GATE')
    expect(channelOf(ev({ agent: 'qwen', kind: 'intent' }))).toBe('LOCAL')
  })
  it('cuenta por día de quien mira y deja en cero los días vacíos', () => {
    const zone = process.env.TZ
    process.env.TZ = 'America/Bogota'
    onTestFinished(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone })
    const now = Date.UTC(2026, 10, 24, 3, 0) / 1000 // 23-nov 22:00 en Bogotá
    const hoy = Date.UTC(2026, 10, 23, 6, 0) / 1000
    const ayer = Date.UTC(2026, 10, 23, 4, 0) / 1000 // 22-nov 23:00 en Bogotá
    expect(eventsPerDay([ev({ ts: hoy }), ev({ ts: ayer })], now)).toEqual([0, 0, 0, 0, 0, 1, 1])
    expect(eventsPerDay([], now)).toEqual([0, 0, 0, 0, 0, 0, 0])
  })
})
