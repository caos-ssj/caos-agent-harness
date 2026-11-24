import { describe, expect, it } from 'vitest'
import { INSTRUMENTS, SECTOR_COLOR, signReading, type ZoneReadings } from './LabZones'

const empty: ZoneReadings = {
  lab: null, localServers: [], traceCount: null, running: null, queued: null, activeAgents: null, orchestrations: null, review: null,
}
const server = (over: object) => ({ name: 'qwen', online: false, working: 0, pending: 0, ...over })

describe('rótulos del laboratorio', () => {
  it('cubre los 8 instrumentos una sola vez y en orden', () => {
    expect(INSTRUMENTS.map(i => i.code)).toEqual(['01', '02', '03', '04', '05', '06', '07', '08'])
    expect(new Set(INSTRUMENTS.map(i => i.id)).size).toBe(8)
  })

  it('reserva el ámbar para «te necesita»', () => {
    for (const color of Object.values(SECTOR_COLOR)) expect(color.toUpperCase()).not.toBe('#FFB000')
  })

  it('sin lectura muestra guion, nunca una cifra inventada', () => {
    expect(signReading('mutacion', empty)).toBe('—')
    for (const id of ['local', 'osciloscopio', 'archivo', 'supercomputador', 'cerebro', 'muro-curvo'] as const) expect(signReading(id, empty)).toBe('—')
  })

  it('no da por encendido un servidor local solo porque una tarea te necesita', () => {
    const r = { ...empty, localServers: [server({ online: true, needsYou: true })] }
    expect(signReading('local', r)).toBe('0 running · 0 queued')
  })

  it('muestra las lecturas reales', () => {
    const lab = { mutation: { caught: 25, total: 26 } } as ZoneReadings['lab']
    const r = { ...empty, lab, running: 2, queued: 3, activeAgents: 1, review: 29 }
    expect(signReading('mutacion', r)).toBe('25/26')
    expect(signReading('supercomputador', r)).toBe('2 running · 3 queued')
    expect(signReading('osciloscopio', r)).toBe('1 active agent')
    expect(signReading('muro-curvo', r)).toBe('29 to decide')
  })
})
