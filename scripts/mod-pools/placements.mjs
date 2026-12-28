// Which site stat ids can be on a base, and of what kind.

import { leafCategory } from './categories.mjs'
import { ALSO_ROLLS, CLASS_SKILLS, CLUSTER_ENCHANT, RETIRED_SECTIONS, SECTION_RULES, TEXT_RULES } from './curated.mjs'
import { placedMods, siteIds } from './placed.mjs'
import { gemNames, skillIds } from './skills.mjs'
import { clusterPassives, itemTags, plain, warmed } from './tags.mjs'

/** The ids that only the site's own texts can place, as [site id, the kind its rule names] pairs. */
function textRuleMatches(base, sources, index) {
  const category = leafCategory(sources.game, base)
  const rules = TEXT_RULES[sources.game].filter(
    ({ classes = [], bases = [], category: id }) =>
      classes.includes(base.item_class) || bases.includes(base.name) || id === category,
  )
  // The site and RePoE don't order the lines alike
  const sorted = (lines) => lines.map(plain).sort().join('\n')
  const grants = new Set(clusterPassives(base, sources).map(({ stat_text: lines }) => sorted(lines)))
  if (!rules.length && !grants.size) return []
  const fits = ({ sections, stat }, section, id) =>
    sections.includes(section) && (!stat || id.startsWith(`${section}.${stat}|`))
  return index.ids.flatMap((id) => {
    const text = index.text(id)
    const section = id.slice(0, id.indexOf('.'))
    const rule = rules.find((rule) => fits(rule, section, id) && rule.text.test(text))
    if (rule) return [[id, rule.kind]]
    const grant = text.replace(CLUSTER_ENCHANT, '')
    return section === 'enchant' && grant !== text && grants.has(sorted(grant.split('\n'))) ? [[id]] : []
  })
}

/** Ids that only the site's own texts can place. */
export const textRuleIds = (base, sources, index) => textRuleMatches(base, sources, index).map(([id]) => id)

const byBase = warmed(() => new WeakMap())
/** Everything but pseudos a base can have, as [kind, site id] pairs. */
export function placementsOn(base, sources, index) {
  const found = byBase(sources, index)
  if (!found.has(base)) found.set(base, findPlacements(base, sources, index))
  return found.get(base)
}

function findPlacements(base, sources, index) {
  const { game } = sources
  const tags = itemTags(base, sources)
  const category = leafCategory(game, base)
  const pairs = []
  const add = (kind, ids) => ids.forEach((id) => pairs.push([kind, id]))

  for (const { kind, ids, fits } of placedMods(sources, index)) if (fits(base, tags)) add(kind, ids)
  const alsoRolls = (base.implicits ?? []).flatMap((id) => ALSO_ROLLS[id] ?? [])
  for (const other of alsoRolls.map((like) => ({ ...base, ...like, implicits: [] }))) {
    const otherTags = itemTags(other, sources)
    for (const { kind, ids, fits } of placedMods(sources, index)) {
      if (kind === 'affix' && fits(other, otherTags)) add(kind, ids)
    }
  }
  for (const id of base.implicits ?? []) add('implicit', siteIds(id, ['implicit'], sources, index))
  const classSkills = game === 'poe2' ? (CLASS_SKILLS[base.item_class] ?? []) : []
  add('skill', skillIds([...gemNames(base.skills_granted, sources), ...classSkills], index))
  for (const [id, kind] of textRuleMatches(base, sources, index)) {
    add(kind ?? /^(enchant|implicit)\./.exec(id)?.[1] ?? 'crafted', [id])
  }
  const sections = SECTION_RULES[game].filter(
    ({ categories = [], bases = [], domains = [] }) =>
      categories.includes(category) || bases.includes(base.name) || domains.includes(base.domain),
  )
  for (const { section } of sections) {
    const ids = index.ids.filter((id) => id.startsWith(`${section}.`))
    add('section', ids)
  }
  return pairs.filter(([, id]) => !RETIRED_SECTIONS.includes(id.slice(0, id.indexOf('.'))))
}
