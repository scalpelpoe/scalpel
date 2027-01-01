// Checks the built files in packages/trade-extension/data. `npm run build-mod-pools` writes them, and git doesn't have
// them: these tests are for whoever builds the files, and are skipped elsewhere.

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'

const EXTENSION = new URL('../../packages/trade-extension/', import.meta.url)
const read = (file) => fs.readFileSync(new URL(file, EXTENSION), 'utf8')
const readData = (name) => JSON.parse(read(`data/mod-pools-${name}.json`))
const readItems = (dir) => JSON.parse(read(`test/fixtures/${dir}/fetch-response.json`)).result.map(({ item }) => item)

function decode({ ids, sets }, at) {
  let position = 0
  return sets[at].map((step) => ids[(position += step)])
}

/** Every stat id on an item of the site's fetch answer. */
const statsOn = (item) =>
  Object.keys(item)
    .filter((key) => key.endsWith('Mods') || key === 'grantedSkills')
    .flatMap((key) => item[key])
    .flatMap(({ hash }) => (hash ? [hash.replace(/^stat\./, '')] : []))

const isBuilt = ['poe1', 'poe2', 'manifest'].every((name) =>
  fs.existsSync(new URL(`data/mod-pools-${name}.json`, EXTENSION)),
)
const files = {}
const rollable = (game, base) => decode(files[game], files[game].bases[base][1])
const explicits = (ids) => ids.filter((id) => id.startsWith('explicit.'))

describe.skipIf(!isBuilt)('the built mod pools', () => {
  beforeAll(() => {
    for (const game of ['poe1', 'poe2']) files[game] = readData(game)
  })

  it('has every stat of the saved listings on the base of the item', () => {
    let items = 0
    let stats = 0
    for (const [dir, game] of [
      ['poe1', 'poe1'],
      ['poe2', 'poe2'],
      ['poe2-legacy', 'poe2'],
    ]) {
      for (const item of readItems(dir)) {
        const known = new Set(rollable(game, item.baseType))
        const on = statsOn(item)
        expect(
          on.filter((id) => !known.has(id)),
          `${dir}: ${item.name} ${item.typeLine}`,
        ).toEqual([])
        items++
        stats += on.length
      }
    }
    expect(items).toBe(12)
    expect(stats).toBeGreaterThan(items * 2)
  })

  it("gives Watcher's Eye its own mods and none of Sublime Vision's", () => {
    const own = (unique) => explicits(decode(files.poe1, files.poe1.uniques[unique]['Prismatic Jewel']))
    const eye = own("Watcher's Eye")
    expect(eye).toHaveLength(102)
    // Four of the stats are on both
    expect(own('Sublime Vision').filter((id) => !eye.includes(id))).toHaveLength(32)
  })

  it('gives a PoE2 unique the mods of a Vaal Cultivation Orb only when they are its own', () => {
    const own = (unique, base) => explicits(decode(files.poe2, files.poe2.uniques[unique][base]))
    expect(own('Headhunter', 'Heavy Belt')).toEqual([
      'explicit.stat_2913235441', // gain the Modifiers of a Rare monster
      'explicit.stat_3261801346', // Dexterity
      'explicit.stat_3299347043', // maximum Life
      'explicit.stat_4080418644', // Strength
    ])
    const pledge = own("Viper's Pledge", 'Bloodletting Dagger')
    expect(pledge).toContain('explicit.stat_969736502') // its own: Projectiles can Chain from Bleeding targets
    expect(pledge).toContain('explicit.stat_310945763') // of its row: Life Cost Efficiency
    expect(pledge).not.toContain('explicit.stat_1011772129') // of the row of Zalatl's Ire
  })

  it('has the implicits of a unique as implicits only', () => {
    const own = (game, unique, base) => decode(files[game], files[game].uniques[unique][base])
    const headhunter = own('poe2', 'Headhunter', 'Heavy Belt')
    // Has # Charm Slot, Stun Threshold
    expect(headhunter).toEqual(expect.arrayContaining(['implicit.stat_1416292992', 'implicit.stat_680068163']))
    // The belt has Life, and so does the unique
    expect(own('poe1', 'Headhunter', 'Leather Belt')).toContain('explicit.stat_3299347043')
    const mageblood = own('poe1', 'Mageblood', 'Heavy Belt')
    expect(mageblood).toContain('implicit.stat_4080418644')
    expect(mageblood).not.toContain('explicit.stat_4080418644')
    // A slot more than the belt has is an explicit
    expect(own('poe2', 'Ingenuity', 'Utility Belt')).toContain('explicit.stat_2582079000')
  })

  it('keeps the stats of areas off gear, jewels and flasks', () => {
    const waves = 'explicit.stat_2724985127' // Area contains additional waves of Zombies
    const { bases } = files.poe1
    const having = Object.entries(bases).filter(([, [, own, ofUniques]]) =>
      [own, ofUniques].some((set) => decode(files.poe1, set).includes(waves)),
    )
    expect(having.length).toBeGreaterThan(0)
    expect(having.filter(([, [category]]) => category !== 'map')).toEqual([])
  })

  it('knows the newest map stats of PoE2, and has them on maps and tablets only', () => {
    const { ids, unexplained, bases, uniques } = files.poe2
    const zekoa = 'explicit.stat_1269385073' // Map contains Zekoa, the Headcrusher and many packs of ...
    expect(ids).toContain(zekoa)
    expect(unexplained.map((at) => ids[at])).not.toContain(zekoa)
    const has = (set) => decode(files.poe2, set).includes(zekoa)
    const having = Object.values(bases).filter(([, own, ofUniques]) => has(own) || has(ofUniques))
    expect(having.length).toBeGreaterThan(0)
    expect(having.filter(([category]) => !/^map\./.test(category))).toEqual([])
    const jewels = Object.keys(bases).filter((base) => bases[base][0] === 'jewel')
    const onJewels = Object.values(uniques).flatMap((byBase) => jewels.flatMap((base) => byBase[base] ?? []))
    expect(onJewels.length).toBeGreaterThan(0)
    expect(onJewels.filter(has)).toEqual([])
  })

  it('has what the two essences of the Sanguar add, each on its kind of weapon', () => {
    const { bases } = files.poe2
    // Energy Blade has no category: see SHARED_NAMES
    const leavesWith = (id) => [
      ...new Set(Object.keys(bases).flatMap((base) => (rollable('poe2', base).includes(id) && bases[base][0]) || [])),
    ]
    const ofCasters = ['weapon.sceptre', 'weapon.staff', 'weapon.wand']
    for (const section of ['explicit', 'crafted']) {
      // Empowered Spells are Corrupting: not on sceptres
      expect(leavesWith(`${section}.stat_1027907703`).sort()).toEqual(['weapon.staff', 'weapon.wand'])
      // Critical Hits with this weapon are Corrupting
      const onMartial = leavesWith(`${section}.stat_3731939127`)
      expect(onMartial).toEqual(expect.arrayContaining(['weapon.bow', 'weapon.onemace', 'weapon.warstaff']))
      expect(onMartial.filter((leaf) => !leaf.startsWith('weapon.') || ofCasters.includes(leaf))).toEqual([])
    }
  })

  it('gives every PoE2 belt the Charm Slot implicit', () => {
    const belts = Object.keys(files.poe2.bases).filter((base) => files.poe2.bases[base][0] === 'accessory.belt')
    expect(belts.length).toBeGreaterThan(4)
    expect(belts.filter((base) => !rollable('poe2', base).includes('implicit.stat_1416292992'))).toEqual([])
  })

  it('has the mods of Valdo maps on those only', () => {
    const onValdo = ['3463633447', '660313500', '3418377329', '1210020540'].map((id) => `explicit.stat_${id}`)
    expect(rollable('poe1', 'Valdo Map')).toEqual(expect.arrayContaining(onValdo))
    expect(rollable('poe1', 'Map (Tier 16)')).not.toContain('explicit.stat_1210020540')
  })

  it('leaves the stats that other map mods share with those of Valdo maps on ordinary maps', () => {
    const { bases } = files.poe1
    const onBase = (base) => [1, 2].flatMap((at) => decode(files.poe1, bases[base][at]))
    // Players cannot Block, and an additional Abyss
    const shared = ['explicit.stat_419810844', 'explicit.stat_1070816711']
    for (const base of ['Map (Tier 16)', 'Valdo Map']) expect(onBase(base)).toEqual(expect.arrayContaining(shared))
    // Area contains a Smuggler's Cache
    expect(onBase('Valdo Map')).toContain('enchant.stat_3960907415')
  })

  it('has the Global Critical Strike Chance of heist weapon gear, not the local one of weapons', () => {
    for (const base of ['Rough Sharpening Stone', 'Flanged Arrowhead', 'Focal Stone']) {
      expect(rollable('poe1', base)).toContain('explicit.stat_587431675')
      expect(rollable('poe1', base)).not.toContain('explicit.stat_2375316951')
    }
  })

  it('has the second id of the extra Strongbox on tablets', () => {
    expect(rollable('poe2', 'Expedition Tablet')).toContain('explicit.stat_3240183538')
  })

  it('has no stat of another type on a tablet, and the shared ones on all of them', () => {
    const types = {
      'Abyss Tablet': /abyss/i,
      'Breach Tablet': /breach|hiveblood|wombgift/i,
      'Delirium Tablet': /deliri|simulacrum/i,
      'Expedition Tablet': /expedition|runic|verisium/i,
      'Irradiated Tablet': /^Adds Irradiated/,
      'Overseer Tablet': /map boss/i,
      'Ritual Tablet': /ritual|favour/i,
      'Temple Tablet': /vaal beacon/i,
    }
    const { bases } = files.poe2
    expect(Object.keys(bases).filter((name) => bases[name][0] === 'map.tablet')).toEqual(Object.keys(types))
    const texts = new Map(JSON.parse(read('data/site-stats-poe2.json')).map(({ id, text }) => [id, text]))
    for (const [name, own] of Object.entries(types)) {
      const on = bases[name].slice(1).flatMap((at) => decode(files.poe2, at))
      const others = Object.values(types).filter((type) => type !== own)
      const wrong = on.filter((id) => {
        const text = texts.get(id) ?? ''
        return !own.test(text) && others.some((type) => type.test(text))
      })
      expect(wrong, name).toEqual([])
      expect(on.some((id) => own.test(texts.get(id) ?? ''))).toBe(true)
      // Pack Size, and a stat of a unique that names no type
      expect(on).toEqual(expect.arrayContaining(['explicit.stat_2017682521', 'explicit.stat_1269385073']))
    }
  })

  it('tells two items of one class with different defences apart', () => {
    // Not PoE1 body armours: the bench crafts the defences of one on the other, so they can have the same stats
    expect(rollable('poe1', 'Hubris Circlet')).not.toEqual(rollable('poe1', 'Eternal Burgonet'))
    expect(rollable('poe2', 'Vile Robe')).not.toEqual(rollable('poe2', 'Soldier Cuirass'))
  })

  it('has the stats that searches found on items where poedb lists none', () => {
    const inverted = ['explicit.stat_2491363440', 'explicit.stat_407390981', 'crafted.stat_407482587']
    for (const base of ['Amethyst Ring', 'Onyx Amulet']) {
      expect(rollable('poe1', base)).toEqual(expect.arrayContaining(inverted))
    }
    // Lose # Life per second, and with it every other inverted mod
    const inverse = [...inverted, 'explicit.stat_771127912', 'crafted.stat_771127912', 'fractured.stat_771127912']
    for (const base of ['Vaal Regalia', 'Two-Toned Boots', 'Cobalt Jewel', 'Leather Belt']) {
      expect(
        rollable('poe1', base).filter((id) => inverse.includes(id)),
        base,
      ).toEqual([])
    }
    // What the bench crafts is an explicit too
    expect(rollable('poe1', 'Vaal Regalia')).toContain('explicit.stat_1062208444')
    // The special corruptions of PoE2
    expect(rollable('poe2', 'Shabby Hood')).toContain('enchant.stat_1004011302')
    expect(rollable('poe2', 'Vile Robe')).not.toContain('enchant.stat_1004011302')
    // Oils on blighted maps
    const oils = ['enchant.stat_2306522833', 'enchant.stat_57434274']
    expect(rollable('poe1', 'Strand Map')).toEqual(expect.arrayContaining(oils))
  })

  it("gives Coven Queen's Crown its own ids of four stats, and the other viscera theirs", () => {
    const own = ['440826461', '137377270', '2994988431', '1450081919'].map((id) => `implicit.stat_${id}`)
    const having = Object.keys(files.poe1.bases).filter((base) => rollable('poe1', base).includes(own[0]))
    expect(having).toEqual(["Coven Queen's Crown"])
    expect(rollable('poe1', "Coven Queen's Crown")).toEqual(expect.arrayContaining(own))
  })

  it('shows the affixes of relics, which the site keeps in a section of their own', () => {
    const onUnique = (game, base) => decode(files[game], files[game].bases[base][2])
    // Gain # Inspiration at the start of each Floor, and Your Aureus Coins are converted to Experience upon defeating the Herald of the Scourge
    expect(rollable('poe1', 'Processional Relic')).toContain('sanctum.stat_2942028778')
    expect(onUnique('poe1', 'Processional Relic')).toContain('sanctum.stat_1307773596')
    // #% increased maximum Honour
    expect(rollable('poe2', 'Urn Relic')).toContain('sanctum.stat_3970123360')
    expect(onUnique('poe2', 'Urn Relic')).toContain('sanctum.stat_1307773596')
  })

  it('gives every Grasping Mail the mods of rings too', () => {
    const ofRings = ['explicit', 'fractured', 'desecrated'].map((section) => `${section}.stat_736967255`)
    const mails = Object.keys(files.poe2.bases).filter((base) => /Grasping Mail$/.test(base))
    expect(mails.length).toBeGreaterThan(1)
    for (const base of mails) expect(rollable('poe2', base)).toEqual(expect.arrayContaining(ofRings))
  })

  it('has what the jewels listed on 2026-12-27 had, on those jewels only', () => {
    const { bases, uniques } = files.poe1
    const onUnique = (name, base) => decode(files.poe1, uniques[name][base])
    const ofUniques = (base) => decode(files.poe1, bases[base][2])
    // Attack Speed with Staves, next to another mod for staves
    expect(rollable('poe1', 'Cobalt Jewel')).toContain('explicit.stat_1394963553')
    expect(rollable('poe1', 'Viridian Jewel')).not.toContain('explicit.stat_1394963553')

    expect(onUnique('The Green Dream', 'Viridian Jewel')).toContain('explicit.stat_3810337989')
    expect(onUnique('The Red Dream', 'Crimson Jewel')).toContain('explicit.stat_3601177816')

    const ofMegalomaniac = ['explicit.stat_3086156145', 'explicit.stat_2557943734']
    expect(onUnique('Megalomaniac', 'Medium Cluster Jewel')).toEqual(expect.arrayContaining(ofMegalomaniac))
    expect(ofUniques('Large Cluster Jewel').filter((id) => ofMegalomaniac.includes(id))).toEqual([])
    // The lure and the hook of a fishing rod, which the site lists as "#"
    const ofRods = ['explicit.stat_3360430812', 'explicit.stat_2054162825']
    expect(rollable('poe1', 'Fishing Rod')).toEqual(expect.arrayContaining(ofRods))
    expect(onUnique('Megalomaniac', 'Medium Cluster Jewel').filter((id) => ofRods.includes(id))).toEqual([])
    expect(ofUniques('Medium Cluster Jewel').filter((id) => ofRods.includes(id))).toEqual([])

    const grown = files.poe1.ids.filter((id) => id.startsWith('enchant.stat_3599615742|'))
    expect(grown).toHaveLength(472)
    expect(onUnique('Putrid Seed', 'Mycelium Core')).toEqual(expect.arrayContaining(grown))
    const having = Object.keys(bases).filter((base) => rollable('poe1', base).includes(grown[0]))
    expect(having).toEqual(['Mycelium Core'])

    // Liquid emotions of three colours, and the maximum Chaos Resistance that only a Diamond gets
    const onDiamond = ['3291658075', '2480498143', '1004011302', '1301765461'].map((id) => `crafted.stat_${id}`)
    expect(rollable('poe2', 'Diamond')).toEqual(expect.arrayContaining(onDiamond))
    expect(rollable('poe2', 'Time-Lost Diamond')).toContain('crafted.stat_3113764475')
  })

  it('leaves a jewel few of the life stats', () => {
    // Every explicit of the site whose text has the word "life"
    const life = JSON.parse(fs.readFileSync(new URL('./test-data/poe1-life-stats.json', import.meta.url), 'utf8'))
    const jewel = new Set(rollable('poe1', 'Cobalt Jewel'))
    const kept = life.filter((id) => jewel.has(id))
    expect(kept).toContain('explicit.stat_983749596') // increased maximum Life
    expect(kept).not.toContain('explicit.stat_3299347043') // maximum Life
    expect(kept.length).toBeLessThan(15)
  })

  it('puts the old leech corruptions on no weapon and no quiver', () => {
    const leech = /^(explicit|implicit)\.stat_(3848282610|1743742391|3999401129|2459451600|80079005|2696663331)$/
    expect(rollable('poe1', 'Driftwood Wand').filter((id) => leech.test(id))).toEqual([])
    // A corruption of today gives quivers the implicits
    const onQuiver = rollable('poe1', 'Serrated Arrow Quiver').filter((id) => leech.test(id))
    expect(onQuiver.filter((id) => !id.startsWith('implicit.'))).toEqual([])
    expect(onQuiver).toContain('implicit.stat_3848282610')
  })

  it('shows no stat of an item everywhere', () => {
    for (const file of Object.values(files)) {
      const { ids, unexplained } = file
      const onItems = new Set(file.sets.flatMap((_, at) => decode(file, at)))
      expect(unexplained.map((at) => ids[at]).filter((id) => onItems.has(id))).toEqual([])
    }
  })

  it('has the hash of each file in the manifest', () => {
    const hashes = Object.fromEntries(
      ['poe1', 'poe2'].map((game) => [
        game,
        createHash('sha256')
          .update(read(`data/mod-pools-${game}.json`))
          .digest('hex'),
      ]),
    )
    expect(readData('manifest')).toEqual({ schemaVersion: files.poe1.schemaVersion, perGameHash: hashes })
  })
})

describe.skipIf(!['poe1', 'poe2'].every((game) => fs.existsSync(new URL(`data/unique-rolls-${game}.json`, EXTENSION))))(
  'the built unique rolls',
  () => {
    const roll = (game, unique, stat) => {
      const { stats, uniques } = JSON.parse(read(`data/unique-rolls-${game}.json`))
      return uniques[unique]?.[stats.indexOf(stat)]
    }
    it('has known rolls of both games', () => {
      expect(roll('poe1', 'Headhunter', 'explicit.stat_3299347043')).toEqual([50, 60])
      expect(roll('poe1', 'Headhunter', 'implicit.stat_3299347043')).toEqual([25, 40])
      expect(roll('poe1', 'Starforge', 'explicit.stat_1509134228')).toEqual([400, 450])
      expect(roll('poe2', 'Headhunter', 'explicit.stat_3299347043')).toEqual([40, 60])
    })
  },
)
