import { describe, it, expect } from 'vitest'
import { needsChipBorder, textColorForBg } from './regex-preset-colors'

describe('textColorForBg', () => {
  it('picks readable text for the new presets', () => {
    expect(textColorForBg('#d2b48c')).toBe('#171821')
    expect(textColorForBg('#795548')).toBe('#ffffff')
    expect(textColorForBg('#f5f5f5')).toBe('#171821')
    expect(textColorForBg('#212121')).toBe('#ffffff')
  })
})

describe('needsChipBorder', () => {
  it('flags only very dark colors', () => {
    expect(needsChipBorder('#212121')).toBe(true)
    expect(needsChipBorder('#ffee58')).toBe(false)
  })
})
