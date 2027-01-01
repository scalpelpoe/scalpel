import { flaskPrefix, flaskSuffix } from './vendor/flaskmods/GeneratedFlaskMods'
import type { FlaskModGroup as EnglishFlaskModGroup, FlaskMod, FlaskTag } from './vendor/flaskmods/GeneratedFlaskMods'
import { flaskModsRUSSIAN } from './vendor/flaskmods/FlaskMods.RUSSIAN'
import type { RegexLanguage } from './regex-language'

export type { FlaskMod, FlaskTag }

/** `description` is always English: selections and presets are stored under it. */
export interface FlaskModGroup extends EnglishFlaskModGroup {
  /** Description in the client's language. */
  label?: string
}

export const FLASK_PREFIX: FlaskModGroup[] = flaskPrefix
export const FLASK_SUFFIX: FlaskModGroup[] = flaskSuffix

function toRussian(group: FlaskModGroup): FlaskModGroup {
  const local = flaskModsRUSSIAN[group.description]
  if (!local) return group
  return {
    ...group,
    label: local.text,
    regex: local.regex,
    mods: group.mods.map((mod) => {
      const tier = local.tiers[mod.name]
      return tier ? { ...mod, value: tier.text, regex: tier.regex } : mod
    }),
  }
}

const ENGLISH = { prefix: FLASK_PREFIX, suffix: FLASK_SUFFIX }
const RUSSIAN = { prefix: FLASK_PREFIX.map(toRussian), suffix: FLASK_SUFFIX.map(toRussian) }

/** PoE1 has no Turkish client. */
export function getFlaskMods(lang: RegexLanguage = 'en'): { prefix: FlaskModGroup[]; suffix: FlaskModGroup[] } {
  return lang === 'ru' ? RUSSIAN : ENGLISH
}
