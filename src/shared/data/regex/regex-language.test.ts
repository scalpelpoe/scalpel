import { describe, expect, it } from 'vitest'
import { resolveRegexLanguage } from './regex-language'

describe('resolveRegexLanguage', () => {
  it('uses the pick when the game has it', () => {
    expect(resolveRegexLanguage(1, 'ru', 'en')).toBe('ru')
    expect(resolveRegexLanguage(2, 'en', 'tr')).toBe('en')
    expect(resolveRegexLanguage(1, 'tr', 'en')).toBe('en')
  })

  it('follows a Turkish app in PoE2 only, and keeps a Russian app on English', () => {
    expect(resolveRegexLanguage(2, '', 'tr')).toBe('tr')
    expect(resolveRegexLanguage(1, '', 'tr')).toBe('en')
    expect(resolveRegexLanguage(2, '', 'ru')).toBe('en')
  })
})
