import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ModLine, SnapshotItem } from '@scalpel/stream-contract'
import streamData from '@shared/data/tiers/stream-tiers-poe2.json'
import data from '@shared/data/tiers/tiers-poe2.json'
import type { StreamTierDataset, TierDataset } from '@shared/data/tiers/types'
import { describe, expect, it } from 'vitest'
import { enrichCharacter } from './enrich'
import { normalizeCharacter } from './normalize'
import { NinjaCharacterSchema, type NinjaItemData } from './sources/ninja-types'
import { applyTextTiers } from './text-tiers'

const dataset = data as unknown as TierDataset
const stream = streamData as unknown as StreamTierDataset

type Text = string | ModLine

function labels(
  baseType: string,
  lines: Text[],
  patch: Partial<SnapshotItem> = {},
  quality?: string,
): Array<string | undefined> {
  const item = {
    rarity: 'rare',
    baseType,
    flags: {},
    sections: [{ kind: 'explicit', lines: lines.map((l) => (typeof l === 'string' ? { text: l } : { ...l })) }],
    ...patch,
  } as unknown as SnapshotItem
  const properties = quality ? [{ name: quality, values: [['+20%', 1]] }] : []
  applyTextTiers(item, { properties } as unknown as NinjaItemData, dataset, stream)
  return item.sections.flatMap((s) => s.lines).map((l) => l.tier?.label)
}

const VEST: Text[] = [
  '+87 to Evasion Rating',
  '40% increased Evasion Rating',
  '+158 to maximum Life',
  '+25 to Dexterity',
  { text: '99% increased Evasion Rating', desecrated: true },
]

describe('applyTextTiers', () => {
  it('agrees with every tier found by mod id on a real character', () => {
    const character = NinjaCharacterSchema.parse(
      JSON.parse(readFileSync(resolve(__dirname, '__fixtures__/ninja-character.json'), 'utf8')),
    )
    const tiersOf = (withIds: boolean): Map<string, string | undefined> => {
      const normalized = normalizeCharacter(character, { now: new Date(), hideCharacterName: false })
      if (!withIds) for (const raw of normalized.sourceOf.values()) raw.mods = undefined
      enrichCharacter(normalized, { tierData: dataset, streamTierData: stream, uniquePrice: () => undefined })
      return new Map(
        [...normalized.sourceOf.keys()].flatMap((item, i) =>
          item.sections
            .filter((s) => s.kind === 'explicit')
            .flatMap((s) => s.lines)
            .map((l): [string, string | undefined] => [`${i} ${l.text}`, l.tier?.label]),
        ),
      )
    }
    const byId = tiersOf(true)
    const byText = [...tiersOf(false)].filter(([, label]) => label)
    expect(byText.length).toBeGreaterThanOrEqual(30)
    // The amulet is sanctified, so its tiers are estimates ("~P1"); they must still be the right ones.
    for (const [line, label] of byText) expect(`${line}: ${label?.replace('~', '')}`).toBe(`${line}: ${byId.get(line)}`)
  })

  it('uses the prefix limit to see that two lines are one hybrid mod', () => {
    // Life and the desecrated line take two prefixes, so flat and % evasion share the third.
    expect(labels('Slipstrike Vest', VEST)).toEqual(['P1', 'P1', 'P5', 'S3', 'P2'])
  })

  it('leaves a line blank when more than one tier could print it', () => {
    // Rarity rolls as a prefix and as a suffix.
    expect(labels('Gold Ring', ['17% increased Rarity of Items found'])).toEqual([undefined])
  })

  it('leaves crafted lines and uniques alone', () => {
    const fire = '+40% to Fire Resistance'
    expect(labels('Gold Ring', [fire])).toEqual(['S2'])
    expect(labels('Gold Ring', [{ text: fire, crafted: true }])).toEqual([undefined])
    expect(labels('Gold Ring', [fire], { rarity: 'unique' })).toEqual([undefined])
  })

  it('marks tiers as estimates when values changed after they rolled', () => {
    // 36% and +50% are above what these mods can roll.
    const boots = ['36% increased Movement Speed', '+114 to maximum Life', '+50% to Lightning Resistance']
    expect(labels('Dragonscale Boots', boots, { flags: { sanctified: true } })).toEqual(['~P1', '~P3', '~S1'])
    expect(labels('Dragonscale Boots', boots, { flags: { corrupted: true } })).toEqual(['~P1', '~P3', '~S1'])
    // A corrupted item with nothing out of range is read as normal.
    expect(labels('Slipstrike Vest', VEST, { flags: { corrupted: true } })).toEqual(['P1', 'P1', 'P5', 'S3', 'P2'])
  })

  it('gives no estimate for a value far from every tier', () => {
    expect(labels('Gold Ring', ['+90% to Fire Resistance'], { flags: { sanctified: true } })).toEqual([undefined])
  })

  it('lets catalyst quality cast doubt only on mods it can scale', () => {
    // 36% is a second-tier roll, or a third-tier one raised by 20%.
    const fire = ['+36% to Fire Resistance']
    expect(labels('Gold Ring', fire)).toEqual(['S2'])
    expect(labels('Gold Ring', fire, {}, 'Quality (Attack Modifiers)')).toEqual(['S2'])
    expect(labels('Gold Ring', fire, {}, 'Quality (Fire Modifiers)')).toEqual([undefined])
  })
})
