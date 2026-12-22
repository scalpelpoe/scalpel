import { describe, expect, it } from 'vitest'
import type { RegexPreset } from '@shared/types'
import { duplicatePreset } from './duplicate-preset'

const preset = (id: string, name?: string): RegexPreset => ({
  id,
  name,
  color: '#66bb6a',
  generator: 'maps',
  tags: [{ text: 'Quant 90', color: '#fff', source: 'qualifier' }],
  avoid: [1, 2],
  want: [3],
  wantMode: 'all',
  qualifiers: { quantity: 90 },
  nightmare: false,
  regex: '"ua"',
})

describe('duplicatePreset', () => {
  it('copies every setting under a new id and a "copy" name', () => {
    const original = preset('a', 'High quant')
    const copy = duplicatePreset(original, [original])

    expect(copy.id).not.toBe('a')
    expect(copy.name).toBe('High quant copy')
    expect({ ...copy, id: 'a', name: 'High quant' }).toEqual(original)
  })

  it('does not add copies to the favourites ring', () => {
    const original = { ...preset('a', 'High quant'), favorite: true }
    expect(duplicatePreset(original, [original]).favorite).toBeUndefined()
    expect(original.favorite).toBe(true)
  })

  it('shares no arrays or objects with the original', () => {
    const original = preset('a', 'High quant')
    const copy = duplicatePreset(original, [original])

    copy.avoid.push(9)
    copy.qualifiers.quantity = 1
    copy.tags?.push({ text: 'x', color: '#000' })

    expect(original.avoid).toEqual([1, 2])
    expect(original.qualifiers).toEqual({ quantity: 90 })
    expect(original.tags).toHaveLength(1)
  })

  it('numbers the name when the copy name is already taken', () => {
    const original = preset('a', 'High quant')
    const saved = [original, preset('b', 'High quant copy'), preset('c', 'High quant copy 2')]

    expect(duplicatePreset(original, saved).name).toBe('High quant copy 3')
  })

  it('names a copy of an unnamed preset after its id, as the grid shows it', () => {
    const original = preset('abcdef123', undefined)

    expect(duplicatePreset(original, [original]).name).toBe('Preset abcdef copy')
  })
})
