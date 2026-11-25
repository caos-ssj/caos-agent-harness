/** Whether the room is drawn. An address that asks for one or the other wins, then what was chosen last, then what this machine can do. */
const KEY = 'lab-view'
export const rememberView = (flat: boolean) => { try { localStorage.setItem(KEY, flat ? '2d' : '3d') } catch { /* private window: chosen again next time */ } }

/** A drawing made by the processor is a slide show: the same lab is read better flat. Where it cannot even be asked, the room tries,
 * and opens flat if it fails. */
export function canDraw(): boolean {
  if (typeof document === 'undefined' || typeof WebGL2RenderingContext === 'undefined') return true
  try {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true })
    if (!gl) return false
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return !/swiftshader|llvmpipe|software|basic render/i.test(name)
  } catch { return false }
}

export function startsFlat(search: string, draws: () => boolean = canDraw): boolean {
  const params = new URLSearchParams(search)
  if (params.get('plano') === '1') return true
  if (params.get('prueba3d') === '1') return false
  try {
    const kept = localStorage.getItem(KEY)
    if (kept) return kept === '2d'
  } catch { /* nothing kept */ }
  return !draws()
}
