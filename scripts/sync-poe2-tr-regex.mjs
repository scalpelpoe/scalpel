#!/usr/bin/env node
/**
 * Sync official PoE2 Turkish mod strings from poe2db.tw/tr and build
 * collision-free minimal regex tokens for Waystones, Tablets, and Relics.
 *
 * When poe2db.tw/tr provides a genuine non-empty Turkish translation for a mod,
 * this script extracts the official Turkish text and computes the shortest
 * collision-free case-insensitive regex substring (never spanning `#`, avoiding
 * ambiguous `I/İ/ı` characters when an alternative exists).
 *
 * When poe2db.tw/tr still leaves a mod in English (or omits a line), the script
 * retains the canonical English text & regex from the upstream dataset so the
 * generated regex still matches real in-game tooltips, while attaching a
 * Turkish `searchText` from scripts/poe2-tr-glossary.mjs so Turkish search
 * works across 100% of mods.
 *
 * Run: npm run sync-regex:tr
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RELIC_SEARCH_TR, TABLET_SEARCH_TR, WAYSTONE_SEARCH_TR } from './poe2-tr-glossary.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const VENDOR_DIR = path.join(ROOT, 'src', 'shared', 'data', 'regex', 'vendor')
const OUT_DIR = path.join(ROOT, 'src', 'shared', 'data', 'regex', 'tr')

const USER_AGENT = `scalpel-sync-regex-tr/${JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version} (https://github.com/scalpelpoe/scalpel)`

async function fetchHtml(lang, slug) {
  const res = await fetch(`https://poe2db.tw/${lang}/${slug}`, { headers: { 'User-Agent': USER_AGENT } })
  if (!res.ok) throw new Error(`HTTP ${res.status} for poe2db.tw/${lang}/${slug}`)
  return res.text()
}

function extractModsView(html) {
  const m = html.match(/new ModsView\((\{[\s\S]*?\})\);\s*\}\);/)
  return m ? JSON.parse(m[1]) : null
}

function stripHtmlLines(raw) {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

/** Normalize a PoE2DB mod line into Scalpel's `#` placeholder form (`##` -> `#`). */
function normalizeModText(line) {
  return line
    .replace(/\(([+-]?\d+(?:\.\d+)?)\s*[—–-]\s*([+-]?\d+(?:\.\d+)?)\)/g, '#')
    .replace(/##/g, '#')
    .replace(/(?<![A-Za-z0-9])\+?(\d+(?:\.\d+)?)(?![A-Za-z0-9])/g, (m, _n, off, src) => {
      // Preserve leading '+' if present before '#' (e.g. "+#%"), otherwise replace number with '#'
      return src[off] === '+' ? '+#' : '#'
    })
    .replace(/\[[^\]|]*\|([^\]]*)\]/g, '$1')
    .replace(/\[([^\]]*)\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Loose normalization for pairing English PoE2DB lines with Waystone/Tablet/Relic.Gen.ts. */
function looseKey(line) {
  return normalizeModText(line)
    .replace(/\+/g, '')
    .replace(/#/g, 'N')
    .replace(/[^a-z0-9 ]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function readGeneratedArray(relPath) {
  const src = fs.readFileSync(path.join(VENDOR_DIR, relPath), 'utf8')
  const start = src.indexOf('= [')
  return JSON.parse(src.slice(start + 2))
}

async function collectPairs(slugs) {
  const pairs = []
  for (const slug of slugs) {
    const [usHtml, trHtml] = await Promise.all([fetchHtml('us', slug), fetchHtml('tr', slug)])
    const usNorm = extractModsView(usHtml)?.normal ?? []
    const trNorm = extractModsView(trHtml)?.normal ?? []
    for (let i = 0; i < usNorm.length; i++) {
      const usLines = stripHtmlLines(usNorm[i].str)
      const trLines = stripHtmlLines(trNorm[i]?.str ?? '')
      if (usLines.length === 0) continue
      pairs.push({ slug, usLines, trLines })
    }
  }
  return pairs
}

function findTurkishTranslation(mod, pairs, expectedLineCount) {
  const enLines = mod.name.split('|').map((s) => s.replace(/##/g, '#'))
  const deplural = (s) => s.replace(/\b(\w{3,})s\b/g, '$1')
  const enKey0 = deplural(looseKey(enLines[0]))
  const candidates = pairs.filter((p) => {
    const k0 = deplural(looseKey(p.usLines[0]))
    return k0 === enKey0
  })
  // Prefer a match where Turkish lines differ from English and cover all lines cleanly
  for (const cand of candidates) {
    if (cand.trLines.length < expectedLineCount) continue
    const slice = cand.trLines.slice(0, expectedLineCount)
    // Skip corrupted/omitted PoE2DB renders where a waystone mod line dropped and a reward line shifted up
    const first = slice[0]
    if (!first) continue
    if (
      /^(more|%(?:\d+|\([^)]+\))?\s+more|\d+%\s+more)/i.test(first) ||
      /waystones found in area|rarity of items found|pack size|more effectiveness|chance of monster modifiers/i.test(first)
    ) {
      continue
    }
    const normalizedTr = slice.map(normalizeModText).join('|')
    const normalizedEn = enLines.map(normalizeModText).join('|')
    if (normalizedTr && deplural(normalizedTr.toLowerCase()) !== deplural(normalizedEn.toLowerCase())) {
      return normalizedTr
    }
  }
  return null
}

function escapeRegexLiteral(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function sampleRender(text, num = '15') {
  return text.replace(/#/g, num).replace(/\|/g, '\n')
}

function hasAmbiguousTurkishI(s) {
  return /[Iİı]/.test(s)
}

/**
 * Find the shortest collision-free regex token for a translated mod within `allMods`.
 * Never spans `#` (so `numericRegexPosition` and `selectedOptionRegex` continue working),
 * avoids `I/İ/ı` when a clean alternative exists, and falls back to `$`-anchored fragments
 * or canonical English regex if no unique token exists.
 */
function pickUniqueToken(targetMod, allMods) {
  const segments = targetMod.text.split('|').flatMap((line) => line.split('#'))
  const others = allMods.filter((m) => m.id !== targetMod.id)

  const candidates = []
  for (const seg of segments) {
    const trimmed = seg
    if (trimmed.length < 2) continue
    const maxLen = Math.min(20, trimmed.length)
    for (let len = 2; len <= maxLen; len++) {
      for (let start = 0; start <= trimmed.length - len; start++) {
        const sub = trimmed.slice(start, start + len)
        if (!sub.trim()) continue
        const atEnd = start + len === trimmed.length
        const patterns = [
          { pat: escapeRegexLiteral(sub), metaPenalty: sub === escapeRegexLiteral(sub) ? 0 : 2 },
        ]
        if (atEnd) {
          patterns.push({ pat: `${escapeRegexLiteral(sub)}$`, metaPenalty: 3 })
        }
        for (const { pat, metaPenalty } of patterns) {
          // Score: prefer pure letter substrings, no Turkish I/İ/ı, no spaces/punctuation, shorter length
          const hasSpace = /\s/.test(sub) ? 6 : 0
          const hasPunct = /[^\p{L}0-9\s]/u.test(sub) ? 6 : 0
          const iPenalty = hasAmbiguousTurkishI(sub) ? 12 : 0
          const score = pat.length + metaPenalty + hasSpace + hasPunct + iPenalty
          candidates.push({ pat, score })
        }
      }
    }
  }

  candidates.sort((a, b) => a.score - b.score || a.pat.localeCompare(b.pat))

  for (const { pat } of candidates) {
    let re
    try {
      re = new RegExp(pat, 'i')
    } catch {
      continue
    }
    const selfMatch1 = re.test(sampleRender(targetMod.text, '15'))
    const selfMatch2 = re.test(sampleRender(targetMod.text, '0'))
    if (!selfMatch1 || !selfMatch2) continue

    // Check against every other mod in the pool
    let collides = false
    for (const other of others) {
      if (re.test(sampleRender(other.text, '15')) || re.test(sampleRender(other.text, '0'))) {
        collides = true
        break
      }
    }
    if (!collides) return pat
  }
  return null
}

function buildLocalizedPool(rawMods, pairs, searchMap) {
  const resolved = rawMods.map((m) => {
    const enText = m.name.replace(/##/g, '#')
    const lineCount = enText.split('|').length
    const trText = findTurkishTranslation(m, pairs, lineCount)
    return {
      id: m.id,
      enText,
      enRegex: m.regex,
      text: trText ?? enText,
      translated: trText !== null,
      searchText: searchMap[m.id] ?? '',
    }
  })

  return resolved.map((entry) => {
    if (!entry.translated) {
      return {
        id: entry.id,
        text: entry.text,
        regex: entry.enRegex,
        searchText: entry.searchText,
        translated: false,
      }
    }
    const tok = pickUniqueToken(entry, resolved)
    if (!tok) {
      // Fallback to English if a Turkish string happens to collide completely
      console.warn(`[sync-regex:tr] Could not find collision-free token for ${entry.id} (${entry.text}); falling back to EN`)
      return {
        id: entry.id,
        text: entry.enText,
        regex: entry.enRegex,
        searchText: entry.searchText,
        translated: false,
      }
    }
    return {
      id: entry.id,
      text: entry.text,
      regex: tok,
      searchText: entry.searchText,
      translated: true,
    }
  })
}

function renderPoolModule(constName, entries, sourceDesc) {
  const mapObj = Object.fromEntries(
    entries.map((e) => [
      e.id,
      {
        text: e.text,
        regex: e.regex,
        ...(e.searchText ? { searchText: e.searchText } : {}),
        translated: e.translated,
      },
    ]),
  )
  return `// Generated by scripts/sync-poe2-tr-regex.mjs from ${sourceDesc}.
// Do not edit by hand; re-run \`npm run sync-regex:tr\` to refresh.
import type { LocalizedRegexMod } from './types'

export const ${constName}: Record<number, LocalizedRegexMod> = ${JSON.stringify(mapObj, null, 2)}
`
}

async function main() {
  console.log('[sync-regex:tr] Fetching PoE2DB US/TR pages...')
  const [wsPairs, tabletPairs, relicPairs] = await Promise.all([
    collectPairs(['Waystones_low_tier', 'Waystones_mid_tier', 'Waystones_top_tier']),
    collectPairs([
      'Breach_Tablet',
      'Expedition_Tablet',
      'Delirium_Tablet',
      'Ritual_Tablet',
      'Irradiated_Tablet',
      'Overseer_Tablet',
      'Abyss_Tablet',
      'Temple_Tablet',
    ]),
    collectPairs([
      'Urn_Relic',
      'Amphora_Relic',
      'Vase_Relic',
      'Seal_Relic',
      'Coffer_Relic',
      'Tapestry_Relic',
      'Incense_Relic',
    ]),
  ])

  const waystones = buildLocalizedPool(
    readGeneratedArray('waystones/Waystone.Gen.ts'),
    wsPairs,
    WAYSTONE_SEARCH_TR,
  )
  const tablets = buildLocalizedPool(
    readGeneratedArray('tablets/Tablet.Gen.ts'),
    tabletPairs,
    TABLET_SEARCH_TR,
  )
  const relics = buildLocalizedPool(
    readGeneratedArray('relics/Relic.Gen.ts'),
    relicPairs,
    RELIC_SEARCH_TR,
  )

  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.writeFileSync(
    path.join(OUT_DIR, 'waystone-mods-tr.ts'),
    renderPoolModule('WAYSTONE_MODS_TR', waystones, 'poe2db.tw/tr Waystones'),
  )
  fs.writeFileSync(
    path.join(OUT_DIR, 'tablet-mods-tr.ts'),
    renderPoolModule('TABLET_MODS_TR', tablets, 'poe2db.tw/tr Tablets'),
  )
  fs.writeFileSync(
    path.join(OUT_DIR, 'relic-mods-tr.ts'),
    renderPoolModule('RELIC_MODS_TR', relics, 'poe2db.tw/tr Relics'),
  )

  const countTr = (arr) => arr.filter((e) => e.translated).length
  console.log(
    `[sync-regex:tr] Waystones: ${countTr(waystones)}/${waystones.length} translated (${waystones.length} searchable)`,
  )
  console.log(
    `[sync-regex:tr] Tablets:   ${countTr(tablets)}/${tablets.length} translated (${tablets.length} searchable)`,
  )
  console.log(
    `[sync-regex:tr] Relics:    ${countTr(relics)}/${relics.length} translated (${relics.length} searchable)`,
  )
}

main().catch((err) => {
  console.error('[sync-regex:tr] Failed:', err)
  process.exit(1)
})
