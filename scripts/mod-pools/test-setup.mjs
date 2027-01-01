// Small made-up sources for the tests of the rule.

import { rollableIds, uniqueIds } from './rule.mjs'
import { createStatIndex } from './stats.mjs'

const always = [{ tag: 'default', weight: 1 }]
/** Spawn weights as RePoE writes them: 0 for every other item. */
export const weights = (byTag) => Object.entries({ ...byTag, default: 0 }).map(([tag, weight]) => ({ tag, weight }))
export const mod = (generation_type, fields = {}) => ({
  domain: 'item',
  generation_type,
  groups: [],
  spawn_weights: always,
  stats: [],
  text: '',
  ...fields,
})
export const base = (item_class, fields = {}) => ({
  domain: 'item',
  implicits: [],
  item_class,
  name: item_class,
  tags: ['default'],
  ...fields,
})
/** A PoE2 tablet, `type` as its tag has it: "map_boss". */
export const tablet = (name, type, fields = {}) =>
  base('TowerAugmentation', {
    name,
    domain: 'tablet',
    tags: [`tower_augment_${type}`, 'tower_augment', 'default'],
    ...fields,
  })
/** `texts` is {site id: text}. Mods join to it by their text. */
export function setup({ game = 'poe1', texts = {}, mods = {}, ...rest } = {}) {
  const sources = {
    game,
    mods,
    baseItems: {},
    essences: {},
    emotions: [],
    bench: [],
    clusterJewels: {},
    augments: {},
    translations: [],
    siteStats: Object.entries(texts).map(([id, text]) => ({ id, text })),
    categories: [],
    uniques: [],
    modHashes: new Map(),
    foulborn: new Map(),
    slots: {},
    cultivated: {},
    checked: { league: '', date: '', none: [], on: {}, settled: [] },
    ...rest,
  }
  const index = createStatIndex(sources)
  return {
    sources,
    index,
    rollable: (item) => [...rollableIds(item, sources, index)].sort(),
    unique: (item, on) => [...uniqueIds(item, on, sources, index)].sort(),
  }
}
