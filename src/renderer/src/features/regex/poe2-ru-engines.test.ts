import { describe, expect, it } from 'vitest'
import { DEFAULT_VENDOR_SETTINGS, type VendorSettings } from '@shared/data/regex/vendor-toggles'
import { getRelicMods, RELIC_MODS } from '@shared/data/regex/relic-mods'
import { getTabletMods, TABLET_MODS } from '@shared/data/regex/tablet-mods'
import { getWaystoneMods, WAYSTONE_MODS } from '@shared/data/regex/waystone-mods'
import { matchesLocalizedSearch } from '@shared/data/regex/regex-language'
import { buildRelicRegex } from './relic-engine'
import { buildTabletRegex, type TabletBuildArgs, type TabletType } from './tablet-engine'
import { buildVendorRegex } from './vendor-engine'
import { buildWaystoneRegex } from './waystone-engine'

// Item text in the shape the Russian client copies.
const WAYSTONE = `Класс предмета: Путевые камни
Редкость: Редкий
Мрачный приют
Путевой камень (Ур. 15)
--------
Доступно возрождений: 0 (augmented)
Редкость предметов: +25% (augmented)
Размер групп монстров: +17% (augmented)
Редкость монстров: +43% (augmented)
Эффективность монстров: +13% (augmented)
Шанс выпадения путевого камня: +95% (augmented)
--------
Уровень предмета: 80
--------
17(15-19)% увеличение урона монстров
В области есть участки подожженной земли
Монстры имеют 250(80-300)% повышение шанса критического удара
+21(11-30)% к бонусу критического урона монстров
--------
Осквернено`

const BOOTS = `Класс предмета: Сапоги
Редкость: Редкий
Бурный след
Кожаные сапоги
--------
Качество: +15% (augmented)
Уклонение: 120 (augmented)
--------
Требуется: Уровень 59, 48 Лвк
--------
Гнезда: S S
--------
Уровень предмета: 82
--------
30% повышение скорости передвижения
+45 к максимуму здоровья
+31 к ловкости
+28% к сопротивлению огню
12% повышение редкости найденных предметов`

const WAND = `Класс предмета: Жезлы
Редкость: Волшебный
Раскалённый Жезл жреца
--------
Требуется: Уровень 8
--------
Уровень предмета: 14
--------
62% увеличение урона от чар
+2 к уровню всех камней умений чар огня
14% повышение скорости сотворения чар
Добавляет от 2 до 5 урона от молнии к атакам`

/** In-game search: quoted terms are ANDed, `!` negates, and `$`/`^` work per line. */
function matches(regex: string, item: string): boolean {
  return [...regex.matchAll(/"([^"]*)"|(\S+)/g)].every(([, quoted, bare]) => {
    const term = quoted ?? bare
    const negated = term.startsWith('!')
    return new RegExp(negated ? term.slice(1) : term, 'im').test(item) !== negated
  })
}

type WaystoneArgs = Parameters<typeof buildWaystoneRegex>[0]
function waystone(over: Partial<WaystoneArgs>): string {
  return buildWaystoneRegex({
    mods: getWaystoneMods('ru'),
    tier: { min: 1, max: 16 },
    corruption: { corrupted: false, uncorrupted: false },
    rarity: { normal: false, magic: false, rare: false },
    revives: { min: 0, max: 6 },
    qualifiers: { delirious: false, anyPack: false },
    quantities: { packSize: null, monsterEffectiveness: null, monsterRarity: null, itemRarity: null, dropChance: null },
    selections: { want: new Set(), avoid: new Set(), wantMode: 'any', wantValues: {}, avoidValues: {} },
    round10: false,
    over100: false,
    lang: 'ru',
    ...over,
  })
}

const NO_TYPES: TabletType = {
  irradiated: false,
  ritual: false,
  delirium: false,
  breach: false,
  abyss: false,
  temple: false,
  overseer: false,
  expedition: false,
}
function tablet(over: Partial<TabletBuildArgs>): string {
  return buildTabletRegex({
    mods: getTabletMods('ru'),
    rarity: { normal: false, magic: false, rare: false },
    type: NO_TYPES,
    uses: { enabled: false, value: 1 },
    selections: { want: new Set(), wantMode: 'any', wantValues: {} },
    round10: false,
    lang: 'ru',
    ...over,
  })
}

function vendor(edit: (s: VendorSettings) => void): string {
  const settings = structuredClone(DEFAULT_VENDOR_SETTINGS)
  edit(settings)
  return buildVendorRegex(settings, 'ru')
}

describe('PoE2 Russian regex', () => {
  it.each([
    ['waystone', getWaystoneMods('ru'), WAYSTONE_MODS],
    ['tablet', getTabletMods('ru'), TABLET_MODS],
    ['relic', getRelicMods('ru'), RELIC_MODS],
  ])('translates every %s mod under its English id', (_name, russian, english) => {
    expect(russian.map((mod) => mod.id)).toEqual(english.map((mod) => mod.id))
    for (const [i, mod] of russian.entries()) {
      expect(mod.text, String(mod.id)).toMatch(/[а-я]/i)
      expect(mod.searchText).toBe(english[i].text)
      expect(mod.text.split('#').length, mod.text).toBe(english[i].text.split('#').length)
      const lines = mod.text.replaceAll('#', '15').split('|')
      expect(
        lines.some((line) => new RegExp(mod.regex, 'i').test(line)),
        `${mod.regex} on ${mod.text}`,
      ).toBe(true)
    }
  })

  it('reads the waystone property lines', () => {
    const quantities = { packSize: 0, monsterEffectiveness: 0, monsterRarity: 0, itemRarity: 0, dropChance: 0 }
    const yes = [
      waystone({ tier: { min: 15, max: 16 } }),
      waystone({ rarity: { normal: false, magic: false, rare: true } }),
      waystone({ revives: { min: 0, max: 1 } }),
      waystone({ corruption: { corrupted: true, uncorrupted: false } }),
      waystone({ quantities: { ...quantities, packSize: 17 } }),
      waystone({ quantities: { ...quantities, monsterEffectiveness: 13 } }),
      waystone({ quantities: { ...quantities, monsterRarity: 40 } }),
      waystone({ quantities: { ...quantities, itemRarity: 25 } }),
      waystone({ quantities: { ...quantities, dropChance: 90 } }),
    ]
    const no = [
      waystone({ tier: { min: 1, max: 14 } }),
      waystone({ rarity: { normal: true, magic: true, rare: false } }),
      waystone({ revives: { min: 1, max: 6 } }),
      waystone({ corruption: { corrupted: false, uncorrupted: true } }),
      waystone({ quantities: { ...quantities, packSize: 18 } }),
      waystone({ quantities: { ...quantities, monsterEffectiveness: 14 } }),
      waystone({ quantities: { ...quantities, monsterRarity: 50 } }),
      // Monster rarity is 43%, item rarity only 25%.
      waystone({ quantities: { ...quantities, itemRarity: 40 } }),
      waystone({ quantities: { ...quantities, dropChance: 96 } }),
      waystone({ qualifiers: { delirious: true, anyPack: false } }),
      waystone({ qualifiers: { delirious: false, anyPack: true } }),
    ]
    for (const regex of yes) expect(matches(regex, WAYSTONE), regex).toBe(true)
    for (const regex of no) expect(matches(regex, WAYSTONE), regex).toBe(false)
  })

  it('matches delirium and added packs on a waystone', () => {
    const both = waystone({
      qualifiers: { delirious: true, anyPack: true },
      selections: { want: new Set(), avoid: new Set(), wantMode: 'all', wantValues: {}, avoidValues: {} },
    })
    const lines = 'Игроки в области на 30% безумны\nВ области можно встретить дополнительных групп нежити: 8'
    expect(matches(both, `${WAYSTONE}\n${lines}`)).toBe(true)
  })

  it('applies a minimum to the critical hit chance roll, not the damage line', () => {
    const crit = (min: number): string =>
      waystone({
        over100: true,
        selections: {
          want: new Set([355009668]),
          avoid: new Set(),
          wantMode: 'any',
          wantValues: { 355009668: min },
          avoidValues: {},
        },
      })
    expect(matches(crit(240), WAYSTONE)).toBe(true)
    expect(matches(crit(270), WAYSTONE)).toBe(false)
  })

  it('tells the eight tablet types apart', () => {
    const names: Record<keyof TabletType, string> = {
      irradiated: 'Заражённая плитка',
      ritual: 'Плитка Ритуала',
      delirium: 'Плитка Делириума',
      breach: 'Плитка Разлома',
      abyss: 'Плитка Бездны',
      temple: 'Плитка Храма',
      overseer: 'Плитка Смотрителя',
      expedition: 'Плитка Экспедиции',
    }
    for (const type of Object.keys(names) as Array<keyof TabletType>) {
      const regex = tablet({ type: { ...NO_TYPES, [type]: true } })
      const hits = Object.entries(names).filter(([, name]) => matches(regex, `Класс предмета: Плитки\n${name}`))
      expect(hits, regex).toEqual([[type, names[type]]])
    }
    expect(matches(tablet({ type: { ...NO_TYPES, irradiated: true } }), 'Зараженная плитка')).toBe(true)
  })

  it('reads tablet uses', () => {
    const atLeast = (value: number): string => tablet({ uses: { enabled: true, value } })
    for (const n of [6, 10]) expect(matches(atLeast(6), `Осталось зарядов - ${n}`)).toBe(true)
    expect(matches(atLeast(6), 'Осталось зарядов - 5')).toBe(false)
    expect(matches(atLeast(10), 'Осталось зарядов - 9')).toBe(false)
  })

  it('builds relic regexes from Russian fragments', () => {
    const mods = getRelicMods('ru')
    const move = mods.find((mod) => mod.id === 462259949)!
    const regex = buildRelicRegex({ mods, selections: { want: new Set([move.id]), wantValues: {}, matchType: 'any' } })
    expect(matches(regex, move.text.replace('#', '6'))).toBe(true)
  })

  it('finds vendor gear by each toggle', () => {
    const boots = [
      vendor((s) => (s.itemProperty.quality = true)),
      vendor((s) => (s.itemProperty.sockets = true)),
      vendor((s) => (s.itemType.rare = true)),
      vendor((s) => (s.itemLevel = { min: 80, max: 0 })),
      vendor((s) => (s.characterLevel = { min: 55, max: 60 })),
      vendor((s) => (s.resistances.fire = true)),
      vendor((s) => (s.movementSpeed.move30 = true)),
      vendor((s) => Object.assign(s.movementSpeed, { move30: true, move25: true })),
      vendor((s) => (s.itemMods.maxLife = true)),
      vendor((s) => (s.itemMods.dexterity = true)),
      vendor((s) => (s.itemMods.rarity = true)),
      vendor((s) => (s.itemClass.boots = true)),
    ]
    const wand = [
      vendor((s) => (s.itemType.magic = true)),
      vendor((s) => (s.itemMods.spellDamage = true)),
      vendor((s) => (s.itemMods.skillLevel = true)),
      vendor((s) => (s.itemMods.skillLevelFire = true)),
      vendor((s) => (s.itemMods.castSpeed = true)),
      vendor((s) => (s.itemMods.elemental = true)),
      vendor((s) => (s.itemMods.lightningDamage = true)),
      vendor((s) => (s.itemClass.wands = true)),
    ]
    for (const regex of boots) {
      expect(matches(regex, BOOTS), regex).toBe(true)
      expect(matches(regex, WAND), regex).toBe(false)
    }
    for (const regex of wand) {
      expect(matches(regex, WAND), regex).toBe(true)
      expect(matches(regex, BOOTS), regex).toBe(false)
    }
  })

  it.each<[keyof VendorSettings['itemMods'], string, string]>([
    ['physical', '120% увеличение физического урона', 'Физический урон: 24-41'],
    [
      'physical',
      'Добавляет от 4 до 9 физического урона к атакам',
      '7% дополнительного уменьшения получаемого физического урона',
    ],
    ['skillLevelSpell', '+3 к уровню всех камней умений чар', '+3 к уровню всех камней умений чар огня'],
    ['skillLevelMinion', '+2 к уровню всех камней умений приспешников', '+2 к уровню всех камней умений чар'],
    ['skillLevelMelee', '+2 к уровню всех камней умений ближнего боя', '+2 к уровню всех камней умений снарядов'],
    ['skillLevelProjectile', '+2 к уровню всех камней умений снарядов', '+2 к уровню всех камней умений ближнего боя'],
    ['skillLevelCold', '+2 к уровню всех камней умений чар холода', '+2 к уровню всех камней умений чар хаоса'],
    ['skillLevelChaos', '+2 к уровню всех камней умений чар хаоса', '+2 к уровню всех камней умений чар холода'],
    ['skillLevelLightning', '+2 к уровню всех камней умений чар молнии', '+2 к уровню всех камней умений чар огня'],
    ['skillLevelPhysical', '+2 к уровню всех камней умений физических чар', '+2 к уровню всех камней умений чар'],
    ['chaosDamage', 'Добавляет от 3 до 7 урона хаосом к атакам', 'Добавляет от 3 до 7 урона от холода'],
    ['coldDamage', 'Добавляет от 3 до 7 урона от холода', 'Добавляет от 3 до 7 урона хаосом'],
    ['spirit', '+30 к духу', '+30 к силе'],
    ['attackSpeed', '12% повышение скорости атаки', '12% повышение скорости сотворения чар'],
    ['maxMana', '+80 к максимуму маны', '+80 к максимуму здоровья'],
    ['strength', '+12 ко всем характеристикам', '+12 к интеллекту'],
  ])('vendor %s matches "%s" and not "%s"', (key, hit, miss) => {
    const regex = vendor((s) => (s.itemMods[key] = true))
    expect(matches(regex, hit), regex).toBe(true)
    expect(matches(regex, miss), regex).toBe(false)
  })

  it('does not take cooldown recovery for movement speed', () => {
    const regex = vendor((s) => (s.movementSpeed.move10 = true))
    expect(matches(regex, '10% повышение скорости перезарядки')).toBe(false)
  })

  it('tells every vendor item class apart', () => {
    const names: Record<keyof VendorSettings['itemClass'], string[]> = {
      amulets: ['Амулеты'],
      rings: ['Кольца'],
      belts: ['Пояса'],
      daggers: ['Кинжалы'],
      wands: ['Жезлы'],
      oneHandMaces: ['Одноручные булавы'],
      sceptres: ['Скипетры'],
      bows: ['Луки'],
      staves: ['Посохи'],
      twoHandMaces: ['Двуручные булавы'],
      quarterstaves: ['Боевые посохи'],
      spears: ['Копья'],
      crossbows: ['Самострелы'],
      talisman: ['Талисманы'],
      gloves: ['Перчатки'],
      boots: ['Сапоги'],
      bodyArmours: ['Нательные доспехи'],
      helmets: ['Шлемы'],
      quivers: ['Колчаны'],
      foci: ['Фокусы'],
      shields: ['Ростовые щиты', 'Гербовые щиты', 'Тарджеты'],
      bucklers: ['Баклеры'],
    }
    const all = [...Object.values(names).flat(), 'Самоцветы', 'Камни умений', 'Валюта', 'Путевые камни', 'Плитки']
    for (const key of Object.keys(names) as Array<keyof typeof names>) {
      const regex = vendor((s) => (s.itemClass[key] = true))
      expect(
        all.filter((name) => matches(regex, `Класс предмета: ${name}`)),
        regex,
      ).toEqual(names[key])
    }
  })

  it('searches mods by Russian or English text', () => {
    const mod = getWaystoneMods('ru').find((m) => m.id === -2044821837)!
    for (const query of ['подожжен', 'ignited', 'ЗЕМЛИ']) {
      expect(matchesLocalizedSearch(query, mod.text, mod.searchText), query).toBe(true)
    }
  })
})
