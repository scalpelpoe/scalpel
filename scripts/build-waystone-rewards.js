// poe2.re publishes the affix name and spawn tags, but no reward values.
// Join the matching patch of ExileData to Scalpel's pinned waystone IDs.
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const statKeys = {
  'map_pack_size_+%_final_from_map': 'packSize',
  'map_monster_potency_+%_final_from_map': 'monsterEffectiveness',
  'map_number_of_magic_and_rare_packs_+%_final_and_rare_monster_modifiers_chance_+%_final_from_map': 'monsterRarity',
  'map_item_drop_rarity_+%_final_from_map': 'itemRarity',
  'map_map_item_drop_chance_+%_final_from_map': 'dropChance',
}

function waystoneBonuses({ name, prefix, tags }, areaMods) {
  const affix = prefix ? 'prefix' : 'suffix'
  const candidates = areaMods.filter((mod) => mod.name === name && mod.generation_type === affix)
  const matches = tags.flatMap((tag) => {
    const tiers = candidates.filter((mod) => mod.spawn_weights.some((w) => w.tag === tag && w.weight > 0))
    if (!tiers.length) throw new Error(`Missing waystone tier for ${name} (${tag})`)
    return tiers
  })
  if (new Set(matches.map((mod) => mod.type)).size !== 1) throw new Error(`Ambiguous waystone affix: ${name}`)
  const rewards = {}
  for (const [stat, key] of Object.entries(statKeys)) {
    // A single percentage is meaningful only when every roll of every tier agrees.
    const rolls = matches.map((mod) => mod.stats.find((s) => s.id === stat))
    const value = rolls[0]?.min
    if (value > 0 && rolls.every((roll) => roll?.min === value && roll.max === value)) rewards[key] = value
  }
  return { type: matches[0].type, rewards }
}

function verifiedJson(url, sha256, bytes) {
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error(`Checksum mismatch: ${url}`)
  return JSON.parse(bytes)
}

const rewardsPath = path.join(__dirname, '../src/shared/data/regex/waystone-rewards.json')

async function syncWaystoneRewards({ patch, tokenUrl, sha256, pinnedId, force, get, dest = rewardsPath }) {
  const root = `https://data.exiledata.dev/poe2/${patch}`
  const previous = fs.existsSync(dest) ? JSON.parse(fs.readFileSync(dest, 'utf8')) : null

  // ExileData can lag behind poe2.re on patch day. Retry on every sync, even
  // when the vendor tokens are already current. Never suppress validation errors.
  function unavailable(error) {
    if (!previous) throw error
    console.warn(
      `[sync-regex] ExileData unavailable for PoE2 ${patch}: ${error.message}. Keeping previous waystone rewards.`,
    )
    return null
  }
  const manifestBytes = await get(`${root}/manifest.json`).catch(unavailable)
  if (!manifestBytes) return
  const manifest = JSON.parse(manifestBytes)
  const mods = manifest.files.find((file) => file.min?.path === 'mods.min.json')?.min
  if (!mods) return unavailable(new Error('Missing mods.min.json'))
  const modsUrl = `${root}/${mods.path}`
  if (!force && previous?.mods === modsUrl && previous.tokenSha256 === sha256 && previous.modsSha256 === mods.sha256) {
    return
  }
  const modsBytes = await get(modsUrl).catch(unavailable)
  if (!modsBytes) return
  const gameMods = verifiedJson(modsUrl, mods.sha256, modsBytes)
  const { tokens } = verifiedJson(tokenUrl, sha256, await get(tokenUrl))
  const areaMods = Object.values(gameMods).filter((mod) => mod.domain === 'area')
  const byId = {}
  for (const token of tokens) {
    const id = pinnedId(token)
    if (id == null || byId[id]) throw new Error(`Missing or duplicate waystone ID for ${token.rawText}`)
    byId[id] = waystoneBonuses(token.options, areaMods)
  }
  const output = { tokens: tokenUrl, tokenSha256: sha256, mods: modsUrl, modsSha256: mods.sha256, byId }
  fs.writeFileSync(dest, `${JSON.stringify(output, null, 2)}\n`)
  console.log(`[sync-regex] Wrote waystone rewards for ${tokens.length} tokens`)
}

module.exports = { syncWaystoneRewards, waystoneBonuses }
