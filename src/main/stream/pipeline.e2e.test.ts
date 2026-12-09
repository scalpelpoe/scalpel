// Opt-in end-to-end check of the real pipeline: live poe.ninja profile -> a hotkey
// capture -> captured-gear snapshot -> validate -> PUT to a running
// scalpel-stream-api -> read back.
//
//   1. npm run db:migrate:local --prefix C:/www/scalpel-stream-api
//   2. npm run dev --prefix C:/www/scalpel-stream-api        (serves :8787)
//   3. SCALPEL_STREAM_E2E=http://127.0.0.1:8787 npx vitest run src/main/stream/pipeline.e2e.test.ts
//
// SCALPEL_STREAM_E2E=ninja runs the poe.ninja half alone, with no Worker.
// Optional: SCALPEL_STREAM_E2E_ACCOUNT (default aer0_#2690).
import bundledIcons from '@scalpel/item-data/poe2.json'
import { paths, StreamHeadSchema, validateSnapshot } from '@scalpel/stream-contract'
import { describe, expect, it } from 'vitest'
import { parseItemText } from '../trade/clipboard'
import { createStreamClient } from './client'
import { snapshotItemFromClipboard } from './clipboard-item'
import { applyCapture, buildLocalSnapshot, EMPTY_GEAR } from './local-gear'
import { createPoeNinjaSource, SourceError } from './sources/poe-ninja'

const mode = process.env.SCALPEL_STREAM_E2E
const api = mode?.startsWith('http') ? mode : null
const account = process.env.SCALPEL_STREAM_E2E_ACCOUNT ?? 'aer0_#2690'
const icons = bundledIcons as Record<string, string>

const ringText = [
  'Item Class: Rings',
  'Rarity: Rare',
  'Blood Band',
  'Gold Ring',
  '--------',
  'Requires: Level 62',
  '--------',
  'Item Level: 83',
  '--------',
  '{ Implicit Modifier }',
  '11(6-15)% increased Rarity of Items found (implicit)',
  '--------',
  '{ Prefix Modifier "Virile" (Tier: 1) -- Life }',
  '+72(70-84) to maximum Life',
  '{ Suffix Modifier "of the Volcano" (Tier: 2) -- Elemental, Fire, Resistance }',
  '+36(31-35)% to Fire Resistance',
].join('\n')

describe.skipIf(!mode)('stream pipeline (live)', () => {
  it('publishes a real character with captured gear end to end', async () => {
    const source = createPoeNinjaSource((url, init) =>
      fetch(url, { headers: { 'User-Agent': 'Scalpel-Stream-E2E' }, signal: init?.signal }),
    )
    const characters = await source.accountCharacters(account)
    const who = characters.find((c) => c.isCurrent) ?? characters[0]
    expect(who, `poe.ninja has no profile for ${account}`).toBeTruthy()

    // poe.ninja names the character but keeps its gear behind bot protection. If this
    // starts resolving, the publisher uses poe.ninja's gear again and this test needs both paths.
    const gear = await source.fetchCharacter(who).then(
      () => 'served',
      (e) => (e instanceof SourceError ? e.kind : 'threw'),
    )
    expect(gear).toBe('not-found')

    const parsed = parseItemText(ringText)
    if (!parsed) throw new Error('fixture did not parse')
    const item = snapshotItemFromClipboard(parsed, {
      iconFor: (name, baseType) => icons[name] ?? icons[baseType],
      price: () => null,
    })
    if (!item) throw new Error('no bundled art for the fixture ring')
    const captured = applyCapture(
      EMPTY_GEAR,
      { kind: 'slot', slot: 'Ring2' },
      { item, itemClass: parsed.itemClass, atUtc: new Date().toISOString() },
    )
    const snapshot = buildLocalSnapshot(who, captured, {
      now: new Date(),
      hideCharacterName: false,
      recentMs: 3 * 3600_000,
    })
    const check = validateSnapshot(snapshot)
    expect(check.ok, check.ok ? '' : check.issues.join('\n')).toBe(true)
    expect(snapshot.character.name).toBe(who.name)
    expect(snapshot.equipment.Ring2?.name).toBe('Blood Band')
    console.log(
      `built ${who.name} (${who.className} ${who.level}, ${who.league}): ${check.ok ? check.bytes : 0} bytes, ` +
        `${snapshot.skills.length} skills [${snapshot.skills.map((s) => s.gem.name).join(', ')}]`,
    )
    if (!api) return

    const client = createStreamClient(
      (url, init) => fetch(url, { method: init.method, headers: init.headers, body: init.body }),
      api,
    )
    const { profileId, publishToken } = await client.createProfile()
    const { version } = await client.putSnapshot(profileId, publishToken, snapshot)
    expect(version).toBe(1)

    // No Twitch link locally, so read the stored version straight back.
    const stored = await (await fetch(`${api}${paths.snapshotVersion(profileId, version)}`)).json()
    expect(stored.character.name).toBe(who.name)
    expect(stored.equipment.Ring2.name).toBe('Blood Band')

    const status = await client.getProfile(profileId, publishToken)
    expect(status.head?.version).toBe(1)
    expect(
      StreamHeadSchema.safeParse({ ...status.head, profileId, state: status.state, displayName: null }).success,
    ).toBe(true)
    // SCALPEL_STREAM_E2E_KEEP=1 leaves the profile up for a look at /p/<profileId> in the viewer.
    if (process.env.SCALPEL_STREAM_E2E_KEEP) console.log(`kept: /p/${profileId}`)
    else await client.deleteProfile(profileId, publishToken)
  }, 60_000)
})
