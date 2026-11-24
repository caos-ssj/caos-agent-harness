import { useState } from 'react'

const memory = new Map<string, unknown>()
const PREFIX = 'lab-kept:'

/** State that outlives its console: switching machines, closing the panel or reloading the tab keeps what was typed. */
export function useKept<T>(key: string, initial: T): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => {
    if (memory.has(key)) return memory.get(key) as T
    try {
      const raw = sessionStorage.getItem(PREFIX + key)
      if (raw !== null) return JSON.parse(raw) as T
    } catch { /* private window or a broken entry: start clean */ }
    return initial
  })
  return [value, next => {
    memory.set(key, next)
    try { sessionStorage.setItem(PREFIX + key, JSON.stringify(next)) } catch { /* memory still keeps it */ }
    setValue(next)
  }]
}

/** Tests share one module: this forgets everything between them. */
export function forgetKept() {
  memory.clear()
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k)
  } catch { /* nothing stored */ }
}
