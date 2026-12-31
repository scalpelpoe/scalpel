// src/main/learning/override-names.test.ts
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PriceCheckOverride } from '@shared/price-check-overrides'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { getPoeVersion, setPoeVersion } from '../game-state'
import { _setStatEntries } from '../trade/stat-matcher/stats-cache'
import { overrideName } from './override-names'

const entry = (id: string, over: Partial<PriceCheckOverride> = {}): PriceCheckOverride => ({
  scope: 'all',
  value: '',
  id,
  enabled: true,
  ...over,
})

const original = getPoeVersion()
afterEach(() => setPoeVersion(original))

beforeAll(() => {
  const ids = ['explicit', 'fractured', 'crafted', 'implicit', 'enchant', 'pseudo', 'rune', 'desecrated']
  _setStatEntries(ids.map((s) => ({ id: `${s}.stat_1`, text: '+# to maximum Life', type: s })))
})

describe('overrideName', () => {
  it('names the PoE2 socket filter like its chip', () => {
    expect(overrideName(entry('socket.rune_sockets'))).toBe('Augmentable Sockets')
  })

  it('uses the catalog text for trade stats', () => {
    expect(overrideName(entry('explicit.stat_1', { text: '+87 to maximum Life' }))).toBe('+# to maximum Life')
  })

  it.each([
    'fractured',
    'crafted',
    'implicit',
    'enchant',
    'pseudo',
    'rune',
    'desecrated',
  ])('tags %s stats', (source) => {
    expect(overrideName(entry(`${source}.stat_1`))).toBe(`+# to maximum Life (${source})`)
  })

  it('uses the saved text first for an entry with an option', () => {
    expect(overrideName(entry('explicit.stat_1', { option: 4, text: 'Adds Fire Damage' }))).toBe('Adds Fire Damage')
  })

  it('prefers the table over the saved text for fixed ids', () => {
    expect(overrideName(entry('socket.links', { text: '6L' }))).toBe('Linked Sockets')
    expect(overrideName(entry('misc.ilvl', { text: 'ilvl: 84' }))).toBe('Item Level')
    expect(overrideName(entry('misc.rarity'))).toBe('Item Rarity')
    expect(overrideName(entry('misc.basetype'))).toBe('Base Type')
  })

  it('reads influence and heist jobs from the id', () => {
    expect(overrideName(entry('misc.influence_elder'))).toBe('Elder')
    expect(overrideName(entry('misc.influence_searing_exarch'))).toBe('Searing Exarch')
    expect(overrideName(entry('heist.heist_lockpicking'))).toBe('Lockpicking')
    expect(overrideName(entry('heist.heist_brute_force'))).toBe('Brute Force')
    expect(overrideName(entry('heist.heist_counter_thaumaturgy'))).toBe('Counter-Thaumaturgy')
  })

  it('names crit and ward per game', () => {
    setPoeVersion(1)
    expect(overrideName(entry('weapon.crit'))).toBe('Critical Strike Chance')
    expect(overrideName(entry('defence.ward'))).toBe('Ward')
    setPoeVersion(2)
    expect(overrideName(entry('weapon.crit'))).toBe('Critical Hit Chance')
    expect(overrideName(entry('defence.ward'))).toBe('Runic Ward')
  })

  it('falls back to the saved text, then the raw id', () => {
    expect(overrideName(entry('explicit.stat_404', { text: 'Old Mod' }))).toBe('Old Mod')
    expect(overrideName(entry('explicit.stat_404', { text: '' }))).toBe('explicit.stat_404')
  })

  it('has a name for every fixed id the producers emit', () => {
    const dir = join(__dirname, '../trade/stat-matcher/producers')
    const tradeStat = /^(explicit|implicit|fractured|crafted|enchant|pseudo|rune|desecrated)\./
    const ids = new Set([
      'misc.mercenary_level',
      'misc.synthetic_ilvl',
      'ultimatum.challenge',
      'ultimatum.reward',
      'ultimatum.output',
      'ultimatum.input',
    ])
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue
      for (const [, id] of readFileSync(join(dir, file), 'utf8').matchAll(/\bid:\s*'([^']+)'/g)) {
        if (!tradeStat.test(id)) ids.add(id)
      }
    }
    expect(ids.size).toBeGreaterThan(50)
    // With no saved text, an unnamed id comes back as itself.
    expect([...ids].filter((id) => overrideName(entry(id)) === id)).toEqual([])
  })
})
