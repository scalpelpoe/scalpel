import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const writeSpy = vi.fn()
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    writeFileSync: (...args: Parameters<typeof actual.writeFileSync>) => {
      writeSpy(...args)
      return actual.writeFileSync(...args)
    },
  }
})

import { parseFilterFile } from './parser'
import { applyBaseTypeMoves } from './writer'

const SOURCE = [
  'Show',
  '\tBaseType "A" "B"',
  '\tSetFontSize 40',
  '',
  'Show',
  '\tBaseType "C"',
  '\tBaseType "D"',
  '\tSetFontSize 30',
  '',
  'Show',
  '\tBaseType "E"',
  '\tSetFontSize 20',
].join('\n')

describe('applyBaseTypeMoves', () => {
  it('applies moves across blocks through a line shift and writes once', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wbatch-'))
    const p = join(dir, 'o.filter')
    const file = parseFilterFile(p, SOURCE)
    writeSpy.mockClear()

    const results = applyBaseTypeMoves(file, [
      // Empties block 1's first BaseType line, shifting every later line up by one.
      { baseType: 'C', fromBlockIndex: 1, toBlockIndex: 0 },
      { baseType: 'A', fromBlockIndex: 0, toBlockIndex: 2 },
      { baseType: 'E', fromBlockIndex: 2, toBlockIndex: 1 },
    ])

    expect(results).toEqual([
      { added: true, stripped: true },
      { added: true, stripped: true },
      { added: true, stripped: true },
    ])
    expect(writeSpy).toHaveBeenCalledTimes(1)
    expect(readFileSync(p, 'utf-8')).toBe(
      [
        'Show',
        '\tBaseType "B" "C"',
        '\tSetFontSize 40',
        '',
        'Show',
        '\tBaseType "D" "E"',
        '\tSetFontSize 30',
        '',
        'Show',
        '\tBaseType "A"',
        '\tSetFontSize 20',
      ].join('\n'),
    )
    expect(file.rawLines.join('\n')).toBe(readFileSync(p, 'utf-8'))
  })

  it('writes nothing when no move changes a line', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wbatch-'))
    const p = join(dir, 'o.filter')
    const file = parseFilterFile(p, SOURCE)
    writeSpy.mockClear()
    // Same block: skipped. Absent base: neither added to nor found in the source.
    const results = applyBaseTypeMoves(file, [
      { baseType: 'A', fromBlockIndex: 0, toBlockIndex: 0 },
      { baseType: 'Z', fromBlockIndex: 0, toBlockIndex: 99 },
    ])
    expect(results).toEqual([
      { added: false, stripped: false },
      { added: false, stripped: false },
    ])
    expect(writeSpy).not.toHaveBeenCalled()
  })
})
