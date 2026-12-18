export type Format = 'wide' | 'vertical' | 'square'
export const FORMATS: Record<Format, { label: string; width: number; height: number }> = {
  wide: { label: '16:9', width: 1920, height: 1080 },
  vertical: { label: '9:16', width: 1080, height: 1920 },
  square: { label: '1:1', width: 1080, height: 1080 },
}

/** X takes MP4; WebM is the fallback where the browser cannot encode it. */
export function pickMime(supported: (type: string) => boolean): string | null {
  return ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(supported) ?? null
}

export const stamp = (at: Date) => at.toISOString().slice(0, 19).replace(/[T:]/g, '-')

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** The words of the tour, inside the film: the recorder copies the canvas and not the page. */
function drawCaption(c: CanvasRenderingContext2D, say: { name: string; what: string; gets: string; color: string }, width: number, height: number, u: number) {
  const x = 60 * u, wide = Math.min(width - 120 * u, 980 * u), sans = '"IBM Plex Sans", "Segoe UI", sans-serif'
  const lines = (text: string, font: string) => {
    c.font = font
    const out: string[] = []
    let now = ''
    for (const word of text.split(' ')) {
      if (now && c.measureText(`${now} ${word}`).width > wide) { out.push(now); now = word } else now = now ? `${now} ${word}` : word
    }
    return [...out, now]
  }
  const what = lines(say.what, `400 ${34 * u}px ${sans}`), gets = lines(say.gets, `500 ${30 * u}px ${sans}`)
  const high = (96 + what.length * 44 + gets.length * 40 + 24) * u
  const top = height - high - (width < height ? 190 : 60) * u
  c.fillStyle = 'rgba(8, 12, 18, .66)'
  c.beginPath(); c.roundRect(x - 34 * u, top - 34 * u, wide + 68 * u, high + 44 * u, 26 * u); c.fill()
  c.fillStyle = say.color
  c.fillRect(x - 34 * u, top - 4 * u, 6 * u, high - 16 * u)
  c.textAlign = 'left'
  c.fillStyle = '#F4F8FC'
  c.font = `600 ${58 * u}px ${sans}`
  c.fillText(say.name, x, top + 48 * u)
  c.fillStyle = '#D3DEE8'
  c.font = `400 ${34 * u}px ${sans}`
  what.forEach((l, i) => c.fillText(l, x, top + (108 + i * 44) * u))
  c.fillStyle = say.color
  c.font = `500 ${30 * u}px ${sans}`
  gets.forEach((l, i) => c.fillText(l, x, top + (116 + what.length * 44 + i * 40) * u))
}

/** Paints the scene and its mark into one canvas: what is saved always carries the mark. */
export function createRecorder(mark: () => { title: string; note: string; caption?: { name: string; what: string; gets: string; color: string } }) {
  const out = document.createElement('canvas')
  const ctx = out.getContext('2d')!
  let size: Format | null = null
  let media: MediaRecorder | null = null
  let due = 0
  let shot: ((blob: Blob | null) => void) | null = null

  function paint(source: HTMLCanvasElement) {
    if (!size || (!media && !shot)) return
    // 30 steady frames beat 60 uneven ones: encoding shares the machine with the scene
    const now = performance.now()
    if (!shot) {
      if (now < due) return
      // Counts from when the frame was due, not from when it arrived: late frames do not slow the film down
      due = Math.max(due + 1000 / 30, now - 1000 / 30)
    }
    const { width, height } = FORMATS[size]
    if (out.width !== width || out.height !== height) {
      out.width = width
      out.height = height
    }
    // Same proportions on screen and on file, so this never stretches; the crop only absorbs rounding
    const scale = Math.max(width / source.width, height / source.height)
    const w = source.width * scale, h = source.height * scale
    ctx.drawImage(source, (width - w) / 2, (height - h) / 2, w, h)
    const { title, note, caption } = mark()
    const u = Math.min(width, height) / 1080
    if (caption) drawCaption(ctx, caption, width, height, u)
    ctx.textBaseline = 'alphabetic'
    ctx.font = `600 ${24 * u}px "JetBrains Mono", monospace`
    const right = width - 36 * u, base = height - 36 * u
    const wide = Math.max(ctx.measureText(title).width, ctx.measureText(note).width)
    ctx.fillStyle = 'rgba(7, 9, 14, .62)'
    ctx.fillRect(right - wide - 22 * u, base - 62 * u, wide + 44 * u, 84 * u)
    ctx.textAlign = 'right'
    ctx.fillStyle = '#F4F1EC'
    ctx.fillText(title, right, base - 30 * u)
    ctx.fillStyle = '#B8C4D0'
    ctx.font = `500 ${20 * u}px "JetBrains Mono", monospace`
    ctx.fillText(note, right, base)
    if (shot) {
      const done = shot
      shot = null
      out.toBlob(done, 'image/png')
    }
  }

  return {
    paint,
    get recording() { return media !== null },
    async photo(format: Format): Promise<string> {
      size = format
      const blob = await new Promise<Blob | null>(resolve => { shot = resolve })
      if (!blob) throw new Error('empty capture')
      const name = `caos-lab-${format}-${stamp(new Date())}.png`
      save(blob, name)
      return name
    },
    start(format: Format): string {
      const type = typeof MediaRecorder === 'undefined' ? null : pickMime(t => MediaRecorder.isTypeSupported(t))
      if (!type || media) throw new Error('recording is not available')
      size = format
      out.width = FORMATS[format].width
      out.height = FORMATS[format].height
      const name = `caos-lab-${format}-${stamp(new Date())}.${type.startsWith('video/mp4') ? 'mp4' : 'webm'}`
      const chunks: Blob[] = []
      const recorder = new MediaRecorder(out.captureStream(), { mimeType: type, videoBitsPerSecond: 14_000_000 })
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      recorder.onstop = () => {
        media = null
        if (chunks.length) save(new Blob(chunks, { type }), name)
      }
      media = recorder
      recorder.start(1000)
      return name
    },
    stop() {
      if (media && media.state !== 'inactive') media.stop()
    },
  }
}
