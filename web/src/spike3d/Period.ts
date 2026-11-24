export type Period = 'día' | 'noche'
export type DayPhase = 'amanecer' | 'día' | 'atardecer' | 'noche'

export interface BogotaClock {
  period: Period
  phase: DayPhase
  hour: number
  minute: number
  label: string
  sunElevation: number
  daylightFactor: number
}

const partsInBogota = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Bogota',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function bogotaHourMinute(time: number | Date): { hour: number; minute: number } {
  const parts = partsInBogota.formatToParts(time)
  const hour = Number(parts.find(part => part.type === 'hour')?.value ?? '0')
  const minute = Number(parts.find(part => part.type === 'minute')?.value ?? '0')
  return { hour, minute }
}

export function phaseFromHourMinute(hour: number, minute: number): DayPhase {
  const mins = hour * 60 + minute
  // Colombia (equatorial UTC-5): sunrise ~05:45-06:15, sunset ~17:45-18:15
  if (mins >= 5 * 60 + 30 && mins < 7 * 60 + 30) return 'amanecer'
  if (mins >= 7 * 60 + 30 && mins < 17 * 60 + 15) return 'día'
  if (mins >= 17 * 60 + 15 && mins < 19 * 60) return 'atardecer'
  return 'noche'
}

export function phaseLabel(phase: DayPhase): string {
  switch (phase) {
    case 'amanecer':
      return 'Dawn'
    case 'día':
      return 'Day'
    case 'atardecer':
      return 'Dusk'
    case 'noche':
      return 'Night'
  }
}

export function phaseToPeriod(phase: DayPhase): Period {
  return phase === 'día' || phase === 'amanecer' ? 'día' : 'noche'
}

export function bogotaClock(now: Date | number = Date.now()): BogotaClock {
  const { hour, minute } = bogotaHourMinute(now)
  const period: Period = hour >= 6 && hour < 18 ? 'día' : 'noche'
  const phase = phaseFromHourMinute(hour, minute)
  const hh = String(hour).padStart(2, '0')
  const mm = String(minute).padStart(2, '0')
  const hours = hour + minute / 60
  const sunElevation = Math.sin(((hours - 6) / 12) * Math.PI)
  const daylightFactor = period === 'día' ? Math.max(0.18, sunElevation) : 0
  return {
    period,
    phase,
    hour,
    minute,
    label: `${hh}:${mm}`,
    sunElevation,
    daylightFactor,
  }
}

export function periodInBogota(time: number | Date = Date.now()): Period {
  return bogotaHourMinute(time).hour >= 6 && bogotaHourMinute(time).hour < 18 ? 'día' : 'noche'
}

export function phaseInBogota(time: number | Date = Date.now()): DayPhase {
  const { hour, minute } = bogotaHourMinute(time)
  return phaseFromHourMinute(hour, minute)
}
