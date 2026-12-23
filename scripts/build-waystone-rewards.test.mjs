import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { syncWaystoneRewards, waystoneBonuses } from './build-waystone-rewards.js'

const options = { name: 'Infernal', prefix: true, tags: ['map_key_low', 'map_key_high'] }
const tier = (tag, min, max = min) => ({
  type: 'MapMonsterDamageAsFire',
  name: 'Infernal',
  generation_type: 'prefix',
  spawn_weights: [{ tag, weight: 1 }],
  stats: [
    { id: 'map_map_item_drop_chance_+%_final_from_map', min: 15, max: 15 },
    { id: 'map_monster_potency_+%_final_from_map', min, max },
  ],
})

describe('waystone reward sync', () => {
  const low = tier('map_key_low', 16)
  const high = tier('map_key_high', 16)

  it('only uses matching affix slots and positive spawn weights', () => {
    expect(waystoneBonuses(options, [
      low, high,
      { ...high, generation_type: 'suffix', stats: [] },
      { ...high, spawn_weights: [{ tag: 'map_key_high', weight: 0 }], stats: [] },
    ])).toEqual({ type: low.type, rewards: { dropChance: 15, monsterEffectiveness: 16 } })
  })

  it('omits a bonus when different tiers or rolls could give different percentages', () => {
    for (const other of [tier('map_key_high', 15), tier('map_key_high', 16, 17)]) {
      expect(waystoneBonuses(options, [low, other]).rewards).toEqual({ dropChance: 15 })
    }
  })

  it('rejects incomplete and ambiguous joins', () => {
    expect(() => waystoneBonuses(options, [low])).toThrow(/Missing waystone tier/)
    expect(() => waystoneBonuses(options, [low, { ...high, type: 'AnotherMod' }])).toThrow(/Ambiguous/)
  })

  it('retains the previous file during a publishing delay and retries with unchanged tokens', async () => {
    const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
    const tokens = JSON.stringify({ tokens: [{ options }] })
    const mods = JSON.stringify({ low: { ...low, domain: 'area' }, high: { ...high, domain: 'area' } })
    const manifest = JSON.stringify({ files: [{ min: { path: 'mods.min.json', sha256: sha(mods) } }] })
    const files = new Map([['tokens', tokens]])
    const dir = mkdtempSync(join(tmpdir(), 'scalpel-waystone-rewards-'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const dest = join(dir, 'rewards.json')
      const previous = JSON.stringify({ byId: { 1: { type: 'Old', rewards: { packSize: 8 } } } })
      writeFileSync(dest, previous)
      const sync = () =>
        syncWaystoneRewards({
          patch: 'next',
          tokenUrl: 'tokens',
          sha256: sha(tokens),
          pinnedId: () => 42,
          dest,
          get: async (url) => {
            const file = files.get(url.split('/').at(-1))
            if (!file) throw new Error('HTTP 404')
            return Buffer.from(file)
          },
        })
      for (const published of [null, '{"files":[]}', manifest]) {
        if (published) files.set('manifest.json', published)
        await sync()
        expect(readFileSync(dest, 'utf8')).toBe(previous)
        expect(warn).toHaveBeenCalledWith(expect.stringMatching(/next.*Keeping previous waystone rewards/))
        warn.mockClear()
      }

      files.set('mods.min.json', 'corrupt')
      await expect(sync()).rejects.toThrow(/Checksum mismatch/)
      expect(readFileSync(dest, 'utf8')).toBe(previous)
      files.set('mods.min.json', mods)
      await sync()
      expect(JSON.parse(readFileSync(dest, 'utf8')).byId).toEqual({
        42: { type: low.type, rewards: { dropChance: 15, monsterEffectiveness: 16 } },
      })
    } finally {
      warn.mockRestore()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
