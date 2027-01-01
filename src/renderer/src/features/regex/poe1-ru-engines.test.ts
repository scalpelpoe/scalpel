import { describe, expect, it } from 'vitest'
import { buildBeastRows, deriveBeastPresetRegex, getBeasts } from '@shared/data/regex/beast-engine'
import { sanitizeBeastState } from '@shared/data/regex/beast-state'
import { getFlaskMods } from '@shared/data/regex/flask-mods'
import { DEFAULT_ITEMS_STATE, rareModKey, searchItemBases, type ItemsState } from '@shared/data/regex/items-state'
import { getMapModOptimizations, getMapMods, MAP_MODS } from '@shared/data/regex/map-mods'
import { DEFAULT_MAP_STATE } from '@shared/data/regex/map-state'
import { poe1ClientTokens } from '@shared/data/regex/poe1-client-tokens'
import { getVendorGems } from '@shared/data/regex/vendor-gems'
import { DEFAULT_VENDOR_POE1_SETTINGS, type VendorPoe1Settings } from '@shared/data/regex/vendor-poe1-toggles'
import { itemRegex } from '@shared/data/regex/vendor/item/GeneratedItemMods'
import { itemBaseNamesRUSSIAN } from '@shared/data/regex/vendor/item/ItemBaseNames.RUSSIAN'
import { itemRegexRUSSIAN } from '@shared/data/regex/vendor/item/ItemMods.RUSSIAN'
import { generateFlaskOutput, type FlaskSettings } from './flask-engine'
import { buildItemsAffixMap, buildItemsRegex, withLocalNames } from './items-engine'
import { buildMapStateRegex } from './map-state-regex'
import { buildQualifierRegex } from './Qualifiers'
import { buildMapRegex } from './regex-engine'
import { buildVendorPoe1Regex } from './vendor-poe1-engine'

/** In-game search: quoted terms are ANDed, `!` negates, and `$`/`^` work per line. */
function matches(regex: string, item: string): boolean {
  return [...regex.matchAll(/"([^"]*)"|(\S+)/g)].every(([, quoted, bare]) => {
    const term = quoted ?? bare
    const negated = term.startsWith('!')
    return new RegExp(negated ? term.slice(1) : term, 'im').test(item) !== negated
  })
}

// Item text in the shape the Russian client copies.
const MAP = `Класс предмета: Карты
Редкость: Редкий
Тёмный приют
Карта (Ур. 7)
--------
Награды в Атласе: +49% (augmented)
Редкость предметов: +30% (augmented)
Размер групп монстров: +19% (augmented)
--------
Уровень предмета: 79
--------
Область населяют разнообразные монстры
Монстры с 15% шансом могут поджечь, заморозить и наложить шок при нанесении удара
У игроков на 25% меньше брони
--------
Осквернено`

const WEAPON = `Класс предмета: Шпаги
Редкость: Редкий
Рунный клинок
Сабля пекораро
--------
Одноручный меч
Физический урон: 29-69
--------
Гнезда: R-G-B
--------
Уровень предмета: 84
--------
Добавляет от 4 до 9 физического урона`

const WAND = `Класс предмета: Жезлы
Редкость: Редкий
Бурный шип
Резной жезл
--------
Физический урон: 5-9
--------
Гнезда: W W
--------
+1 к уровню всех камней умений чар огня
+18% к множителю постепенного урона от огня`

const BOOTS = `Класс предмета: Сапоги
Редкость: Волшебный
Быстрые Кожаные сапоги
--------
Гнезда: G
--------
10% повышение скорости передвижения`

describe('PoE1 Russian maps', () => {
  it('translates every mod under its English id', () => {
    const russian = getMapMods('ru')
    expect(russian.map((mod) => mod.id)).toEqual(MAP_MODS.map((mod) => mod.id))
    for (const [i, mod] of russian.entries()) {
      expect(mod.text).toMatch(/[а-я]/i)
      expect(mod.searchText).toBe(MAP_MODS[i].text)
      expect(mod.danger).toBe(MAP_MODS[i].danger)
      const lines = mod.text.replaceAll('#', '15').split('|')
      expect(
        lines.some((line) => new RegExp(mod.regex, 'i').test(line)),
        `${mod.regex} on ${mod.text}`,
      ).toBe(true)
    }
  })

  it('has shorter regexes that still match each mod they cover', () => {
    const byId = new Map(getMapMods('ru').map((mod) => [mod.id, mod.text.replaceAll('#', '15').split('|')]))
    const groups = Object.values(getMapModOptimizations('ru'))
    expect(groups.length).toBeGreaterThan(0)
    for (const { ids, regex } of groups) {
      for (const id of ids) {
        expect(
          byId.get(id)?.some((line) => new RegExp(regex, 'i').test(line)),
          `${regex} on ${id}`,
        ).toBe(true)
      }
    }
  })

  it('avoids and wants mods by their Russian text', () => {
    const armour = getMapMods('ru').filter((mod) => mod.text.includes('меньше брони'))
    expect(armour).toHaveLength(1)
    expect(matches(buildMapRegex(armour, [], 'any', 'ru'), MAP)).toBe(false)
    expect(matches(buildMapRegex([], armour, 'any', 'ru'), MAP)).toBe(true)
  })

  it('reads the map property lines', () => {
    for (const [id, value] of [
      ['quantity', 49],
      ['rarity', 30],
      ['packsize', 19],
    ] as const) {
      expect(matches(buildQualifierRegex({ [id]: value }, 'ru'), MAP), id).toBe(true)
      expect(matches(buildQualifierRegex({ [id]: value + 1 }, 'ru'), MAP), id).toBe(false)
    }
  })

  it('does not take a movement speed mod for item rarity', () => {
    const line = 'Скорость передвижения монстров повышена на 30%'
    expect(matches(buildQualifierRegex({ rarity: 20 }, 'ru'), line)).toBe(false)
  })

  it('reads rarity, corrupted and unidentified', () => {
    const state = (over: object): string => buildMapStateRegex({ ...DEFAULT_MAP_STATE, ...over }, 'ru')
    expect(matches(state({ rarityRare: true, rarityInclude: true }), MAP)).toBe(true)
    expect(matches(state({ rarityMagic: true, rarityNormal: true, rarityInclude: true }), MAP)).toBe(false)
    expect(matches(state({ corrupted: 'include' }), MAP)).toBe(true)
    expect(matches(state({ corrupted: 'exclude' }), MAP)).toBe(false)
    expect(matches(state({ unidentified: 'include' }), MAP)).toBe(false)
    expect(matches(state({ unidentified: 'include' }), 'Редкость: Редкий\nНеопознано')).toBe(true)
  })
})

describe('PoE1 Russian vendor', () => {
  const vendor = (edit: (s: VendorPoe1Settings) => void): string => {
    const settings = structuredClone(DEFAULT_VENDOR_POE1_SETTINGS)
    edit(settings)
    return buildVendorPoe1Regex(settings, 'ru')
  }

  it.each<[string, string, string, string]>([
    ['any link', vendor((s) => (s.links.any2 = true)), WEAPON, WAND],
    ['r-g-b', vendor((s) => (s.colors3.rgb = true)), WEAPON, WAND],
    ['physical damage', vendor((s) => (s.damage.phys = true)), WEAPON, WAND],
    ['swords', vendor((s) => (s.weapon.sword = true)), WEAPON, WAND],
    ['+1 fire gems', vendor((s) => (s.plusGems.fire = true)), WAND, WEAPON],
    ['+1 any gems', vendor((s) => (s.plusGems.any = true)), WAND, BOOTS],
    ['fire damage over time', vendor((s) => (s.damage.firemult = true)), WAND, WEAPON],
    ['wands', vendor((s) => (s.weapon.wand = true)), WAND, WEAPON],
    ['several classes', vendor((s) => Object.assign(s.weapon, { wand: true, sword: true })), WEAPON, BOOTS],
    ['10% movement speed', vendor((s) => (s.movement.ten = true)), BOOTS, WAND],
  ])('finds %s', (_name, regex, hit, miss) => {
    expect(matches(regex, hit), regex).toBe(true)
    expect(matches(regex, miss), regex).toBe(false)
  })

  it('tells each elemental gem level and damage over time mod apart', () => {
    const lines: Array<[string, string]> = [
      [vendor((s) => (s.plusGems.fire = true)), '+1 к уровню всех камней умений чар огня'],
      [vendor((s) => (s.plusGems.cold = true)), '+1 к уровню всех камней умений чар холода'],
      [vendor((s) => (s.plusGems.lightning = true)), '+1 к уровню всех камней умений чар молнии'],
      [vendor((s) => (s.plusGems.chaos = true)), '+1 к уровню всех камней умений чар хаоса'],
      [vendor((s) => (s.plusGems.phys = true)), '+1 к уровню всех камней умений физических чар'],
      [vendor((s) => (s.damage.firemult = true)), '+12% к множителю постепенного урона от огня'],
      [vendor((s) => (s.damage.coldmult = true)), '+12% к множителю постепенного урона от холода'],
      [vendor((s) => (s.damage.chaosmult = true)), '+12% к множителю постепенного урона хаосом'],
    ]
    for (const [regex, own] of lines) {
      expect(
        lines.map(([, line]) => line).filter((line) => matches(regex, line)),
        regex,
      ).toEqual([own])
    }
  })

  it('finds every weapon class by name', () => {
    const names: Record<keyof VendorPoe1Settings['weapon'], string[]> = {
      sceptre: ['Скипетры'],
      mace: ['Одноручные булавы', 'Двуручные булавы'],
      axe: ['Одноручные топоры', 'Двуручные топоры'],
      sword: ['Одноручные мечи', 'Двуручные мечи', 'Шпаги'],
      bow: ['Луки'],
      claw: ['Когти'],
      dagger: ['Кинжалы', 'Рунические кинжалы'],
      staff: ['Посохи', 'Воинские посохи'],
      wand: ['Жезлы'],
      shield: ['Щиты'],
    }
    const others = ['Колчаны', 'Пояса', 'Перчатки', 'Сапоги', 'Шлемы', 'Камни умений', 'Самоцветы', 'Особые флаконы']
    const all = [...Object.values(names).flat(), ...others]
    for (const key of Object.keys(names) as Array<keyof typeof names>) {
      const regex = vendor((s) => (s.weapon[key] = true))
      expect(
        all.filter((name) => matches(regex, `Класс предмета: ${name}`)),
        regex,
      ).toEqual(names[key])
    }
  })

  it('finds every gem by its own name', () => {
    const english = getVendorGems('en')
    const gems = getVendorGems('ru')
    expect(gems.map((gem) => gem.id)).toEqual(english.map((gem) => gem.id))
    // Upstream is missing a handful, which stay English.
    expect(gems.filter((gem) => !gem.searchText).length).toBeLessThan(5)
    for (const gem of gems) {
      const regex = vendor((s) => (s.gems = [gem.id]))
      expect(matches(regex, gem.text), `${regex} on ${gem.text}`).toBe(true)
    }
  })
})

describe('PoE1 Russian beasts', () => {
  const prices = [
    { name: 'Craicic Maw', chaosValue: 50, listingCount: 20 },
    { name: 'Black Mórrigan', chaosValue: 90, listingCount: 20 },
  ]

  it('prices beasts by English name and shows the Russian one', () => {
    const rows = buildBeastRows(getBeasts('ru'), prices)
    expect(rows[0]).toMatchObject({ name: 'Black Mórrigan', chaosValue: 90 })
    for (const row of rows) {
      expect(row.label, row.name).toMatch(/[а-я]/i)
      expect(matches(`"${row.regex}"`, row.label), `${row.regex} on ${row.label}`).toBe(true)
    }
  })

  it('tells the species from the random name above it', () => {
    const goat = 'Редкость: Редкий\nСтойкий дробитель-махина\nКозерог Фаррул\n--------\nРод: Козероги'
    const hits = getBeasts('ru').filter((beast) => matches(`"${beast.regex}"`, goat))
    expect(hits.map((beast) => beast.label)).toEqual(['Козерог Фаррул'])
  })

  it('re-prices a saved preset in the language it was saved in', () => {
    const beast = sanitizeBeastState({})
    const russian = deriveBeastPresetRegex({ beast, regexLang: 'ru' }, prices)
    expect(russian).toMatch(/[а-я]/i)
    expect(deriveBeastPresetRegex({ beast }, prices)).not.toMatch(/[а-я]/i)
  })
})

describe('PoE1 Russian flasks', () => {
  const { prefix, suffix } = getFlaskMods('ru')
  const settings = (over: Partial<FlaskSettings>): FlaskSettings => ({
    selectedPrefix: [],
    selectedSuffix: [],
    ilevel: 100,
    flaskHighestOnly: false,
    matchBothPrefixAndSuffix: false,
    ignoreEffectTiers: false,
    matchOpenPrefixSuffix: false,
    ...over,
  })

  it('translates every group and tier', () => {
    for (const group of [...prefix, ...suffix]) {
      expect(group.label, group.description).toMatch(/[а-я]/i)
      expect(group.regex).toMatch(/[а-я]/i)
      for (const mod of group.mods) {
        expect(mod.value, mod.name).toMatch(/[а-я]/i)
        expect(mod.regex, mod.name).toMatch(/[а-я]/i)
      }
    }
  })

  const FLASK = `Класс предмета: Особые флаконы
Редкость: Волшебный
Обильный Рубиновый флакон моллюска
--------
+21 к максимуму зарядов
38% повышение брони во время действия эффекта`

  it('finds a flask by mod text, and by tier name for the highest tier', () => {
    const charges = { selectedPrefix: ['+# to Maximum Charges'] }
    const armour = { selectedSuffix: ['#% increased Armour during Effect'] }
    const evasion = { selectedSuffix: ['#% increased Evasion Rating during Effect'] }
    const find = (over: Partial<FlaskSettings>): boolean =>
      matches(generateFlaskOutput([...prefix, ...suffix], settings(over), 'ru'), FLASK)
    expect(find(charges)).toBe(true)
    expect(find(armour)).toBe(true)
    expect(find(evasion)).toBe(false)
    expect(find({ ...charges, flaskHighestOnly: true, ilevel: 25 })).toBe(true)
    expect(find({ ...charges, flaskHighestOnly: true })).toBe(false)
  })

  it('matches open prefixes and suffixes', () => {
    const { openPrefix, openSuffix } = poe1ClientTokens('ru').flask
    const [prefixed, suffixed] = [new RegExp(openPrefix, 'im'), new RegExp(openSuffix, 'im')]
    for (const base of ['Рубиновый флакон', 'Вечный флакон жизни', 'Вечный флакон маны', 'Большой флакон равновесия']) {
      expect(prefixed.test(`${base} моллюска`), base).toBe(true)
      expect(prefixed.test(`Обильный ${base}`), base).toBe(false)
      expect(suffixed.test(`Обильный ${base}`), base).toBe(true)
      expect(suffixed.test(`${base} моллюска`), base).toBe(false)
    }
  })
})

describe('PoE1 Russian items', () => {
  const affixMap = buildItemsAffixMap(itemRegexRUSSIAN)
  const build = (over: Partial<ItemsState>): string =>
    buildItemsRegex(
      affixMap,
      withLocalNames(
        { ...DEFAULT_ITEMS_STATE, ...over },
        itemRegexRUSSIAN,
        itemBaseNamesRUSSIAN,
        poe1ClientTokens('ru').magicPrefix,
      ),
    )

  it('has the same selection keys as English', () => {
    expect(Object.keys(affixMap)).toEqual(Object.keys(buildItemsAffixMap(itemRegex)))
  })

  it('finds a rare by a mod picked under its English key', () => {
    const category = itemRegex.Boots.categoryRegex.find((c) =>
      c.modifiers.some((mod) => mod.desc === '+# to maximum Life'),
    )!
    const key = rareModKey('Boots', category.category, '+# to maximum Life')
    const life = (value: string): string =>
      build({ itembase: { baseType: 'Boots', item: '' }, selectedRareMods: { [key]: { values: { 0: value } } } })
    expect(matches(life(''), '+45 к максимуму здоровья')).toBe(true)
    expect(matches(life(''), '+45 к максимуму маны')).toBe(false)
    expect(matches(life('40'), '+45(40-49) к максимуму здоровья')).toBe(true)
    expect(matches(life('50'), '+45(40-49) к максимуму здоровья')).toBe(false)
  })

  it('matches a magic item in any grammatical gender', () => {
    const speed = itemRegex.Boots.categoryRegex
      .flatMap((category) => category.modifiers.map((mod) => ({ category: category.category, mod })))
      .find(({ mod }) => mod.affixes.some((affix) => affix.desc === "Runner's"))!
    const affix = speed.mod.affixes.find((a) => a.desc === "Runner's")!
    const magic = (over: Partial<ItemsState>): string =>
      build({
        rarity: 'Magic',
        itembase: { baseType: 'Boots', item: 'Rawhide Boots' },
        selectedMagicMods: [
          {
            basetype: 'Boots',
            category: speed.category,
            affixName: affix.name,
            affixDesc: affix.desc,
            affix: 'PREFIX',
          },
        ],
        ...over,
      })
    const base = itemBaseNamesRUSSIAN['Rawhide Boots']
    expect(base).toMatch(/[а-я]/i)
    for (const flags of [{}, { magicBothAffixes: true }, { magicBothAffixes: true, magicOpenAffix: true }]) {
      const regex = magic(flags)
      expect(matches(regex, `Быстрые ${base}`), regex).toBe(true)
      expect(matches(regex, `Здоровые ${base}`), regex).toBe(false)
    }
  })

  it('turns masculine prefixes into patterns for every gender', () => {
    const form = poe1ClientTokens('ru').magicPrefix!
    for (const [name, ...seen] of [
      ['Здоровый', 'Здоровые', 'Здоровая'],
      ['Искрящийся', 'Искрящиеся', 'Искрящаяся'],
      ['Рождённый в огне', 'Рождённая в огне'],
      ['Имени Оуэна', 'Имени Оуэна'],
    ]) {
      for (const text of [name, ...seen]) expect(text).toMatch(new RegExp(`^${form(name)}$`))
    }
  })

  it('finds bases by their Russian name', () => {
    const name = itemBaseNamesRUSSIAN['Rawhide Boots']
    expect(searchItemBases(name.toLowerCase(), 50, itemBaseNamesRUSSIAN)).toContainEqual({
      baseType: 'Boots',
      item: 'Rawhide Boots',
    })
  })
})
