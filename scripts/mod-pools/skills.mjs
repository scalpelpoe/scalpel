// The skills that items grant, as the site lists them.

import { SKILL_NAMES } from './curated.mjs'

export const skillIds = (names, index) =>
  names.flatMap((name) =>
    [...index.forText(`Grants Skill: Level # ${SKILL_NAMES[name] ?? name}`)].flatMap((tail) =>
      index.inSection('skill', tail),
    ),
  )
export const gemNames = (paths = [], { baseItems }) => paths.flatMap((path) => baseItems[path]?.name ?? [])
