import { LAB, LAB_SHAPES } from './lab'
import { EN, EN_INLINE, EN_PATTERNS } from './en'

export type Lang = 'en' | 'es'
const KEY = 'caos-lang'
const ATTRS = ['title', 'placeholder', 'aria-label', 'alt']

/** The saved choice; without one, English. */
export function getLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'en' || saved === 'es') return saved
  } catch { /* private mode: fall through to English */ }
  return 'en'
}

export function setLang(lang: Lang): void {
  try {
    localStorage.setItem(KEY, lang)
  } catch { /* private mode: the choice lasts until the page closes */ }
  window.location.reload()
}

/** The English for one piece of text, or the text itself when there is none. Spacing around it is kept. */
export function translate(text: string): string {
  const core = text.trim()
  if (!core) return text
  const lead = text.slice(0, text.indexOf(core)), tail = text.slice(text.indexOf(core) + core.length)
  const hit = EN[core]
  if (hit !== undefined) return lead + hit + tail
  for (const [re, rep] of EN_PATTERNS) {
    if (re.test(core)) return lead + EN_INLINE.reduce((t, [es, en]) => t.split(es).join(en), translate(core.replace(re, rep as string))) + tail   // a second pass: what the pattern kept may be in the list
  }
  const parts = core.split(/( · |: )/)   // "Plan: solo lectura", "3 skill(s) de Código & Infra": each side on its own
  if (parts.length > 1) {
    const done = parts.map((p, i) => (i % 2 ? p : translate(p)))
    if (done.join('') !== core) return lead + done.join('') + tail
  }
  return text
}

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** With few words around it, a gap only takes a figure or one word: the sentences people write must not match by chance. */
const SHAPES = LAB_SHAPES.map(([en, es]) => {
  const words = en.replace(/§/g, '').trim().split(/\s+/).filter(w => /[a-z]/i.test(w)).length
  const gap = words > 3 ? '(.+?)' : en.startsWith('§') && words < 3 ? '([\\d.,:/—−%]+)' : '(\\S+)'
  return [new RegExp(`^${literal(en).split('§').join(gap)}$`), es] as const
})

/** The Spanish of something the lab says, or the text itself when there is none. */
export function labToSpanish(text: string): string {
  const core = text.trim()
  if (!core) return text
  const at = text.indexOf(core), around = (s: string) => text.slice(0, at) + s + text.slice(at + core.length)
  const hit = LAB[core]
  if (hit !== undefined) return around(hit)
  for (const [re, es] of SHAPES) {
    const m = re.exec(core)
    if (!m) continue
    let k = 1
    return around(es.replace(/§/g, () => LAB[m[k]] !== undefined ? LAB[m[k++]] : m[k++] ?? ''))
  }
  const parts = core.split(/( · )/)
  if (parts.length > 1) return around(parts.map((p, i) => (i % 2 ? p : labToSpanish(p))).join(''))
  return text
}

/** What the lab draws on its screens goes through here too. */
function speakSpanishOnCanvas(): void {
  const proto = typeof CanvasRenderingContext2D === 'undefined' ? null : CanvasRenderingContext2D.prototype
  if (!proto) return
  const draw = proto.fillText
  proto.fillText = function (text: string, x: number, y: number, max?: number) {
    const said = labToSpanish(text)
    return max === undefined ? draw.call(this, said, x, y) : draw.call(this, said, x, y, max)
  }
}

let speak: (text: string) => string = translate
/** In Spanish only the lab is translated: the office is written in it. */
let within: string | null = null

function walk(root: Node): void {
  if (within) {
    const el = root.nodeType === Node.ELEMENT_NODE ? root as Element : root.parentElement
    if (!el) return
    if (!el.closest(within)) { if (root.nodeType === Node.ELEMENT_NODE) el.querySelectorAll(within).forEach(visit); return }
  }
  visit(root)
}

function visit(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) {
    const t = root as Text
    const next = speak(t.data)
    if (next !== t.data) t.data = next
    return
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return
  const el = root as Element
  if (['SCRIPT', 'STYLE'].includes(el.tagName)) return
  for (const a of ATTRS) {
    const v = el.getAttribute(a)
    if (v) {
      const next = speak(v)
      if (next !== v) el.setAttribute(a, next)
    }
  }
  if (['CODE', 'PRE', 'TEXTAREA'].includes(el.tagName)) return   // what is typed or quoted is never translated
  el.childNodes.forEach(visit)
}

/** Translates the page now and keeps translating what React draws later: the office into English, or the lab into Spanish. */
export function startTranslator(root: HTMLElement = document.body): void {
  const lang = getLang()
  document.documentElement.lang = lang
  speak = lang === 'en' ? translate : labToSpanish
  within = lang === 'en' ? null : '.spike'
  if (lang === 'es') speakSpanishOnCanvas()
  let queued = false
  const pending = new Set<Node>()
  const flush = () => {
    queued = false
    obs.disconnect()
    pending.forEach(walk)
    pending.clear()
    obs.observe(root, opts)
  }
  const opts: MutationObserverInit = { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS }
  const obs = new MutationObserver((muts) => {
    for (const m of muts) pending.add(m.type === 'childList' ? m.target : m.target)
    if (!queued) {
      queued = true
      window.setTimeout(flush, 40)
    }
  })
  walk(root)
  obs.observe(root, opts)
}
