/** Two short, quiet notes: something arrived, something was saved. Nothing sounds before the person has touched the page, or if they turned it off. */
const KEY = 'lab-sound'
export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off' } catch { return true } }
export const setSound = (on: boolean) => { try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* private window: on for this visit */ } }

let ctx: AudioContext | null = null
export function chime(kind: 'arrived' | 'saved') {
  if (!soundOn() || typeof AudioContext === 'undefined' || navigator.userActivation?.hasBeenActive === false) return
  try {
    ctx ??= new AudioContext()
    const now = ctx.currentTime
    for (const [k, hz] of (kind === 'arrived' ? [523.25, 783.99] : [392, 523.25, 659.25]).entries()) {
      const osc = ctx.createOscillator(), gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = hz
      gain.gain.setValueAtTime(0, now + k * .11)
      gain.gain.linearRampToValueAtTime(.045, now + k * .11 + .02)
      gain.gain.exponentialRampToValueAtTime(.0001, now + k * .11 + .55)
      osc.connect(gain).connect(ctx.destination)
      osc.start(now + k * .11)
      osc.stop(now + k * .11 + .6)
    }
  } catch { /* no audio here: the room is silent */ }
}
