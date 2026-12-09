import { describe, expect, it, vi } from 'vitest'
import {
  CHARACTER_REFRESH_MS,
  createCharacterEndpointSource,
  type EndpointResponse,
  LIST_REFRESH_MS,
} from './character-endpoint'
import { SourceError } from './poe-ninja'

const BASE = 'https://endpoint.test'

function reply(status: number, body: unknown, headers: Record<string, string> = {}): EndpointResponse {
  return {
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  }
}

const listBody = (fetchedUtc = '2026-12-09T18:00:00Z', extra: unknown[] = []) => ({
  schema: 1,
  account: 'Exile#0001',
  fetchedUtc,
  characters: [
    { id: 'a', name: 'Alt', realm: 'poe2', class: 'Monk', league: 'Standard', level: 12, experience: 1 },
    { id: 'b', name: 'Main', realm: 'poe2', class: 'Huntress2', league: 'Standard', level: 96, current: true },
    ...extra,
  ],
})

const characterBody = (fetchedUtc: string, ring = 'Blood Band', minRefreshSeconds?: number) => ({
  schema: 1,
  account: 'Exile#0001',
  fetchedUtc,
  minRefreshSeconds,
  character: {
    name: 'Main',
    class: 'Huntress2',
    league: 'Standard',
    level: 96,
    equipment: [{ inventoryId: 'Ring', name: ring, typeLine: 'Sapphire Ring', rarity: 'Rare' }],
    skills: [],
    jewels: [],
  },
})

function setup(key: string | null = 'key-1') {
  let time = Date.parse('2026-12-09T18:00:00Z')
  const state = { key, list: reply(200, listBody()), character: reply(200, characterBody('2026-12-09T18:00:05Z')) }
  const fetcher = vi.fn(async (url: string, _headers: Record<string, string>) =>
    url.endsWith('/v1/poe2/characters') ? state.list : state.character,
  )
  const source = createCharacterEndpointSource(
    fetcher,
    async () => state.key,
    BASE,
    () => time,
  )
  const calls = (suffix: string): Array<Record<string, string>> =>
    fetcher.mock.calls.filter(([url]) => url.endsWith(suffix)).map(([, headers]) => headers)
  return {
    source,
    fetcher,
    state,
    calls,
    advance: (ms: number) => {
      time += ms
    },
  }
}

const ref = { account: 'Typed#9999', leagueUrl: '', name: 'Main' }

describe('character endpoint source', () => {
  it('lists the key account’s characters with display class names and the current one marked', async () => {
    const t = setup()
    const rows = await t.source.accountCharacters('Typed#9999')
    expect(t.fetcher).toHaveBeenCalledWith(`${BASE}/v1/poe2/characters`, {
      Authorization: 'Bearer key-1',
      Accept: 'application/json',
    })
    expect(rows.map((r) => [r.account, r.name, r.className, r.level, r.isCurrent])).toEqual([
      ['Exile#0001', 'Alt', 'Monk', 12, false],
      ['Exile#0001', 'Main', 'Spirit Walker', 96, true],
    ])
  })

  it('skips a malformed list row instead of failing the list', async () => {
    const t = setup()
    t.state.list = reply(200, listBody('2026-12-09T18:00:00Z', [{ level: 3 }, null]))
    expect((await t.source.accountCharacters('')).map((r) => r.name)).toEqual(['Alt', 'Main'])
  })

  it('reads a character, names its class, and stamps it with the fetch time', async () => {
    const t = setup()
    await t.source.accountCharacters('')
    const model = await t.source.fetchCharacter(ref)
    expect(t.calls('/characters/Main')).toHaveLength(1)
    expect(model).toMatchObject({
      account: 'Exile#0001',
      name: 'Main',
      class: 'Spirit Walker',
      updatedUtc: '2026-12-09T18:00:05Z',
    })
    expect(model.items).toHaveLength(1)
  })

  it('keeps one stamp while the character is unchanged, and moves it when the gear changes', async () => {
    const t = setup()
    const stamp = async (): Promise<string> =>
      (await t.source.accountCharacters('')).find((r) => r.name === 'Main')?.updatedUtc ?? ''

    const first = await stamp()
    await t.source.fetchCharacter(ref)
    expect(await stamp()).toBe(first)

    // A re-read with the same content: the stamp holds, the model's time moves on.
    t.advance(CHARACTER_REFRESH_MS)
    t.state.character = reply(200, characterBody('2026-12-09T18:01:05Z'))
    expect(await stamp()).toBe(first)
    expect((await t.source.fetchCharacter(ref)).updatedUtc).toBe('2026-12-09T18:01:05Z')

    t.advance(CHARACTER_REFRESH_MS)
    t.state.character = reply(200, characterBody('2026-12-09T18:02:05Z', 'Horror Spiral'))
    expect(await stamp()).toBe('2026-12-09T18:02:05Z')
    expect(t.calls('/characters/Main')).toHaveLength(3)
  })

  it('does not re-read the character or the list before they are due', async () => {
    const t = setup()
    await t.source.accountCharacters('')
    await t.source.fetchCharacter(ref)
    t.advance(CHARACTER_REFRESH_MS - 1)
    await t.source.accountCharacters('')
    await t.source.fetchCharacter(ref)
    expect(t.calls('/characters/Main')).toHaveLength(1)
    expect(t.calls('/v1/poe2/characters')).toHaveLength(1)

    t.advance(LIST_REFRESH_MS)
    await t.source.accountCharacters('')
    expect(t.calls('/v1/poe2/characters')).toHaveLength(2)
  })

  it('honours a longer minRefreshSeconds', async () => {
    const t = setup()
    t.state.character = reply(200, characterBody('2026-12-09T18:00:05Z', 'Blood Band', 300))
    await t.source.fetchCharacter(ref)
    expect(t.source.refreshMs()).toBe(300_000)
    t.advance(120_000)
    await t.source.fetchCharacter(ref)
    expect(t.calls('/characters/Main')).toHaveLength(1)
  })

  it('sends the ETag back and treats 304 as unchanged', async () => {
    const t = setup()
    t.state.character = reply(200, characterBody('2026-12-09T18:00:05Z'), { etag: 'W/"abc"' })
    const first = await t.source.fetchCharacter(ref)
    t.advance(CHARACTER_REFRESH_MS)
    t.state.character = reply(304, null)
    const second = await t.source.fetchCharacter(ref)
    expect(t.calls('/characters/Main')[1]['If-None-Match']).toBe('W/"abc"')
    expect(second.items).toEqual(first.items)
    expect(second.updatedUtc).toBe('2026-12-09T18:01:00.000Z')
  })

  it('reports a refused key, an expired connection and a missing key as auth problems', async () => {
    const t = setup()
    t.state.list = reply(401, { error: { code: 'invalid_key', message: 'x' } })
    await expect(t.source.accountCharacters('')).rejects.toMatchObject({ kind: 'auth' })
    t.state.list = reply(403, { error: { code: 'reauthorize', message: 'x' } })
    await expect(t.source.accountCharacters('')).rejects.toThrow(/Sign in there again/)

    const none = setup(null)
    await expect(none.source.accountCharacters('')).rejects.toMatchObject({ kind: 'auth' })
    expect(none.fetcher).not.toHaveBeenCalled()
  })

  it('passes on Retry-After from a 429', async () => {
    const t = setup()
    t.state.list = reply(429, { error: { code: 'rate_limited', message: 'x' } }, { 'retry-after': '90' })
    const error = await t.source.accountCharacters('').catch((e) => e)
    expect(error).toBeInstanceOf(SourceError)
    expect(error).toMatchObject({ kind: 'network', retryAfterSec: 90 })
  })

  it('re-reads the list after a character goes missing', async () => {
    const t = setup()
    await t.source.accountCharacters('')
    t.state.character = reply(404, { error: { code: 'character_not_found', message: 'x' } })
    await expect(t.source.fetchCharacter(ref)).rejects.toMatchObject({ kind: 'not-found' })
    await t.source.accountCharacters('')
    expect(t.calls('/v1/poe2/characters')).toHaveLength(2)
  })

  it('calls an unreadable body a format change and a dead connection a network problem', async () => {
    const t = setup()
    t.state.list = reply(200, { schema: 2 })
    await expect(t.source.accountCharacters('')).rejects.toMatchObject({ kind: 'format' })
    t.fetcher.mockRejectedValueOnce(new Error('net::ERR_FAILED'))
    await expect(t.source.accountCharacters('')).rejects.toMatchObject({ kind: 'network' })
  })

  it('drops everything it cached when the key changes', async () => {
    const t = setup()
    await t.source.accountCharacters('')
    await t.source.fetchCharacter(ref)
    t.state.key = 'key-2'
    await t.source.accountCharacters('')
    await t.source.fetchCharacter(ref)
    expect(t.calls('/v1/poe2/characters').map((h) => h.Authorization)).toEqual(['Bearer key-1', 'Bearer key-2'])
    expect(t.calls('/characters/Main')).toHaveLength(2)
  })

  it('verifies a pasted key without it being the stored one', async () => {
    const t = setup(null)
    expect(await t.source.verify('pasted')).toEqual({ account: 'Exile#0001' })
    expect(t.calls('/v1/poe2/characters')[0].Authorization).toBe('Bearer pasted')
    t.state.list = reply(401, { error: { code: 'invalid_key', message: 'x' } })
    await expect(t.source.verify('wrong')).rejects.toMatchObject({ kind: 'auth' })
  })
})
