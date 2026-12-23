/* Based on poe2.re's number-regex generator. Above 100, use the same range
 * builder as bounded rolls so the selected minimum survives crossing hundreds.
 *
 *   round10  -- floor the value to the nearest 10 before building the pattern
 *               ("Round down to nearest 10", saves space).
 *   over100  -- append `|\d{3}` in the 10-99 branch so 3-digit rolls also match
 *               ("Match numbers over 100%", takes more space). */
export function generateNumberRegex(number: string, round10: boolean, over100: boolean): string {
  const over100mod = over100 ? '|\\d{3}' : ''
  const numbers = number.match(/\d/g)
  if (numbers === null) {
    return ''
  }
  const quant = round10 ? Math.floor(Number(numbers.join('')) / 10) * 10 : Number(numbers.join(''))
  if (Number.isNaN(quant) || quant === 0) {
    if (round10 && numbers.length === 1) {
      return '\\d'
    }
    return ''
  }
  if (quant > 999) return String(quant)
  if (quant > 100) return integerRange(quant, 999).replace(/\./g, '\\d')
  if (quant === 100) {
    return `\\d{3}`
  }
  if (quant > 9) {
    const str = quant.toString()
    const d0 = str[0]
    const d1 = str[1]
    if (str[1] === '0') {
      if (over100) {
        return `([${d0}-9]\\d${over100mod})`
      } else {
        return `[${d0}-9]\\d`
      }
    } else if (str[0] === '9') {
      return `(${d0}[${d1}-9]${over100mod})`
    } else {
      return `(${d0}[${d1}-9]|[${Number(d0) + 1}-9]\\d${over100mod})`
    }
  }
  if (quant <= 9) {
    return `([${quant}-9]|\\d\\d\\d?)`
  }
  return number
}

/** Based on poe2.re's generateNumberRangeRegex. Matches an inclusive [min, max] integer
 *  range. `.` stands for any digit (shorter than \d; callers escape when needed).
 *  The Relic and PoE1 Items generator expects a scalar fallback above two digits. */
export function generateNumberRangeRegex(min: string, max: string, round10: boolean, digitLimit: 2 | 3 = 2): string {
  const minDigits = min.match(/\d/g)
  const maxDigits = max.match(/\d/g)
  if (minDigits === null || maxDigits === null) {
    return ''
  }
  if (minDigits.length > digitLimit || maxDigits.length > digitLimit) {
    return ''
  }
  let lo = Number(minDigits.join(''))
  const hi = Number(maxDigits.join(''))
  // Round the selected minimum only. Flooring a real maximum of 35 would miss rolls 31-35.
  if (round10) lo = Math.floor(lo / 10) * 10
  if (Number.isNaN(lo) || Number.isNaN(hi) || lo < 0 || hi < lo) {
    return ''
  }

  return integerRange(lo, hi)
}

function integerRange(lo: number, hi: number): string {
  const parts: string[] = []
  if (lo <= 9) {
    parts.push(singleDigitPart(lo, Math.min(hi, 9)))
  }
  if (hi >= 10 && lo <= 99) {
    parts.push(...twoDigitParts(Math.max(lo, 10), Math.min(hi, 99)))
  }
  if (hi >= 100) {
    // Only the first and last hundreds can be partial. Group complete hundreds
    // together so a minimum of 200 still fits in a short stash search.
    const start = Math.max(lo, 100)
    const firstFull = Math.ceil(start / 100)
    const lastFull = Math.floor((hi + 1) / 100) - 1
    for (let h = Math.floor(start / 100); h <= Math.floor(hi / 100); h++) {
      if (h >= firstFull && h <= lastFull) {
        if (h === firstFull) parts.push(`${singleDigitPart(firstFull, lastFull)}..`)
      } else {
        const suffix = twoDigitParts(Math.max(start - h * 100, 0), Math.min(hi - h * 100, 99))
        parts.push(`${h}${alternatives(suffix)}`)
      }
    }
  }
  return alternatives(parts)
}

function alternatives(parts: string[]): string {
  return parts.length > 1 ? `(${parts.join('|')})` : parts[0]
}

function singleDigitPart(lo: number, hi: number): string {
  if (lo === hi) return `${lo}`
  return lo === 0 && hi === 9 ? '.' : `[${lo}-${hi}]`
}

function twoDigitParts(lo: number, hi: number): string[] {
  const a = Math.floor(lo / 10)
  const b = lo % 10
  const c = Math.floor(hi / 10)
  const d = hi % 10

  if (a === c) {
    if (b === d) return [`${a}${b}`]
    return [b === 0 && d === 9 ? `${a}.` : `${a}[${b}-${d}]`]
  }

  const parts: string[] = []
  if (b !== 0) {
    parts.push(b === 9 ? `${a}9` : `${a}[${b}-9]`)
  }
  const fullLo = b === 0 ? a : a + 1
  const fullHi = d === 9 ? c : c - 1
  if (fullLo <= fullHi) {
    parts.push(fullLo === fullHi ? `${fullLo}.` : `[${fullLo}-${fullHi}].`)
  }
  if (d !== 9) {
    parts.push(d === 0 ? `${c}0` : `${c}[0-${d}]`)
  }
  return parts
}

/** A known roll maximum takes precedence over the scalar over100 toggle.
 *  Anchor on the "(" in a rolled value such as "260(260-300)". */
export function generateBoundedValueRegex(min: string, max: string, round10: boolean, over100: boolean): string {
  const ranged = generateNumberRangeRegex(min, max, round10, 3)
  const number = ranged !== '' ? ranged : generateNumberRegex(min, round10, over100)
  return `${number.replace(/\./g, '\\d')}\\(`
}
