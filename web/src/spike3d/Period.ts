export type Period = 'día' | 'noche'
export type DayPhase = 'amanecer' | 'día' | 'atardecer' | 'noche'

export interface LocalClock {
  period: Period
  phase: DayPhase
  hour: number
  minute: number
  label: string
  sunElevation: number
  daylightFactor: number
}

/** The viewer's own clock: the room follows the hour of whoever looks at it. */
function localHourMinute(time: number | Date): { hour: number; minute: number } {
  const date = new Date(time)
  return { hour: date.getHours(), minute: date.getMinutes() }
}

export function phaseFromHourMinute(hour: number, minute: number): DayPhase {
  const mins = hour * 60 + minute
  // Fixed hours, close to the equator's: the room does not know the viewer's latitude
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

export function localClock(now: Date | number = Date.now()): LocalClock {
  const { hour, minute } = localHourMinute(now)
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

export function periodNow(time: number | Date = Date.now()): Period {
  return localHourMinute(time).hour >= 6 && localHourMinute(time).hour < 18 ? 'día' : 'noche'
}

export function phaseNow(time: number | Date = Date.now()): DayPhase {
  const { hour, minute } = localHourMinute(time)
  return phaseFromHourMinute(hour, minute)
}
