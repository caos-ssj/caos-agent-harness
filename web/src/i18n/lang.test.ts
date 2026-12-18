import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OfficeLab } from '../api'
import { mutationScore } from '../spike3d/labData'
import { getLang } from '.'

afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

describe('first-run language', () => {
  it.each([['en-US', 'en'], ['fr-FR', 'en'], ['es-CO', 'en'], ['ES', 'en']])('%s opens in %s', (browser, lang) => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(browser)
    expect(getLang()).toBe(lang)
  })
  it('keeps a saved choice over the browser', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US')
    localStorage.setItem('caos-lang', 'es')
    expect(getLang()).toBe('es')
  })
})

it('draws no score for a project without its own report', () => {
  const lab = (caught: number, total: number) => ({ mutation: { caught, total } }) as OfficeLab
  expect(mutationScore(null)).toBe('—')
  expect(mutationScore(lab(0, 0))).toBe('—')
  expect(mutationScore(lab(2, 3))).toBe('2/3')
})
