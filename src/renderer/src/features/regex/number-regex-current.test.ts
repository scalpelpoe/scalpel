import { describe, it, expect } from 'vitest'
import { generateBoundedValueRegex, generateNumberRegex } from './number-regex-current'
import {
  generateBoundedValueRegex as upstreamBounded,
  generateNumberRegex as upstream,
} from './__fixtures__/poe2re/GenerateNumberRegexCurrent'

describe('generateNumberRegex parity with poe.re', () => {
  it('matches the vendored upstream for round10=false across 0..999', () => {
    for (let n = 0; n <= 999; n++) {
      expect(generateNumberRegex(String(n), false), `n=${n}`).toBe(upstream(String(n), false))
    }
  })

  it('matches the vendored upstream for round10=true across 0..999', () => {
    for (let n = 0; n <= 999; n++) {
      expect(generateNumberRegex(String(n), true), `n=${n}`).toBe(upstream(String(n), true))
    }
  })

  it('includes a 3-digit branch so high rolls (100+) match', () => {
    // Regression for the bug this fixed: the older generator emitted [4-9]\\d which
    // misses 100+ rolls; the current one must match them.
    const re = new RegExp(generateNumberRegex('40', false))
    expect(re.test('150')).toBe(true)
    expect(re.test('40')).toBe(true)
  })

  it('matches the vendored upstream for non-numeric and mixed inputs', () => {
    for (const input of ['', 'abc', '12.5', ' 42 ', '1a2', '0007', '1000', '12345']) {
      expect(generateNumberRegex(input, false), input).toBe(upstream(input, false))
      expect(generateNumberRegex(input, true), input).toBe(upstream(input, true))
    }
  })
})

describe('generateBoundedValueRegex parity with poe.re', () => {
  it('matches upstream across ranges, 3-digit fallbacks and decimals', () => {
    for (const [min, max] of [
      ['5', '15'],
      ['23', '27'],
      ['25', '20'],
      ['30', ''],
      ['120', '128'],
    ]) {
      for (const decimals of [false, true]) {
        expect(generateBoundedValueRegex(min, max, false, decimals)).toBe(upstreamBounded(min, max, false, decimals))
      }
    }
  })
})
