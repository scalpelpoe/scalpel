import { describe, it, expect } from 'vitest'
import poe1Zones from './data/poe1-zones.json'
import poe2Zones from './data/poe2-zones.json'
import { isTownOrHideout } from './is-town-or-hideout'

const zoneIds = (data: { zonesByAct: { zones: { id: string }[] }[] }): string[] =>
  data.zonesByAct.flatMap((act) => act.zones.map((zone) => zone.id))

describe('isTownOrHideout', () => {
  describe('hideouts', () => {
    it('matches personal hideout', () => {
      expect(isTownOrHideout('HideoutLuxurious', 1)).toBe(true)
      expect(isTownOrHideout('HideoutLuxurious', 2)).toBe(true)
    })

    it('matches guild hideout', () => {
      expect(isTownOrHideout('GuildHideout', 1)).toBe(true)
    })

    it('matches case-insensitively', () => {
      expect(isTownOrHideout('foohideoutbar', 1)).toBe(true)
    })
  })

  describe('PoE1 towns', () => {
    // Codes seen in a real Client.txt.
    it.each([
      '1_1_town',
      '1_2_town',
      '1_3_town',
      '1_4_town',
      '1_5_town',
      '2_6_town',
      '2_7_town',
      '2_8_town',
      '2_9_town',
      '2_10_town',
      '2_11_endgame_town',
      'KalguuranSettlersLeague',
    ])('matches logged code %s', (code) => {
      expect(isTownOrHideout(code, 1)).toBe(true)
    })

    // Not seen in a log, but recognised by earlier releases.
    it.each([
      '2_1_town',
      '3_town',
      '4_town',
      '5_town',
      '6_town',
      '7_town',
      '8_town',
      '9_town',
      '10_town',
      'EpilogueTown',
    ])('still matches %s', (code) => {
      expect(isTownOrHideout(code, 1)).toBe(true)
    })

    it('does not match PoE1 town codes when checking against PoE2', () => {
      expect(isTownOrHideout('1_1_town', 2)).toBe(false)
      expect(isTownOrHideout('KalguuranSettlersLeague', 2)).toBe(false)
    })
  })

  describe('PoE2 towns', () => {
    // Codes seen in a real Client.txt. The casing differs between them.
    it.each([
      'G1_town',
      'G2_town',
      'G3_town',
      'G4_town',
      'P1_Town',
      'P2_Town',
      'P3_Town',
      'G_Endgame_Town',
    ])('matches logged code %s', (code) => {
      expect(isTownOrHideout(code, 2)).toBe(true)
    })

    it.each(['C_G1_town', 'C_G2_town', 'C_G3_town'])('still matches %s', (code) => {
      expect(isTownOrHideout(code, 2)).toBe(true)
    })
  })

  describe('real zones', () => {
    it('does not match a campaign zone', () => {
      expect(isTownOrHideout('1_1_1', 1)).toBe(false)
      expect(isTownOrHideout('G1_1_2', 2)).toBe(false)
    })

    it('does not match a map zone', () => {
      expect(isTownOrHideout('MapWorldsAtoll', 1)).toBe(false)
    })

    it.each([
      'MapWorldsCrimsonTownship',
      'AfflictionTown4',
      'SettlersBossAlleyway',
    ])('does not match PoE1 zone %s, which only looks like a town', (code) => {
      expect(isTownOrHideout(code, 1)).toBe(false)
    })

    it('does not match a PoE2 zone that only looks like a town', () => {
      expect(isTownOrHideout('Delirium_Act1Town_Quest', 2)).toBe(false)
    })

    it('matches only the act towns in the bundled campaign zone lists', () => {
      expect(zoneIds(poe1Zones).filter((id) => isTownOrHideout(id, 1))).toEqual([
        '1_1_town',
        '1_2_town',
        '1_3_town',
        '1_4_town',
        '1_5_town',
        '2_6_town',
        '2_7_town',
        '2_8_town',
        '2_9_town',
        '2_10_town',
        '2_11_endgame_town',
      ])
      expect(zoneIds(poe2Zones).filter((id) => isTownOrHideout(id, 2))).toEqual([
        'G1_town',
        'G2_town',
        'G3_town',
        'G4_town',
      ])
    })

    it('safe-fails to false on unknown codes', () => {
      expect(isTownOrHideout('SomeUnknownCode', 1)).toBe(false)
      expect(isTownOrHideout('', 1)).toBe(false)
    })
  })
})
