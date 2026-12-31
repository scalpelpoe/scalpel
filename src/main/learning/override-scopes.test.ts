// src/main/learning/override-scopes.test.ts
import { defaultPoeItem } from '@shared/poe-item'
import { describe, expect, it } from 'vitest'
import { overrideScopesFor } from './override-scopes'

const all = { kind: 'all', value: '' }

describe('overrideScopesFor', () => {
  it('gives a rare base, class and all, narrow to wide', () => {
    const item = defaultPoeItem({ rarity: 'Rare', itemClass: 'Rings', baseType: 'Two-Stone Ring', name: 'Doom Loop' })
    expect(overrideScopesFor(item)).toEqual([
      { kind: 'base', value: 'Two-Stone Ring' },
      { kind: 'class', value: 'Rings' },
      all,
    ])
  })

  it('gives a unique its name and all', () => {
    const item = defaultPoeItem({
      rarity: 'Unique',
      itemClass: 'Belts',
      baseType: 'Leather Belt',
      name: 'Headhunter',
    })
    expect(overrideScopesFor(item)).toEqual([{ kind: 'unique', value: 'Headhunter' }, all])
  })

  it('gives an unidentified unique only all', () => {
    const item = defaultPoeItem({ rarity: 'Unique', itemClass: 'Belts', name: 'Leather Belt', identified: false })
    expect(overrideScopesFor(item)).toEqual([all])
  })

  it('keeps the Foulborn prefix', () => {
    const item = defaultPoeItem({ rarity: 'Unique', name: 'Foulborn Headhunter' })
    expect(overrideScopesFor(item)[0]).toEqual({ kind: 'unique', value: 'Foulborn Headhunter' })
  })

  it.each([
    ['Runeforged Vaal Regalia', 'Vaal Regalia'],
    ['Runemastered Vaal Regalia', 'Vaal Regalia'],
    ['Superior Vaal Regalia', 'Vaal Regalia'],
  ])('uses the bare base for %s', (baseType, bare) => {
    const item = defaultPoeItem({ rarity: 'Rare', itemClass: 'Body Armours', baseType })
    expect(overrideScopesFor(item)[0]).toEqual({ kind: 'base', value: bare })
  })

  it('drops the tier from a map base', () => {
    const item = defaultPoeItem({ rarity: 'Rare', itemClass: 'Maps', baseType: 'Superior Map (Tier 16)' })
    expect(overrideScopesFor(item)).toEqual([{ kind: 'base', value: 'Map' }, { kind: 'class', value: 'Maps' }, all])
  })

  it('offers a gem its name and class', () => {
    const item = defaultPoeItem({ rarity: 'Gem', itemClass: 'Skill Gems', baseType: 'Arc', name: 'Arc' })
    expect(overrideScopesFor(item)).toEqual([
      { kind: 'base', value: 'Arc' },
      { kind: 'class', value: 'Skill Gems' },
      all,
    ])
  })

  it('leaves out a line with no value', () => {
    expect(overrideScopesFor(defaultPoeItem({ rarity: 'Rare', itemClass: 'Rings' }))).toEqual([
      { kind: 'class', value: 'Rings' },
      all,
    ])
    expect(overrideScopesFor(defaultPoeItem({ rarity: 'Rare', baseType: 'Ruby Ring' }))).toEqual([
      { kind: 'base', value: 'Ruby Ring' },
      all,
    ])
  })
})
